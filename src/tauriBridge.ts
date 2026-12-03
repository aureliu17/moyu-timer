import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AppState, MoyuAPI } from './types';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function createEventSubscriber<T>(eventName: string, callback: (payload: T) => void): () => void {
  let disposed = false;
  let unlisten: UnlistenFn | null = null;
  listen<T>(eventName, (ev) => {
    if (!disposed) callback(ev.payload);
  })
    .then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    })
    .catch(() => {
      // ignore if window closes before listener attaches
    });
  return () => {
    disposed = true;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

/**
 * Installs a drop-in `window.moyuAPI` backed by Tauri v2 Rust IPC when running inside Tauri.
 * Leaves Electron's preload `window.moyuAPI` and pure web preview mode 100% untouched!
 */
export function initTauriBridge(): void {
  if (typeof window === 'undefined' || window.moyuAPI || !isTauriRuntime()) {
    return;
  }

  const api: MoyuAPI = {
    isElectron: false,
    isTauri: true,
    getState: () => invoke<AppState>('store_get'),
    saveState: (nextState) => invoke<AppState>('store_save', { nextState }),
    onStateUpdated: (callback) => createEventSubscriber<AppState>('store:updated', callback),
    onVisibilityChanged: (callback) =>
      createEventSubscriber<boolean>('pet:visibility', (v) => callback(Boolean(v))),
    onCursorProbe: (callback) =>
      createEventSubscriber<{ x: number; y: number; inside: boolean }>('pet:cursor-probe', callback),
    toggleCard: () => {
      void invoke('pet_toggle_card');
    },
    closeCard: () => {
      void invoke('card_close');
    },
    movePetBy: (dx, dy) => {
      void invoke('pet_move_by', { dx: Math.round(dx), dy: Math.round(dy) });
    },
    endPetDrag: () => {
      void invoke('pet_drag_end');
    },
    setPetScale: (scale, persist = false) => {
      void invoke('pet_set_scale', { scale: Number(scale), persist: Boolean(persist) });
    },
    setIgnoreMouseEvents: (ignore) => {
      void invoke('pet_set_ignore_mouse', { ignore: Boolean(ignore) });
    },
    setBossKeyPaused: (paused) => {
      void invoke('app_set_bosskey_paused', { paused: Boolean(paused) });
    },
    saveShareCard: (dataUrl, defaultFileName) =>
      invoke<{ copied: boolean; savedPath: string | null }>('app_save_share_card', {
        dataUrl: String(dataUrl),
        defaultFileName: String(defaultFileName),
      }),
    bossHide: () => {
      void invoke('app_boss_hide');
    },
    quitApp: () => {
      void invoke('app_quit');
    },
  };

  window.moyuAPI = api;
}
