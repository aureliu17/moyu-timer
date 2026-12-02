// Minimalist Web Audio API synthesizer for ultra-gentle healing ASMR desktop pet sounds.
// Zero external audio assets required; silent by default unless enabled in settings.

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playWaterDrop(ctx: AudioContext, startTime: number, startHz: number, endHz: number, gainPeak = 0.08, dur = 0.16) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startHz, startTime);
  osc.frequency.exponentialRampToValueAtTime(endHz, startTime + dur);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + dur + 0.02);
}

export function playStartFishingSound(enabled: boolean) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Bright soothing rising water droplet + soft harmonic bell
  playWaterDrop(ctx, now, 420, 760, 0.085, 0.14);
  playWaterDrop(ctx, now + 0.09, 640, 980, 0.055, 0.19);
}

export function playStopFishingSound(enabled: boolean) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Gentle descending lullaby droplet
  playWaterDrop(ctx, now, 620, 410, 0.065, 0.18);
}

export function playPokeTankSound(enabled: boolean) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Soft glass tap + playful double water bubble bloop
  playWaterDrop(ctx, now, 1180, 1080, 0.038, 0.07);
  playWaterDrop(ctx, now + 0.05, 480, 860, 0.075, 0.12);
  playWaterDrop(ctx, now + 0.15, 620, 1040, 0.055, 0.11);
}

export function playPetHeadSound(enabled: boolean) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Soft warm chime + tiny cozy purr flutter
  playWaterDrop(ctx, now, 523.25, 659.25, 0.05, 0.18);
  playWaterDrop(ctx, now + 0.10, 783.99, 880.0, 0.04, 0.22);
}

export function playNewFishSound(enabled: boolean) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Shimmering 3-note ascending water harp
  playWaterDrop(ctx, now, 587.33, 610, 0.055, 0.20);
  playWaterDrop(ctx, now + 0.11, 783.99, 810, 0.055, 0.22);
  playWaterDrop(ctx, now + 0.22, 1046.5, 1090, 0.06, 0.30);
}

export function playCelebrateSound(enabled: boolean) {
  if (!enabled) return;
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  // Soft warm 4-note music-box chime for coffee milestone / clock-out party
  playWaterDrop(ctx, now, 523.25, 535, 0.05, 0.18);
  playWaterDrop(ctx, now + 0.09, 659.25, 675, 0.05, 0.18);
  playWaterDrop(ctx, now + 0.18, 783.99, 800, 0.055, 0.22);
  playWaterDrop(ctx, now + 0.29, 1046.5, 1075, 0.065, 0.34);
}
