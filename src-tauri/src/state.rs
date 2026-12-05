use chrono::{Duration, Local, NaiveDate, NaiveTime, TimeZone};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub const BASE_PET_W: f64 = 224.0;
pub const BASE_PET_H: f64 = 236.0;
pub const CARD_W: f64 = 376.0;
pub const CARD_H: f64 = 568.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetPosition {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSession {
    pub start: i64,
    #[serde(default)]
    pub tag: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlackingSession {
    pub id: String,
    pub start: i64,
    pub end: i64,
    pub tag: String,
    pub duration_sec: f64,
    pub earned: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
}

fn default_salary_mode() -> String {
    "monthly".to_string()
}
fn default_salary_amount() -> f64 {
    12000.0
}
fn default_work_days() -> f64 {
    21.75
}
fn default_work_hours() -> f64 {
    8.0
}
fn default_tags() -> Vec<String> {
    vec![
        "放空".to_string(),
        "带薪如厕".to_string(),
        "茶水间".to_string(),
        "无效开会".to_string(),
    ]
}
fn default_current_tag() -> String {
    "放空".to_string()
}
fn default_theme() -> String {
    "light".to_string()
}
fn default_skin() -> String {
    "apricot".to_string()
}
fn default_cat_name() -> String {
    "摸鱼猫".to_string()
}
fn default_pet_scale() -> f64 {
    1.0
}
fn default_lighting_mode() -> String {
    "auto".to_string()
}
fn default_true() -> bool {
    true
}
fn default_false() -> bool {
    false
}
fn default_boss_key() -> String {
    "Alt+M".to_string()
}
fn default_coffee_price() -> f64 {
    28.0
}
fn default_work_start() -> String {
    "09:00".to_string()
}
fn default_work_end() -> String {
    "18:00".to_string()
}
fn default_lunch_start() -> String {
    "12:00".to_string()
}
fn default_lunch_end() -> String {
    "13:30".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_salary_mode")]
    pub salary_mode: String,
    #[serde(default = "default_salary_amount")]
    pub salary_amount: f64,
    #[serde(default = "default_work_days")]
    pub work_days_per_month: f64,
    #[serde(default = "default_work_hours")]
    pub work_hours_per_day: f64,
    #[serde(default = "default_tags")]
    pub tags: Vec<String>,
    #[serde(default = "default_current_tag")]
    pub current_tag: String,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_skin")]
    pub skin: String,
    #[serde(default = "default_cat_name")]
    pub cat_name: String,
    #[serde(default = "default_pet_scale")]
    pub pet_scale: f64,
    #[serde(default = "default_lighting_mode")]
    pub lighting_mode: String,
    #[serde(default = "default_true")]
    pub show_money_always: bool,
    #[serde(default = "default_false")]
    pub sound_enabled: bool,
    #[serde(default = "default_true")]
    pub always_on_top: bool,
    #[serde(default = "default_false")]
    pub auto_launch: bool,
    #[serde(default = "default_boss_key")]
    pub boss_key: String,
    #[serde(default = "default_coffee_price")]
    pub coffee_price: f64,
    #[serde(default = "default_work_start")]
    pub work_start_time: String,
    #[serde(default = "default_work_end")]
    pub work_end_time: String,
    #[serde(default = "default_true")]
    pub lunch_enabled: bool,
    #[serde(default = "default_lunch_start")]
    pub lunch_start_time: String,
    #[serde(default = "default_lunch_end")]
    pub lunch_end_time: String,
    #[serde(default = "default_false")]
    pub onboarding_completed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub off_work_time: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            salary_mode: default_salary_mode(),
            salary_amount: default_salary_amount(),
            work_days_per_month: default_work_days(),
            work_hours_per_day: default_work_hours(),
            tags: default_tags(),
            current_tag: default_current_tag(),
            theme: default_theme(),
            skin: default_skin(),
            cat_name: default_cat_name(),
            pet_scale: default_pet_scale(),
            lighting_mode: default_lighting_mode(),
            show_money_always: true,
            sound_enabled: false,
            always_on_top: true,
            auto_launch: false,
            boss_key: default_boss_key(),
            coffee_price: default_coffee_price(),
            work_start_time: default_work_start(),
            work_end_time: default_work_end(),
            lunch_enabled: true,
            lunch_start_time: default_lunch_start(),
            lunch_end_time: default_lunch_end(),
            onboarding_completed: false,
            off_work_time: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppState {
    #[serde(default)]
    pub settings: AppSettings,
    #[serde(default)]
    pub active_session: Option<ActiveSession>,
    #[serde(default)]
    pub sessions: Vec<SlackingSession>,
    #[serde(default)]
    pub pet_position: Option<PetPosition>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            settings: AppSettings::default(),
            active_session: None,
            sessions: Vec::new(),
            pet_position: None,
        }
    }
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn clamp_scale(scale: f64) -> f64 {
    if !scale.is_finite() {
        return 1.0;
    }
    (scale.clamp(0.75, 1.45) * 100.0).round() / 100.0
}

pub fn get_pet_size(scale: f64) -> (f64, f64, f64) {
    let s = clamp_scale(scale);
    let w = (BASE_PET_W * s).round();
    let h = (BASE_PET_H * s).round();
    (s, w, h)
}

pub fn get_per_second_rate(settings: &AppSettings) -> f64 {
    let amount = if settings.salary_amount.is_finite() {
        settings.salary_amount.max(0.0)
    } else {
        0.0
    };
    let days = if settings.work_days_per_month.is_finite() {
        settings.work_days_per_month.max(1.0)
    } else {
        21.75
    };
    let hours = if settings.work_hours_per_day.is_finite() {
        settings.work_hours_per_day.max(1.0)
    } else {
        8.0
    };
    let hourly = match settings.salary_mode.as_str() {
        "hourly" => amount,
        "daily" => amount / hours,
        _ => amount / (days * hours),
    };
    hourly / 3600.0
}

pub fn load_state(data_file: &Path, legacy_electron_file: Option<&Path>) -> AppState {
    // Seamlessly migrate existing Electron v1.x user data if Tauri data file doesn't exist yet
    if !data_file.exists() {
        if let Some(legacy) = legacy_electron_file {
            if legacy.exists() {
                if let Some(parent) = data_file.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                let _ = fs::copy(legacy, data_file);
            }
        }
    }

    if data_file.exists() {
        if let Ok(raw) = fs::read_to_string(data_file) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                let has_work_end = val
                    .get("settings")
                    .and_then(|s| s.get("workEndTime"))
                    .and_then(|v| v.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false);
                let has_onboarding = val
                    .get("settings")
                    .and_then(|s| s.get("onboardingCompleted"))
                    .is_some();

                if let Ok(mut parsed) = serde_json::from_value::<AppState>(val) {
                    if !has_work_end {
                        if let Some(ref owt) = parsed.settings.off_work_time {
                            if !owt.is_empty() {
                                parsed.settings.work_end_time = owt.clone();
                            }
                        }
                    }
                    if !has_onboarding {
                        parsed.settings.onboarding_completed = true;
                    }
                    parsed.settings.pet_scale = clamp_scale(parsed.settings.pet_scale);
                    // Never resume a stale timer from a previous run / crash across app restarts
                    parsed.active_session = None;
                    return parsed;
                }
            }
        }
    }
    AppState::default()
}

pub fn persist_state(data_file: &Path, state: &AppState) {
    if let Some(parent) = data_file.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(state) {
        let _ = fs::write(data_file, json);
    }
}

pub fn settle_active_session(state: &mut AppState, end_ms: i64) -> bool {
    let Some(active) = state.active_session.take() else {
        return false;
    };
    let is_overtime = active.kind.as_deref() == Some("overtime");
    let kind_str = if is_overtime { "overtime" } else { "slacking" };
    let clamped_end = active.start.max(end_ms);
    let duration_sec = ((clamped_end - active.start) as f64 / 1000.0).max(0.0);
    let gross = duration_sec * get_per_second_rate(&state.settings);
    let earned = if is_overtime { -gross } else { gross };

    if duration_sec >= 1.0 {
        let tag = if !active.tag.is_empty() {
            active.tag
        } else if is_overtime {
            "加班".to_string()
        } else if !state.settings.current_tag.is_empty() {
            state.settings.current_tag.clone()
        } else {
            "放空".to_string()
        };
        let suffix = (now_ms() as u64 ^ (active.start as u64).rotate_left(13)) % 1_000_000;
        let session = SlackingSession {
            id: format!("{}-{:06x}", active.start, suffix),
            start: active.start,
            end: clamped_end,
            tag,
            duration_sec,
            earned,
            kind: Some(kind_str.to_string()),
        };
        state.sessions.insert(0, session);
    }
    true
}

fn parse_time_to_minutes(value: &str) -> Option<i32> {
    let mut parts = value.split(':');
    let h: i32 = parts.next()?.trim().parse().ok()?;
    let m: i32 = parts.next()?.trim().parse().ok()?;
    if (0..=23).contains(&h) && (0..=59).contains(&m) {
        Some(h * 60 + m)
    } else {
        None
    }
}

fn is_minute_in_range(minute: i32, start_min: i32, end_min: i32) -> bool {
    if start_min == end_min {
        return false;
    }
    if start_min < end_min {
        minute >= start_min && minute < end_min
    } else {
        minute >= start_min || minute < end_min
    }
}

fn local_timestamp_for_date_time(date: NaiveDate, hour: u32, minute: u32) -> Option<i64> {
    let naive_time = NaiveTime::from_hms_opt(hour, minute, 0)?;
    let naive_dt = date.and_time(naive_time);
    Local
        .from_local_datetime(&naive_dt)
        .earliest()
        .map(|dt| dt.timestamp_millis())
}

fn next_occurrence_after(ref_ms: i64, target_min: i32) -> Option<i64> {
    let ref_dt = Local.timestamp_millis_opt(ref_ms).single()?;
    let today = ref_dt.date_naive();
    let h = (target_min / 60) as u32;
    let m = (target_min % 60) as u32;
    if let Some(same_day) = local_timestamp_for_date_time(today, h, m) {
        if same_day > ref_ms {
            return Some(same_day);
        }
    }
    let tomorrow = today + Duration::days(1);
    local_timestamp_for_date_time(tomorrow, h, m)
}

/// Auto-settles a normal slacking session cleanly when crossing lunch break or off-work time.
/// Returns true if a session was settled and state changed.
pub fn check_work_boundary_auto_settle(state: &mut AppState) -> bool {
    let Some(ref active) = state.active_session else {
        return false;
    };
    if active.kind.as_deref() == Some("overtime") {
        return false;
    }
    let ws = parse_time_to_minutes(&state.settings.work_start_time);
    let we = parse_time_to_minutes(&state.settings.work_end_time);
    let (Some(ws), Some(we)) = (ws, we) else {
        return false;
    };
    if ws == we {
        return false;
    }

    let mut candidates = Vec::new();
    if let Some(end_ts) = next_occurrence_after(active.start, we) {
        candidates.push(end_ts);
    }
    if state.settings.lunch_enabled {
        if let (Some(ls), Some(le)) = (
            parse_time_to_minutes(&state.settings.lunch_start_time),
            parse_time_to_minutes(&state.settings.lunch_end_time),
        ) {
            if ls != le && is_minute_in_range(ls, ws, we) {
                if let Some(lunch_ts) = next_occurrence_after(active.start, ls) {
                    candidates.push(lunch_ts);
                }
            }
        }
    }

    let Some(&boundary_ms) = candidates.iter().min() else {
        return false;
    };
    if now_ms() >= boundary_ms {
        return settle_active_session(state, boundary_ms);
    }
    false
}
