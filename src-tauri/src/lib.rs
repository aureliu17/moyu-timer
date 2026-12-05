mod state;

use base64::Engine;
use serde::Serialize;
use state::{
    check_work_boundary_auto_settle, clamp_scale, get_pet_size, load_state, now_ms, persist_state,
    settle_active_session, AppState, PetPosition, CARD_H, CARD_W,
};
use std::borrow::Cow;
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
#[cfg(not(target_os = "macos"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
use tauri::tray::TrayIconBuilder;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, RunEvent,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

const CARD_IDLE_DESTROY_SECS: u64 = 60;

#[derive(Clone, Serialize)]
struct CursorProbePayload {
    x: f64,
    y: f64,
    inside: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveShareCardResult {
    copied: bool,
    saved_path: Option<String>,
}

struct RuntimeInner {
    state: AppState,
    data_file: PathBuf,
    is_hidden_by_boss_key: bool,
    is_dialog_open: bool,
    boss_key_paused: bool,
    pet_ignore_mouse: Option<bool>,
    last_card_blur_ms: i64,
    last_card_show_ms: i64,
    card_hibernate_gen: u64,
    tray_toggle_item: Option<MenuItem<tauri::Wry>>,
    tray_top_item: Option<CheckMenuItem<tauri::Wry>>,
    tray_autostart_item: Option<CheckMenuItem<tauri::Wry>>,
}

struct AppRuntime(Mutex<RuntimeInner>);

fn normalize_shortcut_str(raw: &str) -> String {
    raw.split('+')
        .map(|part| {
            let t = part.trim();
            match t {
                "CommandOrControl" | "CmdOrCtrl" => {
                    if cfg!(target_os = "macos") {
                        "Super".to_string()
                    } else {
                        "Control".to_string()
                    }
                }
                "Ctrl" | "Control" => "Control".to_string(),
                "Cmd" | "Command" | "Meta" | "Super" => "Super".to_string(),
                "Alt" | "Option" => "Alt".to_string(),
                "Shift" => "Shift".to_string(),
                "Space" => "Space".to_string(),
                "`" => "Backquote".to_string(),
                "-" => "Minus".to_string(),
                "=" => "Equal".to_string(),
                "[" => "BracketLeft".to_string(),
                "]" => "BracketRight".to_string(),
                other if other.len() == 1 => {
                    let ch = other.chars().next().unwrap();
                    if ch.is_ascii_alphabetic() {
                        format!("Key{}", ch.to_ascii_uppercase())
                    } else if ch.is_ascii_digit() {
                        format!("Digit{}", ch)
                    } else {
                        other.to_string()
                    }
                }
                other => other.to_string(),
            }
        })
        .collect::<Vec<_>>()
        .join("+")
}

fn find_monitor_for_phys_point(app: &AppHandle, px: i32, py: i32) -> Option<Monitor> {
    if let Ok(monitors) = app.available_monitors() {
        if !monitors.is_empty() {
            // Exact containment first
            for m in &monitors {
                let pos = m.position();
                let size = m.size();
                if px >= pos.x
                    && px < pos.x + size.width as i32
                    && py >= pos.y
                    && py < pos.y + size.height as i32
                {
                    return Some(m.clone());
                }
            }
            // Nearest monitor center fallback
            let mut best: Option<(f64, Monitor)> = None;
            for m in monitors {
                let pos = m.position();
                let size = m.size();
                let cx = pos.x as f64 + size.width as f64 / 2.0;
                let cy = pos.y as f64 + size.height as f64 / 2.0;
                let dist = (cx - px as f64).hypot(cy - py as f64);
                if best.as_ref().map(|(d, _)| dist < *d).unwrap_or(true) {
                    best = Some((dist, m));
                }
            }
            if let Some((_, m)) = best {
                return Some(m);
            }
        }
    }
    app.primary_monitor().ok().flatten()
}

fn clamp_phys_to_work_area(
    app: &AppHandle,
    px: i32,
    py: i32,
    pw: u32,
    ph: u32,
) -> (i32, i32, f64) {
    let center_x = px + (pw as i32) / 2;
    let center_y = py + (ph as i32) / 2;
    let Some(monitor) = find_monitor_for_phys_point(app, center_x, center_y) else {
        return (px, py, 1.0);
    };
    let sf = monitor.scale_factor();
    let wa = monitor.work_area();
    let wa_x = wa.position.x;
    let wa_y = wa.position.y;
    let wa_w = wa.size.width as i32;
    let wa_h = wa.size.height as i32;
    // Strictly stay above the Windows taskbar / macOS Dock
    let bottom_margin = (6.0 * sf).round() as i32;

    let max_x = (wa_x + wa_w - pw as i32).max(wa_x);
    let max_y = (wa_y + wa_h - ph as i32 - bottom_margin).max(wa_y);

    (px.clamp(wa_x, max_x), py.clamp(wa_y, max_y), sf)
}

fn get_default_pet_phys_rect(app: &AppHandle, scale: f64) -> (i32, i32, u32, u32, f64) {
    let (_, w, h) = get_pet_size(scale);
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let sf = monitor.scale_factor();
        let wa = monitor.work_area();
        let pw = (w * sf).round() as u32;
        let ph = (h * sf).round() as u32;
        let x = (wa.position.x + wa.size.width as i32 - pw as i32 - (18.0 * sf).round() as i32)
            .max(wa.position.x);
        let y = (wa.position.y + wa.size.height as i32 - ph as i32 - (12.0 * sf).round() as i32)
            .max(wa.position.y);
        (x, y, pw, ph, sf)
    } else {
        (800, 500, w as u32, h as u32, 1.0)
    }
}

fn sync_tray_items(app: &AppHandle) {
    let rt = app.state::<AppRuntime>();
    let guard = rt.0.lock().unwrap();
    let bk = if guard.state.settings.boss_key.is_empty() {
        "Alt+M".to_string()
    } else {
        guard.state.settings.boss_key.clone()
    };
    let toggle_label = if guard.is_hidden_by_boss_key {
        format!("显示摸鱼小猫 ({})", bk)
    } else {
        format!("隐藏摸鱼小猫 ({})", bk)
    };
    if let Some(ref item) = guard.tray_toggle_item {
        let _ = item.set_text(toggle_label);
    }
    if let Some(ref item) = guard.tray_top_item {
        let _ = item.set_checked(guard.state.settings.always_on_top);
    }
    if let Some(ref item) = guard.tray_autostart_item {
        let _ = item.set_checked(guard.state.settings.auto_launch);
    }
}

fn broadcast_state(app: &AppHandle, exclude_label: Option<&str>) {
    let snapshot = {
        let rt = app.state::<AppRuntime>();
        let snap = rt.0.lock().unwrap().state.clone();
        snap
    };
    for label in ["pet", "card"] {
        if exclude_label == Some(label) {
            continue;
        }
        if app.get_webview_window(label).is_some() {
            let _ = app.emit_to(label, "store:updated", &snapshot);
        }
    }
}

fn position_card_next_to_pet(app: &AppHandle) {
    let (Some(pet), Some(card)) = (
        app.get_webview_window("pet"),
        app.get_webview_window("card"),
    ) else {
        return;
    };
    let (Ok(pos), Ok(size)) = (pet.outer_position(), pet.outer_size()) else {
        return;
    };
    let center_x = pos.x + (size.width as i32) / 2;
    let center_y = pos.y + (size.height as i32) / 2;
    let Some(monitor) = find_monitor_for_phys_point(app, center_x, center_y) else {
        return;
    };
    let sf = monitor.scale_factor();
    let wa = monitor.work_area();
    let wa_x = wa.position.x;
    let wa_y = wa.position.y;
    let wa_w = wa.size.width as i32;
    let wa_h = wa.size.height as i32;

    let card_pw = (CARD_W * sf).round() as i32;
    let card_ph = (CARD_H * sf).round() as i32;
    let margin = (8.0 * sf).round() as i32;

    // Tuck smoothly into pet's 15% transparent side margin so the journal sits snug beside the fishbowl
    let side_overlap = (size.width as f64 * 0.15).round() as i32;
    let mut cx = pos.x - card_pw + side_overlap;
    if cx < wa_x + margin {
        cx = pos.x + size.width as i32 - side_overlap;
    }
    let max_cx = (wa_x + wa_w - card_pw - margin).max(wa_x + margin);
    cx = cx.clamp(wa_x + margin, max_cx);

    let mut cy = pos.y + size.height as i32 - card_ph + (14.0 * sf).round() as i32;
    let max_cy = (wa_y + wa_h - card_ph - margin).max(wa_y + margin);
    cy = cy.clamp(wa_y + margin, max_cy);

    let _ = card.set_size(LogicalSize::new(CARD_W, CARD_H));
    let _ = card.set_position(PhysicalPosition::new(cx, cy));
}

fn hide_card_window(app: &AppHandle) {
    if let Some(card) = app.get_webview_window("card") {
        if card.is_visible().unwrap_or(false) {
            let _ = card.hide();
        }
    }
    let gen = {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        guard.card_hibernate_gen = guard.card_hibernate_gen.wrapping_add(1);
        guard.card_hibernate_gen
    };

    // Hibernate card WebView after 60s hidden to return RAM back to the OS
    let app_clone = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(CARD_IDLE_DESTROY_SECS));
        let should_destroy = {
            let rt = app_clone.state::<AppRuntime>();
            let guard = rt.0.lock().unwrap();
            guard.card_hibernate_gen == gen
        };
        if should_destroy {
            if let Some(card) = app_clone.get_webview_window("card") {
                if !card.is_visible().unwrap_or(false) {
                    let _ = card.destroy();
                }
            }
        }
    });
}

fn ensure_card_window(app: &AppHandle, show_when_ready: bool) {
    {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        guard.card_hibernate_gen = guard.card_hibernate_gen.wrapping_add(1);
        if show_when_ready {
            guard.last_card_show_ms = now_ms();
        }
    }

    if let Some(card) = app.get_webview_window("card") {
        if show_when_ready {
            position_card_next_to_pet(app);
            let _ = card.show();
            let _ = card.set_focus();
        }
        return;
    }

    #[allow(unused_mut)]
    let mut builder = WebviewWindowBuilder::new(
        app,
        "card",
        WebviewUrl::App("index.html?window=card".into()),
    )
    .title("摸鱼手账本")
    .inner_size(CARD_W, CARD_H)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .skip_taskbar(true)
    .always_on_top(true)
    .visible(false);

    #[cfg(target_os = "windows")]
    {
        builder = builder.additional_browser_args(
            "--disable-features=CalculateNativeWinOcclusion,HardwareMediaKeyHandling,MediaRouter --js-flags=--max-old-space-size=96",
        );
    }

    if let Ok(card) = builder.build() {
        position_card_next_to_pet(app);

        let app_for_event = app.clone();
        card.on_window_event(move |event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                hide_card_window(&app_for_event);
            }
            WindowEvent::Focused(false) => {
                let (should_keep_open, need_resume_boss) = {
                    let rt = app_for_event.state::<AppRuntime>();
                    let mut guard = rt.0.lock().unwrap();
                    if guard.is_dialog_open
                        || !guard.state.settings.onboarding_completed
                        || (now_ms() - guard.last_card_show_ms < 260)
                    {
                        (true, false)
                    } else {
                        let was_paused = guard.boss_key_paused;
                        guard.boss_key_paused = false;
                        guard.last_card_blur_ms = now_ms();
                        (false, was_paused)
                    }
                };
                if should_keep_open {
                    return;
                }
                if need_resume_boss {
                    let _ = register_boss_key(&app_for_event, None);
                }
                hide_card_window(&app_for_event);
            }
            WindowEvent::Destroyed => {
                let need_resume = {
                    let rt = app_for_event.state::<AppRuntime>();
                    let mut guard = rt.0.lock().unwrap();
                    let was = guard.boss_key_paused;
                    guard.boss_key_paused = false;
                    was
                };
                if need_resume {
                    let _ = register_boss_key(&app_for_event, None);
                }
            }
            _ => {}
        });

        if show_when_ready {
            let _ = card.show();
            let _ = card.set_focus();
        }
    }
}

fn toggle_boss_hide(app: &AppHandle) {
    let Some(pet) = app.get_webview_window("pet") else {
        return;
    };
    let becoming_visible = {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        let next_visible = guard.is_hidden_by_boss_key;
        guard.is_hidden_by_boss_key = !next_visible;
        if next_visible {
            guard.pet_ignore_mouse = Some(true);
        }
        next_visible
    };

    if becoming_visible {
        let _ = pet.set_ignore_cursor_events(true);
        let _ = pet.show();
        let _ = app.emit_to("pet", "pet:visibility", true);
    } else {
        let _ = app.emit_to("pet", "pet:visibility", false);
        let _ = pet.hide();
        hide_card_window(app);
    }
    sync_tray_items(app);
}

fn register_boss_key(app: &AppHandle, target_key: Option<&str>) -> bool {
    let _ = app.global_shortcut().unregister_all();
    let (paused, key) = {
        let rt = app.state::<AppRuntime>();
        let guard = rt.0.lock().unwrap();
        let k = target_key
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                if guard.state.settings.boss_key.is_empty() {
                    "Alt+M".to_string()
                } else {
                    guard.state.settings.boss_key.clone()
                }
            });
        (guard.boss_key_paused, k)
    };
    if paused {
        return true;
    }

    let normalized = normalize_shortcut_str(&key);
    app.global_shortcut()
        .on_shortcut(normalized.as_str(), |app_handle, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                toggle_boss_hide(app_handle);
            }
        })
        .is_ok()
}

fn apply_auto_launch(app: &AppHandle, enabled: bool) {
    let manager = app.autolaunch();
    if enabled {
        let _ = manager.enable();
    } else {
        let _ = manager.disable();
    }
}

fn apply_pet_scale(
    app: &AppHandle,
    next_scale: f64,
    persist: bool,
    exclude_label: Option<&str>,
) {
    let Some(pet) = app.get_webview_window("pet") else {
        return;
    };
    let (scale, w, h) = get_pet_size(next_scale);
    let sf = pet.scale_factor().unwrap_or(1.0);
    let pw = (w * sf).round() as u32;
    let ph = (h * sf).round() as u32;

    let (clamped_x, clamped_y, mon_sf) =
        if let (Ok(pos), Ok(size)) = (pet.outer_position(), pet.outer_size()) {
            // Anchor bottom-right corner so scaling feels natural & stays above taskbar / Dock
            let anchor_right = pos.x + size.width as i32;
            let anchor_bottom = pos.y + size.height as i32;
            clamp_phys_to_work_area(app, anchor_right - pw as i32, anchor_bottom - ph as i32, pw, ph)
        } else {
            let (dx, dy, _, _, dsf) = get_default_pet_phys_rect(app, scale);
            (dx, dy, dsf)
        };

    let _ = pet.set_size(PhysicalSize::new(pw, ph));
    let _ = pet.set_position(PhysicalPosition::new(clamped_x, clamped_y));

    {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        guard.state.settings.pet_scale = scale;
        guard.state.pet_position = Some(PetPosition {
            x: (clamped_x as f64 / mon_sf).round() as i32,
            y: (clamped_y as f64 / mon_sf).round() as i32,
        });
        if persist {
            let file = guard.data_file.clone();
            let snapshot = guard.state.clone();
            persist_state(&file, &snapshot);
        }
    }

    if let Some(card) = app.get_webview_window("card") {
        if card.is_visible().unwrap_or(false) {
            position_card_next_to_pet(app);
        }
    }

    if persist {
        broadcast_state(app, exclude_label);
    }
}

fn create_pet_window(app: &AppHandle) -> tauri::Result<()> {
    let (scale, always_on_top, saved_pos, need_onboarding) = {
        let rt = app.state::<AppRuntime>();
        let guard = rt.0.lock().unwrap();
        (
            guard.state.settings.pet_scale,
            guard.state.settings.always_on_top,
            guard.state.pet_position.clone(),
            !guard.state.settings.onboarding_completed,
        )
    };

    let (_, w, h) = get_pet_size(scale);
    let primary_sf = app
        .primary_monitor()
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);

    let (init_px, init_py) = if let Some(pos) = saved_pos {
        let pw = (w * primary_sf).round() as u32;
        let ph = (h * primary_sf).round() as u32;
        let approx_px = (pos.x as f64 * primary_sf).round() as i32;
        let approx_py = (pos.y as f64 * primary_sf).round() as i32;
        let (cx, cy, _) = clamp_phys_to_work_area(app, approx_px, approx_py, pw, ph);
        (cx, cy)
    } else {
        let (dx, dy, _, _, _) = get_default_pet_phys_rect(app, scale);
        (dx, dy)
    };

    #[allow(unused_mut)]
    let mut pet_builder = WebviewWindowBuilder::new(
        app,
        "pet",
        WebviewUrl::App("index.html?window=pet".into()),
    )
    .title("摸鱼小猫")
    .inner_size(w, h)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .resizable(false)
    .skip_taskbar(true)
    .always_on_top(always_on_top)
    .visible(false);

    #[cfg(target_os = "windows")]
    {
        pet_builder = pet_builder.additional_browser_args(
            "--disable-features=CalculateNativeWinOcclusion,HardwareMediaKeyHandling,MediaRouter --js-flags=--max-old-space-size=96",
        );
    }

    let pet = pet_builder.build()?;

    let _ = pet.set_position(PhysicalPosition::new(init_px, init_py));
    let _ = pet.set_ignore_cursor_events(true);
    {
        let rt = app.state::<AppRuntime>();
        rt.0.lock().unwrap().pet_ignore_mouse = Some(true);
    }

    let app_for_pet = app.clone();
    pet.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { .. } = event {
            app_for_pet.exit(0);
        }
    });

    let _ = pet.show();

    // Brand-new users see the cozy 3-step onboarding journal card right beside their kitten!
    if need_onboarding {
        let app_clone = app.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(480));
            let still_needed = {
                let rt = app_clone.state::<AppRuntime>();
                let guard = rt.0.lock().unwrap();
                !guard.is_hidden_by_boss_key && !guard.state.settings.onboarding_completed
            };
            if still_needed {
                ensure_card_window(&app_clone, true);
            }
        });
    }

    Ok(())
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let (bk, always_on_top, auto_launch) = {
        let rt = app.state::<AppRuntime>();
        let guard = rt.0.lock().unwrap();
        (
            if guard.state.settings.boss_key.is_empty() {
                "Alt+M".to_string()
            } else {
                guard.state.settings.boss_key.clone()
            },
            guard.state.settings.always_on_top,
            guard.state.settings.auto_launch,
        )
    };

    let toggle_item = MenuItem::with_id(
        app,
        "tray_toggle",
        format!("隐藏摸鱼小猫 ({})", bk),
        true,
        None::<&str>,
    )?;
    let open_card_item =
        MenuItem::with_id(app, "tray_open_card", "打开摸鱼手账本", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let top_item = CheckMenuItem::with_id(
        app,
        "tray_always_on_top",
        "始终置顶",
        true,
        always_on_top,
        None::<&str>,
    )?;
    let autostart_item = CheckMenuItem::with_id(
        app,
        "tray_autostart",
        "开机自启",
        true,
        auto_launch,
        None::<&str>,
    )?;
    let reset_pos_item = MenuItem::with_id(
        app,
        "tray_reset_pos",
        "重置小猫位置与大小",
        true,
        None::<&str>,
    )?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item =
        MenuItem::with_id(app, "tray_quit", "退出摸鱼计时器", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &toggle_item,
            &open_card_item,
            &sep1,
            &top_item,
            &autostart_item,
            &reset_pos_item,
            &sep2,
            &quit_item,
        ],
    )?;

    {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        guard.tray_toggle_item = Some(toggle_item);
        guard.tray_top_item = Some(top_item);
        guard.tray_autostart_item = Some(autostart_item);
    }

    let icon = Image::from_bytes(include_bytes!("../icons/tray-icon.png"))?;

    TrayIconBuilder::with_id("moyu-tray")
        .icon(icon)
        .tooltip("摸鱼小猫")
        .menu(&menu)
        // macOS menu bar convention opens menu on click; Windows toggles boss-hide on left click & menu on right click
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_toggle" => {
                toggle_boss_hide(app);
            }
            "tray_open_card" => {
                let is_hidden = {
                    let rt = app.state::<AppRuntime>();
                    let hidden = rt.0.lock().unwrap().is_hidden_by_boss_key;
                    hidden
                };
                if is_hidden {
                    toggle_boss_hide(app);
                }
                let app_clone = app.clone();
                tauri::async_runtime::spawn(async move {
                    ensure_card_window(&app_clone, true);
                });
            }
            "tray_always_on_top" => {
                let next = {
                    let rt = app.state::<AppRuntime>();
                    let mut guard = rt.0.lock().unwrap();
                    guard.state.settings.always_on_top = !guard.state.settings.always_on_top;
                    let val = guard.state.settings.always_on_top;
                    let file = guard.data_file.clone();
                    let snapshot = guard.state.clone();
                    persist_state(&file, &snapshot);
                    val
                };
                if let Some(pet) = app.get_webview_window("pet") {
                    let _ = pet.set_always_on_top(next);
                }
                sync_tray_items(app);
                broadcast_state(app, None);
            }
            "tray_autostart" => {
                let next = {
                    let rt = app.state::<AppRuntime>();
                    let mut guard = rt.0.lock().unwrap();
                    guard.state.settings.auto_launch = !guard.state.settings.auto_launch;
                    let val = guard.state.settings.auto_launch;
                    let file = guard.data_file.clone();
                    let snapshot = guard.state.clone();
                    persist_state(&file, &snapshot);
                    val
                };
                apply_auto_launch(app, next);
                sync_tray_items(app);
                broadcast_state(app, None);
            }
            "tray_reset_pos" => {
                let (dx, dy, pw, ph, sf) = get_default_pet_phys_rect(app, 1.0);
                if let Some(pet) = app.get_webview_window("pet") {
                    let _ = pet.set_size(PhysicalSize::new(pw, ph));
                    let _ = pet.set_position(PhysicalPosition::new(dx, dy));
                }
                {
                    let rt = app.state::<AppRuntime>();
                    let mut guard = rt.0.lock().unwrap();
                    guard.state.settings.pet_scale = 1.0;
                    guard.state.pet_position = Some(PetPosition {
                        x: (dx as f64 / sf).round() as i32,
                        y: (dy as f64 / sf).round() as i32,
                    });
                    let file = guard.data_file.clone();
                    let snapshot = guard.state.clone();
                    persist_state(&file, &snapshot);
                }
                if let Some(card) = app.get_webview_window("card") {
                    if card.is_visible().unwrap_or(false) {
                        position_card_next_to_pet(app);
                    }
                }
                broadcast_state(app, None);
            }
            "tray_quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            #[cfg(not(target_os = "macos"))]
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_boss_hide(tray.app_handle());
            }
            #[cfg(target_os = "macos")]
            let _ = (tray, event);
        })
        .build(app)?;

    Ok(())
}

fn spawn_cursor_probe_thread(app: AppHandle) {
    thread::spawn(move || {
        let mut was_inside = false;
        let mut last_cx = -9999.0_f64;
        let mut last_cy = -9999.0_f64;

        loop {
            let is_hidden = {
                let rt = app.state::<AppRuntime>();
                let hidden = rt.0.lock().unwrap().is_hidden_by_boss_key;
                hidden
            };
            if is_hidden {
                if was_inside {
                    was_inside = false;
                    let _ = app.emit_to(
                        "pet",
                        "pet:cursor-probe",
                        CursorProbePayload {
                            x: -1.0,
                            y: -1.0,
                            inside: false,
                        },
                    );
                }
                thread::sleep(Duration::from_millis(240));
                continue;
            }

            if let (Ok(cursor), Some(pet)) = (app.cursor_position(), app.get_webview_window("pet"))
            {
                if let (Ok(pos), Ok(size), Ok(sf)) =
                    (pet.outer_position(), pet.outer_size(), pet.scale_factor())
                {
                    // If the journal card is visible and cursor is over the card, keep pet click-through!
                    let over_card = app
                        .get_webview_window("card")
                        .and_then(|c| {
                            if !c.is_visible().unwrap_or(false) {
                                return None;
                            }
                            let cp = c.outer_position().ok()?;
                            let cs = c.outer_size().ok()?;
                            Some(
                                cursor.x >= cp.x as f64
                                    && cursor.x <= (cp.x + cs.width as i32) as f64
                                    && cursor.y >= cp.y as f64
                                    && cursor.y <= (cp.y + cs.height as i32) as f64,
                            )
                        })
                        .unwrap_or(false);

                    let inside_pet = !over_card
                        && cursor.x >= pos.x as f64
                        && cursor.x <= (pos.x + size.width as i32) as f64
                        && cursor.y >= pos.y as f64
                        && cursor.y <= (pos.y + size.height as i32) as f64;

                    if inside_pet {
                        let cx = (cursor.x - pos.x as f64) / sf;
                        let cy = (cursor.y - pos.y as f64) / sf;
                        if !was_inside || (cx - last_cx).abs() >= 0.5 || (cy - last_cy).abs() >= 0.5
                        {
                            was_inside = true;
                            last_cx = cx;
                            last_cy = cy;
                            let _ = app.emit_to(
                                "pet",
                                "pet:cursor-probe",
                                CursorProbePayload {
                                    x: cx,
                                    y: cy,
                                    inside: true,
                                },
                            );
                        }
                    } else if was_inside {
                        was_inside = false;
                        last_cx = -9999.0;
                        last_cy = -9999.0;
                        let _ = app.emit_to(
                            "pet",
                            "pet:cursor-probe",
                            CursorProbePayload {
                                x: -1.0,
                                y: -1.0,
                                inside: false,
                            },
                        );
                    }
                }
            }

            thread::sleep(Duration::from_millis(if was_inside { 16 } else { 36 }));
        }
    });
}

fn ensure_pet_visible_on_screen(app: &AppHandle) {
    let is_hidden = {
        let rt = app.state::<AppRuntime>();
        let hidden = rt.0.lock().unwrap().is_hidden_by_boss_key;
        hidden
    };
    if is_hidden {
        return;
    }
    let Some(pet) = app.get_webview_window("pet") else {
        return;
    };
    let (Ok(pos), Ok(size)) = (pet.outer_position(), pet.outer_size()) else {
        return;
    };
    let (cx, cy, mon_sf) = clamp_phys_to_work_area(app, pos.x, pos.y, size.width, size.height);
    if (cx - pos.x).abs() > 2 || (cy - pos.y).abs() > 2 {
        let _ = pet.set_position(PhysicalPosition::new(cx, cy));
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        guard.state.pet_position = Some(PetPosition {
            x: (cx as f64 / mon_sf).round() as i32,
            y: (cy as f64 / mon_sf).round() as i32,
        });
        let file = guard.data_file.clone();
        let snapshot = guard.state.clone();
        persist_state(&file, &snapshot);
    }
}

fn spawn_boundary_settle_thread(app: AppHandle) {
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(15));
        ensure_pet_visible_on_screen(&app);
        let changed = {
            let rt = app.state::<AppRuntime>();
            let mut guard = rt.0.lock().unwrap();
            if check_work_boundary_auto_settle(&mut guard.state) {
                let file = guard.data_file.clone();
                let snapshot = guard.state.clone();
                persist_state(&file, &snapshot);
                true
            } else {
                false
            }
        };
        if changed {
            broadcast_state(&app, None);
        }
    });
}

#[tauri::command]
fn store_get(app: AppHandle) -> AppState {
    let rt = app.state::<AppRuntime>();
    let state = rt.0.lock().unwrap().state.clone();
    state
}

#[tauri::command]
fn store_save(window: WebviewWindow, app: AppHandle, mut next_state: AppState) -> AppState {
    next_state.settings.pet_scale = clamp_scale(next_state.settings.pet_scale);

    let (prev_top, prev_autolaunch, prev_boss_key, prev_scale) = {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        let prev = (
            guard.state.settings.always_on_top,
            guard.state.settings.auto_launch,
            if guard.state.settings.boss_key.is_empty() {
                "Alt+M".to_string()
            } else {
                guard.state.settings.boss_key.clone()
            },
            clamp_scale(guard.state.settings.pet_scale),
        );
        // Preserve authoritative petPosition if incoming payload omitted it
        if next_state.pet_position.is_none() {
            next_state.pet_position = guard.state.pet_position.clone();
        }
        guard.state = next_state;
        prev
    };

    let (new_top, new_autolaunch, new_boss_key, new_scale) = {
        let rt = app.state::<AppRuntime>();
        let guard = rt.0.lock().unwrap();
        (
            guard.state.settings.always_on_top,
            guard.state.settings.auto_launch,
            guard.state.settings.boss_key.clone(),
            guard.state.settings.pet_scale,
        )
    };

    if prev_top != new_top {
        if let Some(pet) = app.get_webview_window("pet") {
            let _ = pet.set_always_on_top(new_top);
        }
    }
    if prev_autolaunch != new_autolaunch {
        apply_auto_launch(&app, new_autolaunch);
    }
    if (prev_scale - new_scale).abs() > 0.005 {
        apply_pet_scale(&app, new_scale, false, Some(window.label()));
    }
    if prev_boss_key != new_boss_key {
        {
            let rt = app.state::<AppRuntime>();
            rt.0.lock().unwrap().boss_key_paused = false;
        }
        let ok = register_boss_key(&app, Some(&new_boss_key));
        if !ok {
            // Roll back cleanly if shortcut conflicts with OS/another app
            {
                let rt = app.state::<AppRuntime>();
                rt.0.lock().unwrap().state.settings.boss_key = prev_boss_key.clone();
            }
            let _ = register_boss_key(&app, Some(&prev_boss_key));
        }
    }

    let final_state = {
        let rt = app.state::<AppRuntime>();
        let guard = rt.0.lock().unwrap();
        let file = guard.data_file.clone();
        let snapshot = guard.state.clone();
        persist_state(&file, &snapshot);
        snapshot
    };

    sync_tray_items(&app);
    broadcast_state(&app, Some(window.label()));
    final_state
}

#[tauri::command]
async fn pet_toggle_card(app: AppHandle) {
    let last_blur = {
        let rt = app.state::<AppRuntime>();
        let blur = rt.0.lock().unwrap().last_card_blur_ms;
        blur
    };
    if now_ms() - last_blur < 220 {
        return;
    }
    if let Some(card) = app.get_webview_window("card") {
        if card.is_visible().unwrap_or(false) {
            hide_card_window(&app);
            return;
        }
    }
    ensure_card_window(&app, true);
}

#[tauri::command]
fn card_close(app: AppHandle) {
    hide_card_window(&app);
}

#[tauri::command]
fn pet_move_by(app: AppHandle, dx: i32, dy: i32) {
    let Some(pet) = app.get_webview_window("pet") else {
        return;
    };
    let (Ok(pos), Ok(size), Ok(sf)) = (pet.outer_position(), pet.outer_size(), pet.scale_factor())
    else {
        return;
    };
    let target_px = pos.x + (dx as f64 * sf).round() as i32;
    let target_py = pos.y + (dy as f64 * sf).round() as i32;
    let (cx, cy, mon_sf) =
        clamp_phys_to_work_area(&app, target_px, target_py, size.width, size.height);
    let _ = pet.set_position(PhysicalPosition::new(cx, cy));

    {
        let rt = app.state::<AppRuntime>();
        rt.0.lock().unwrap().state.pet_position = Some(PetPosition {
            x: (cx as f64 / mon_sf).round() as i32,
            y: (cy as f64 / mon_sf).round() as i32,
        });
    }

    if let Some(card) = app.get_webview_window("card") {
        if card.is_visible().unwrap_or(false) {
            position_card_next_to_pet(&app);
        }
    }
}

#[tauri::command]
fn pet_drag_end(app: AppHandle) {
    let rt = app.state::<AppRuntime>();
    let guard = rt.0.lock().unwrap();
    persist_state(&guard.data_file, &guard.state);
}

#[tauri::command]
fn pet_set_scale(window: WebviewWindow, app: AppHandle, scale: f64, persist: bool) {
    apply_pet_scale(&app, scale, persist, Some(window.label()));
}

#[tauri::command]
fn pet_set_ignore_mouse(app: AppHandle, ignore: bool) {
    let changed = {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        if guard.pet_ignore_mouse == Some(ignore) {
            false
        } else {
            guard.pet_ignore_mouse = Some(ignore);
            true
        }
    };
    if changed {
        if let Some(pet) = app.get_webview_window("pet") {
            let _ = pet.set_ignore_cursor_events(ignore);
        }
    }
}

#[tauri::command]
fn app_set_bosskey_paused(app: AppHandle, paused: bool) {
    {
        let rt = app.state::<AppRuntime>();
        rt.0.lock().unwrap().boss_key_paused = paused;
    }
    if paused {
        let _ = app.global_shortcut().unregister_all();
    } else {
        let _ = register_boss_key(&app, None);
    }
}

fn copy_png_to_clipboard(png_bytes: &[u8]) -> bool {
    let decoder = png::Decoder::new(Cursor::new(png_bytes));
    let Ok(mut reader) = decoder.read_info() else {
        return false;
    };
    let mut buf = vec![0; reader.output_buffer_size()];
    let Ok(info) = reader.next_frame(&mut buf) else {
        return false;
    };
    let raw = &buf[..info.buffer_size()];
    let rgba: Vec<u8> = match info.color_type {
        png::ColorType::Rgba => raw.to_vec(),
        png::ColorType::Rgb => {
            let mut out = Vec::with_capacity((info.width * info.height * 4) as usize);
            for chunk in raw.chunks_exact(3) {
                out.extend_from_slice(&[chunk[0], chunk[1], chunk[2], 255]);
            }
            out
        }
        _ => return false,
    };

    let Ok(mut clipboard) = arboard::Clipboard::new() else {
        return false;
    };
    clipboard
        .set_image(arboard::ImageData {
            width: info.width as usize,
            height: info.height as usize,
            bytes: Cow::Owned(rgba),
        })
        .is_ok()
}

#[tauri::command]
async fn app_save_share_card(
    app: AppHandle,
    data_url: String,
    default_file_name: String,
) -> SaveShareCardResult {
    let b64 = data_url
        .split_once(',')
        .map(|(_, rest)| rest)
        .unwrap_or(&data_url);
    let Ok(png_bytes) = base64::engine::general_purpose::STANDARD.decode(b64) else {
        return SaveShareCardResult {
            copied: false,
            saved_path: None,
        };
    };

    let copied = copy_png_to_clipboard(&png_bytes);

    let safe_name: String = if default_file_name.trim().is_empty() {
        "moyu-journal.png".to_string()
    } else {
        default_file_name
            .chars()
            .map(|c| {
                if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                    '-'
                } else {
                    c
                }
            })
            .collect()
    };

    {
        let rt = app.state::<AppRuntime>();
        rt.0.lock().unwrap().is_dialog_open = true;
    }

    let (tx, rx) = std::sync::mpsc::channel();
    let card_win = app.get_webview_window("card");
    let mut builder = app
        .dialog()
        .file()
        .set_title("保存摸鱼手账图")
        .set_file_name(&safe_name)
        .add_filter("PNG 图片", &["png"]);

    if let Some(ref card) = card_win {
        builder = builder.set_parent(card);
    }
    if let Ok(desktop) = app.path().desktop_dir() {
        builder = builder.set_directory(desktop);
    }

    builder.save_file(move |picked| {
        let _ = tx.send(picked);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .ok()
        .flatten();

    {
        let rt = app.state::<AppRuntime>();
        let mut guard = rt.0.lock().unwrap();
        guard.is_dialog_open = false;
        guard.last_card_show_ms = now_ms();
    }
    if let Some(ref card) = card_win {
        let _ = card.set_focus();
    }

    let mut saved_path = None;
    if let Some(fp) = picked {
        if let Ok(path) = fp.into_path() {
            if fs::write(&path, &png_bytes).is_ok() {
                saved_path = Some(path.to_string_lossy().to_string());
            }
        }
    }

    SaveShareCardResult { copied, saved_path }
}

#[tauri::command]
fn app_boss_hide(app: AppHandle) {
    toggle_boss_hide(&app);
}

#[tauri::command]
fn app_quit(app: AppHandle) {
    app.exit(0);
}

fn settle_on_exit(app: &AppHandle) {
    let rt = app.state::<AppRuntime>();
    let mut guard = rt.0.lock().unwrap();
    if settle_active_session(&mut guard.state, now_ms()) {
        let file = guard.data_file.clone();
        let snapshot = guard.state.clone();
        persist_state(&file, &snapshot);
    }
    let _ = app.global_shortcut().unregister_all();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let is_hidden = {
                let rt = app.state::<AppRuntime>();
                let hidden = rt.0.lock().unwrap().is_hidden_by_boss_key;
                hidden
            };
            if is_hidden {
                toggle_boss_hide(app);
            }
            if let Some(pet) = app.get_webview_window("pet") {
                let _ = pet.show();
                let _ = pet.set_focus();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // On macOS, run as a pure menu-bar + floating desktop pet app (no Dock clutter)
            #[cfg(target_os = "macos")]
            {
                let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }

            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("com.moyu.timer"));
            let data_file = data_dir.join("moyu-data.json");

            // Seamless data migration from Electron v1.x ("moyu-timer" sibling folder in AppData / Application Support)
            let legacy_electron_file = data_dir
                .parent()
                .map(|p| p.join("moyu-timer").join("moyu-data.json"));

            let state = load_state(&data_file, legacy_electron_file.as_deref());
            persist_state(&data_file, &state);
            let auto_launch_enabled = state.settings.auto_launch;

            app.manage(AppRuntime(Mutex::new(RuntimeInner {
                state,
                data_file,
                is_hidden_by_boss_key: false,
                is_dialog_open: false,
                boss_key_paused: false,
                pet_ignore_mouse: None,
                last_card_blur_ms: 0,
                last_card_show_ms: 0,
                card_hibernate_gen: 0,
                tray_toggle_item: None,
                tray_top_item: None,
                tray_autostart_item: None,
            })));

            let handle = app.handle();
            create_pet_window(handle)?;
            setup_tray(handle)?;
            let _ = register_boss_key(handle, None);
            if auto_launch_enabled {
                apply_auto_launch(handle, true);
            }
            spawn_cursor_probe_thread(handle.clone());
            spawn_boundary_settle_thread(handle.clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            store_get,
            store_save,
            pet_toggle_card,
            card_close,
            pet_move_by,
            pet_drag_end,
            pet_set_scale,
            pet_set_ignore_mouse,
            app_set_bosskey_paused,
            app_save_share_card,
            app_boss_hide,
            app_quit,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Moyu Timer");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            settle_on_exit(app_handle);
        }
    });
}
