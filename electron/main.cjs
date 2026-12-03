const { app, BrowserWindow, ipcMain, Tray, Menu, globalShortcut, nativeImage, screen, protocol, clipboard, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Register custom scheme so Three.js fetch('./models/...') works cleanly offline without file:// CORS blocks
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'moyu',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// Prevent Chromium from throttling WebGL / transparency on Windows & trim unused Chromium RAM subsystems
app.commandLine.appendSwitch('enable-transparent-visuals');
app.commandLine.appendSwitch('disable-http-cache');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,HardwareMediaKeyHandling,MediaRouter');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=96');

const DATA_FILE = () => path.join(app.getPath('userData'), 'moyu-data.json');
const BASE_PET_W = 224;
const BASE_PET_H = 236;
const CARD_W = 352;
const CARD_H = 544;
const CARD_IDLE_DESTROY_MS = 60 * 1000;

let petWin = null;
let cardWin = null;
let cardIdleTimer = null;
let tray = null;
let isQuitting = false;
let lastCardBlurTime = 0;
let isHiddenByBossKey = false;
let isDialogOpen = false;
let bossKeyPaused = false;
let petIgnoreMouseState = null;

const DEFAULT_STATE = {
  settings: {
    salaryMode: 'monthly', // 'monthly' | 'daily' | 'hourly'
    salaryAmount: 12000,
    workDaysPerMonth: 21.75,
    workHoursPerDay: 8,
    tags: ['放空', '带薪如厕', '茶水间', '无效开会'],
    currentTag: '放空',
    theme: 'light', // 'light' (暖奶油手账) | 'dark' (暖可可夜读)
    skin: 'apricot', // 'apricot' | 'peach' | 'matcha' | 'mist' | 'cow' | 'black'
    petScale: 1.0, // 0.75 .. 1.45
    lightingMode: 'auto', // 'auto' | 'sunlit'
    showMoneyAlways: true,
    soundEnabled: false,
    alwaysOnTop: true,
    autoLaunch: false,
    bossKey: 'Alt+M',
    coffeePrice: 28,
    workStartTime: '09:00',
    workEndTime: '18:00',
    lunchEnabled: true,
    lunchStartTime: '12:00',
    lunchEndTime: '13:30',
    onboardingCompleted: false,
  },
  activeSession: null, // { start: number, tag: string } | null
  sessions: [], // { id, start, end, tag, durationSec, earned }[]
  petPosition: null, // { x, y } | null
};

function clampScale(scale) {
  const n = Number(scale);
  if (!Number.isFinite(n)) return 1.0;
  return Math.round(Math.max(0.75, Math.min(1.45, n)) * 100) / 100;
}

function getPetSize(scale) {
  const s = clampScale(scale);
  return {
    scale: s,
    w: Math.round(BASE_PET_W * s),
    h: Math.round(BASE_PET_H * s),
  };
}

function getPerSecondRate(settings) {
  const amount = Math.max(0, Number(settings.salaryAmount) || 0);
  const days = Math.max(1, Number(settings.workDaysPerMonth) || 21.75);
  const hours = Math.max(1, Number(settings.workHoursPerDay) || 8);
  let hourly = amount / (days * hours);
  if (settings.salaryMode === 'hourly') hourly = amount;
  else if (settings.salaryMode === 'daily') hourly = amount / hours;
  return hourly / 3600;
}

function loadState() {
  try {
    const file = DATA_FILE();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      const mergedSettings = { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) };
      if (!parsed.settings?.workEndTime && parsed.settings?.offWorkTime) {
        mergedSettings.workEndTime = parsed.settings.offWorkTime;
      }
      if (parsed.settings?.onboardingCompleted === undefined) {
        mergedSettings.onboardingCompleted = true;
      }
      mergedSettings.petScale = clampScale(mergedSettings.petScale);
      return {
        ...DEFAULT_STATE,
        ...parsed,
        settings: mergedSettings,
        // Never resume a stale timer from a previous run / crash across app restarts
        activeSession: null,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      };
    }
  } catch (err) {
    console.error('Failed to load state:', err);
  }
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

let appState = null;

function persistState() {
  try {
    fs.writeFileSync(DATA_FILE(), JSON.stringify(appState, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

function parseTimeHM(value) {
  if (!value || !String(value).includes(':')) return null;
  const [hStr, mStr] = String(value).split(':');
  const hour = Number(hStr);
  const minute = Number(mStr);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function settleActiveSession(nowMs = Date.now()) {
  if (!appState || !appState.activeSession) return;
  const active = appState.activeSession;
  const kind = active.kind === 'overtime' ? 'overtime' : 'slacking';
  const clampedEnd = Math.max(active.start, nowMs);
  const durationSec = Math.max(0, (clampedEnd - active.start) / 1000);
  const gross = durationSec * getPerSecondRate(appState.settings);
  const earned = kind === 'overtime' ? -gross : gross;
  if (durationSec >= 1) {
    appState.sessions = [
      {
        id: `${active.start}-${Math.random().toString(36).slice(2, 7)}`,
        start: active.start,
        end: clampedEnd,
        tag: active.tag || (kind === 'overtime' ? '加班' : appState.settings.currentTag || '放空'),
        durationSec,
        earned,
        kind,
      },
      ...appState.sessions,
    ];
  }
  appState.activeSession = null;
  persistState();
}

function parseTimeToMinutes(value) {
  const hm = parseTimeHM(value);
  return hm ? hm.hour * 60 + hm.minute : null;
}

function isMinuteInRange(minute, startMin, endMin) {
  if (startMin === endMin) return false;
  if (startMin < endMin) return minute >= startMin && minute < endMin;
  return minute >= startMin || minute < endMin;
}

function nextOccurrenceAfter(refMs, targetMin) {
  const d = new Date(refMs);
  const h = Math.floor(targetMin / 60);
  const m = targetMin % 60;
  const sameDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
  if (sameDay > refMs) return sameDay;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m, 0, 0).getTime();
}

function checkWorkBoundaryAutoSettle() {
  if (!appState || !appState.activeSession) return;
  const active = appState.activeSession;
  if (active.kind === 'overtime') return;
  const settings = appState.settings || DEFAULT_STATE.settings;
  const ws = parseTimeToMinutes(settings.workStartTime || '09:00');
  const we = parseTimeToMinutes(settings.workEndTime || settings.offWorkTime || '18:00');
  if (ws === null || we === null || ws === we) return;

  const candidates = [nextOccurrenceAfter(active.start, we)];
  if (settings.lunchEnabled !== false) {
    const ls = parseTimeToMinutes(settings.lunchStartTime || '12:00');
    const le = parseTimeToMinutes(settings.lunchEndTime || '13:30');
    if (ls !== null && le !== null && ls !== le && isMinuteInRange(ls, ws, we)) {
      candidates.push(nextOccurrenceAfter(active.start, ls));
    }
  }
  const boundaryMs = Math.min(...candidates);
  if (Date.now() >= boundaryMs) {
    settleActiveSession(boundaryMs);
    broadcastState(null);
  }
}

function broadcastState(senderWebContents) {
  for (const win of [petWin, cardWin]) {
    if (win && !win.isDestroyed() && win.webContents !== senderWebContents) {
      win.webContents.send('store:updated', appState);
    }
  }
}

function loadWindowPage(win, mode) {
  if (process.env.MOYU_DEV === '1') {
    win.loadURL(`http://127.0.0.1:5173/?window=${mode}`);
  } else {
    win.loadURL(`moyu://app/index.html?window=${mode}`);
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

function registerStaticProtocol() {
  const distDir = path.resolve(__dirname, '..', 'dist');
  protocol.handle('moyu', async (request) => {
    try {
      const url = new URL(request.url);
      let relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      if (!relPath) relPath = 'index.html';
      const fullPath = path.resolve(distDir, relPath);
      if (!fullPath.startsWith(distDir)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fs.promises.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

function getDefaultPetPosition(scale) {
  const { workArea } = screen.getPrimaryDisplay();
  const { w, h } = getPetSize(scale ?? appState?.settings?.petScale ?? 1.0);
  return {
    x: Math.round(workArea.x + workArea.width - w - 18),
    y: Math.round(workArea.y + workArea.height - h - 12),
  };
}

function clampToWorkArea(x, y, w, h) {
  const display = screen.getDisplayNearestPoint({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });
  const wa = display.workArea;
  // Strictly stay above the Windows taskbar (never overlap bottom workArea edge!)
  return {
    x: Math.max(wa.x, Math.min(wa.x + wa.width - w, Math.round(x))),
    y: Math.max(wa.y, Math.min(wa.y + wa.height - h - 6, Math.round(y))),
  };
}

function positionCardNextToPet() {
  if (!petWin || !cardWin || petWin.isDestroyed() || cardWin.isDestroyed()) return;
  const pb = petWin.getBounds();
  const display = screen.getDisplayMatching(pb);
  const wa = display.workArea;

  // Tuck smoothly into petWin's transparent side margin (~15%) so card sits snug right beside the fishbowl (~6px gap!)
  const sideOverlap = Math.round(pb.width * 0.15);
  let cx = pb.x - CARD_W + sideOverlap;
  if (cx < wa.x + 8) {
    cx = pb.x + pb.width - sideOverlap;
  }
  cx = Math.max(wa.x + 8, Math.min(wa.x + wa.width - CARD_W - 8, cx));

  let cy = pb.y + pb.height - CARD_H + 4;
  cy = Math.max(wa.y + 8, Math.min(wa.y + wa.height - CARD_H - 8, cy));

  cardWin.setBounds({ x: Math.round(cx), y: Math.round(cy), width: CARD_W, height: CARD_H });
}

function applyPetScale(nextScale, persist = false, senderWebContents = null) {
  if (!petWin || petWin.isDestroyed()) return;
  const { scale, w, h } = getPetSize(nextScale);
  const prevBounds = petWin.getBounds();
  // Anchor bottom-right corner so scaling up/down feels natural & stays neatly above taskbar
  const anchorRight = prevBounds.x + prevBounds.width;
  const anchorBottom = prevBounds.y + prevBounds.height;
  const clamped = clampToWorkArea(anchorRight - w, anchorBottom - h, w, h);

  petWin.setBounds({ x: clamped.x, y: clamped.y, width: w, height: h });
  appState.settings.petScale = scale;
  appState.petPosition = clamped;

  if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible()) {
    positionCardNextToPet();
  }
  if (persist) {
    persistState();
    broadcastState(senderWebContents);
  }
}

function ensurePetVisibleOnScreen() {
  if (!petWin || petWin.isDestroyed()) return;
  const b = petWin.getBounds();
  const clamped = clampToWorkArea(b.x, b.y, b.width, b.height);
  if (clamped.x !== b.x || clamped.y !== b.y) {
    petWin.setPosition(clamped.x, clamped.y);
    appState.petPosition = clamped;
    persistState();
  }
}

function applyAutoLaunch(enabled) {
  try {
    if (process.platform !== 'win32' && process.platform !== 'darwin') return;
    const openAtLogin = Boolean(enabled);
    if (app.isPackaged) {
      const portablePath = process.env.PORTABLE_EXECUTABLE_FILE;
      app.setLoginItemSettings({
        openAtLogin,
        path: portablePath || process.execPath,
      });
    } else {
      app.setLoginItemSettings({
        openAtLogin,
        path: process.execPath,
        args: [app.getAppPath()],
      });
    }
  } catch (err) {
    console.warn('Could not update autoLaunch:', err);
  }
}

function clearCardIdleTimer() {
  if (cardIdleTimer) {
    clearTimeout(cardIdleTimer);
    cardIdleTimer = null;
  }
}

function hideCardWindow() {
  if (!cardWin || cardWin.isDestroyed()) return;
  if (cardWin.isVisible()) cardWin.hide();
  clearCardIdleTimer();
  // Hibernate cardWin renderer after 60s hidden to return ~60-100 MB RAM back to the OS!
  cardIdleTimer = setTimeout(() => {
    cardIdleTimer = null;
    if (cardWin && !cardWin.isDestroyed() && !cardWin.isVisible()) {
      cardWin.destroy();
      cardWin = null;
    }
  }, CARD_IDLE_DESTROY_MS);
}

function ensureCardWindow(showWhenReady = true) {
  clearCardIdleTimer();
  if (cardWin && !cardWin.isDestroyed()) {
    if (showWhenReady) {
      positionCardNextToPet();
      cardWin.show();
      cardWin.focus();
    }
    return cardWin;
  }

  cardWin = new BrowserWindow({
    width: CARD_W,
    height: CARD_H,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    show: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  cardWin.setAlwaysOnTop(true, 'floating');

  if (showWhenReady) {
    cardWin.once('ready-to-show', () => {
      if (cardWin && !cardWin.isDestroyed()) {
        positionCardNextToPet();
        cardWin.show();
        cardWin.focus();
      }
    });
  }

  // Auto-hide popover smoothly when user clicks back to their work apps (kept open during interactive onboarding!)
  cardWin.on('blur', () => {
    if (isDialogOpen || appState?.settings?.onboardingCompleted === false) return;
    if (bossKeyPaused) {
      bossKeyPaused = false;
      registerBossKey();
    }
    lastCardBlurTime = Date.now();
    hideCardWindow();
  });

  cardWin.on('closed', () => {
    clearCardIdleTimer();
    if (bossKeyPaused) {
      bossKeyPaused = false;
      registerBossKey();
    }
    cardWin = null;
  });

  loadWindowPage(cardWin, 'card');
  return cardWin;
}

function createWindows() {
  const { w, h } = getPetSize(appState.settings.petScale);
  const pos = appState.petPosition
    ? clampToWorkArea(appState.petPosition.x, appState.petPosition.y, w, h)
    : getDefaultPetPosition(appState.settings.petScale);

  petWin = new BrowserWindow({
    width: w,
    height: h,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: Boolean(appState.settings.alwaysOnTop),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  if (appState.settings.alwaysOnTop) {
    petWin.setAlwaysOnTop(true, 'floating');
  }
  petWin.webContents.once('did-finish-load', () => {
    if (petWin && !petWin.isDestroyed()) {
      petIgnoreMouseState = true;
      petWin.setIgnoreMouseEvents(true, { forward: true });
      petWin.show();
      petWin.moveTop();
      petWin.webContents.send('pet:visibility', true);
      // Brand-new users see the cozy 3-step onboarding journal card right beside their kitten!
      if (appState?.settings?.onboardingCompleted === false) {
        setTimeout(() => {
          if (petWin && !petWin.isDestroyed() && !isHiddenByBossKey && appState?.settings?.onboardingCompleted === false) {
            ensureCardWindow(true);
          }
        }, 420);
      }
    }
  });
  loadWindowPage(petWin, 'pet');

  // cardWin is created lazily on first open and hibernated after 60s idle (saves ~110 MB startup RAM!)
  petWin.on('closed', () => {
    petWin = null;
    clearCardIdleTimer();
    if (!isQuitting && cardWin && !cardWin.isDestroyed()) {
      cardWin.destroy();
      cardWin = null;
    }
  });
}

function createTrayIcon() {
  let iconPath = path.join(__dirname, 'tray-icon.png');
  if (iconPath.includes('app.asar')) {
    const unpacked = iconPath.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) iconPath = unpacked;
  }
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('摸鱼小猫');

  const rebuildMenu = () => {
    const bk = (appState && appState.settings && appState.settings.bossKey) || 'Alt+M';
    const menu = Menu.buildFromTemplate([
      {
        label: isHiddenByBossKey ? `显示摸鱼小猫 (${bk})` : `隐藏摸鱼小猫 (${bk})`,
        click: () => toggleBossHide(),
      },
      {
        label: '打开摸鱼手账本',
        click: () => {
          if (isHiddenByBossKey) toggleBossHide();
          ensureCardWindow(true);
        },
      },
      { type: 'separator' },
      {
        label: '始终置顶',
        type: 'checkbox',
        checked: Boolean(appState.settings.alwaysOnTop),
        click: (item) => {
          appState.settings.alwaysOnTop = item.checked;
          if (petWin && !petWin.isDestroyed()) {
            petWin.setAlwaysOnTop(item.checked, item.checked ? 'floating' : 'normal');
          }
          persistState();
          broadcastState(null);
        },
      },
      {
        label: '开机自启',
        type: 'checkbox',
        checked: Boolean(appState.settings.autoLaunch),
        click: (item) => {
          appState.settings.autoLaunch = item.checked;
          applyAutoLaunch(item.checked);
          persistState();
          broadcastState(null);
        },
      },
      {
        label: '重置小猫位置与大小',
        click: () => {
          applyPetScale(1.0, false, null);
          const def = getDefaultPetPosition(1.0);
          appState.petPosition = def;
          if (petWin && !petWin.isDestroyed()) {
            petWin.setPosition(def.x, def.y);
          }
          persistState();
          broadcastState(null);
        },
      },
      { type: 'separator' },
      {
        label: '退出摸鱼计时器',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  };

  rebuildMenu();
  tray.on('click', () => {
    toggleBossHide();
    rebuildMenu();
  });
  tray.on('right-click', () => {
    rebuildMenu();
    tray.popUpContextMenu();
  });
}

function toggleBossHide() {
  if (!petWin || petWin.isDestroyed()) return;
  if (isHiddenByBossKey) {
    petIgnoreMouseState = true;
    petWin.setIgnoreMouseEvents(true, { forward: true });
    petWin.show();
    isHiddenByBossKey = false;
    petWin.webContents.send('pet:visibility', true);
  } else {
    petWin.webContents.send('pet:visibility', false);
    petWin.hide();
    hideCardWindow();
    isHiddenByBossKey = true;
  }
}

function registerBossKey(targetKey) {
  globalShortcut.unregisterAll();
  if (bossKeyPaused) return true;
  const key = targetKey || (appState && appState.settings && appState.settings.bossKey) || 'Alt+M';
  try {
    return Boolean(globalShortcut.register(key, () => toggleBossHide()));
  } catch (err) {
    console.warn('Could not register bossKey:', key, err);
    return false;
  }
}

function setupIPC() {
  ipcMain.handle('store:get', () => appState);

  ipcMain.handle('store:save', (event, nextState) => {
    const prevAlwaysOnTop = appState.settings.alwaysOnTop;
    const prevAutoLaunch = Boolean(appState.settings.autoLaunch);
    const prevBossKey = appState.settings.bossKey || 'Alt+M';
    const prevScale = clampScale(appState.settings.petScale);

    const mergedSettings = { ...appState.settings, ...(nextState.settings || {}) };
    mergedSettings.petScale = clampScale(mergedSettings.petScale);

    appState = {
      ...appState,
      ...nextState,
      settings: mergedSettings,
    };

    if (prevAlwaysOnTop !== appState.settings.alwaysOnTop && petWin && !petWin.isDestroyed()) {
      petWin.setAlwaysOnTop(Boolean(appState.settings.alwaysOnTop), appState.settings.alwaysOnTop ? 'floating' : 'normal');
    }
    if (prevAutoLaunch !== Boolean(appState.settings.autoLaunch)) {
      applyAutoLaunch(Boolean(appState.settings.autoLaunch));
    }
    if (Math.abs(prevScale - appState.settings.petScale) > 0.005) {
      applyPetScale(appState.settings.petScale, false, event.sender);
    }
    if (prevBossKey !== appState.settings.bossKey) {
      bossKeyPaused = false;
      const ok = registerBossKey(appState.settings.bossKey);
      if (!ok) {
        // Roll back cleanly if shortcut conflicts with OS/another app!
        appState.settings.bossKey = prevBossKey;
        registerBossKey(prevBossKey);
      }
    }
    persistState();
    broadcastState(event.sender);
    return appState;
  });

  ipcMain.on('pet:toggle-card', () => {
    if (Date.now() - lastCardBlurTime < 220) {
      return;
    }
    if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible()) {
      hideCardWindow();
    } else {
      ensureCardWindow(true);
    }
  });

  ipcMain.on('card:close', () => {
    hideCardWindow();
  });

  ipcMain.on('pet:move-by', (_event, dx, dy) => {
    if (!petWin || petWin.isDestroyed()) return;
    const b = petWin.getBounds();
    const next = clampToWorkArea(b.x + dx, b.y + dy, b.width, b.height);
    petWin.setPosition(next.x, next.y);
    appState.petPosition = next;
    if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible()) {
      positionCardNextToPet();
    }
  });

  ipcMain.on('pet:drag-end', () => {
    persistState();
  });

  ipcMain.on('pet:set-scale', (event, scale, persist) => {
    applyPetScale(scale, Boolean(persist), event.sender);
  });

  ipcMain.on('pet:set-ignore-mouse', (_event, ignore) => {
    const next = Boolean(ignore);
    if (petIgnoreMouseState === next) return;
    petIgnoreMouseState = next;
    if (petWin && !petWin.isDestroyed()) {
      if (next) {
        petWin.setIgnoreMouseEvents(true, { forward: true });
      } else {
        petWin.setIgnoreMouseEvents(false);
      }
    }
  });

  ipcMain.on('app:set-bosskey-paused', (_event, paused) => {
    bossKeyPaused = Boolean(paused);
    if (bossKeyPaused) {
      globalShortcut.unregisterAll();
    } else {
      registerBossKey();
    }
  });

  ipcMain.handle('app:save-share-card', async (_event, dataUrl, defaultFileName) => {
    let copied = false;
    let savedPath = null;
    try {
      const img = nativeImage.createFromDataURL(dataUrl);
      if (!img.isEmpty()) {
        clipboard.writeImage(img);
        copied = true;
      }
      isDialogOpen = true;
      const safeName = String(defaultFileName || 'moyu-journal.png').replace(/[\\/:*?"<>|]/g, '-');
      const result = await dialog.showSaveDialog(cardWin && !cardWin.isDestroyed() ? cardWin : undefined, {
        title: '保存摸鱼手账图',
        defaultPath: path.join(app.getPath('desktop'), safeName),
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      });
      if (!result.canceled && result.filePath) {
        const pngBuf = img.toPNG();
        fs.writeFileSync(result.filePath, pngBuf);
        savedPath = result.filePath;
      }
    } catch (err) {
      console.error('Failed to save share card:', err);
    } finally {
      isDialogOpen = false;
    }
    return { copied, savedPath };
  });

  ipcMain.on('app:boss-hide', () => {
    toggleBossHide();
  });

  ipcMain.on('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (petWin && !petWin.isDestroyed()) {
      if (isHiddenByBossKey) toggleBossHide();
      petWin.show();
      petWin.focus();
    }
  });

  app.whenReady().then(() => {
    registerStaticProtocol();
    appState = loadState();
    persistState();
    setupIPC();
    createWindows();
    createTrayIcon();
    registerBossKey();
    if (appState.settings.autoLaunch) {
      applyAutoLaunch(true);
    }

    screen.on('display-removed', ensurePetVisibleOnScreen);
    screen.on('display-metrics-changed', ensurePetVisibleOnScreen);
    setInterval(checkWorkBoundaryAutoSettle, 15000);
  });

  app.on('before-quit', () => {
    settleActiveSession();
  });

  app.on('will-quit', () => {
    settleActiveSession();
    globalShortcut.unregisterAll();
  });
}
