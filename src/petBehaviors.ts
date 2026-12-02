import * as THREE from 'three';

/**
 * Modular Autonomous Pet Behavior Director.
 * 3 distinct autonomous action libraries (Sleep / Fishing / Overtime) + tactile reactions.
 * Pure 3D body language, fish choreography, water ripples & aquarium glow — zero text bubbles.
 */

export type PetMode = 'idle' | 'slacking' | 'overtime';

export type IdleMood =
  | 'none'
  | 'sleep_yawn_stretch'
  | 'sleep_nod_startle'
  | 'sleep_dream_paddle'
  | 'sleep_peek_around'
  | 'sleep_deep_snore'
  | 'sleep_ear_twitch';

export type FishMood =
  | 'none'
  | 'fish_double_splash'
  | 'fish_boss_patrol'
  | 'fish_curious_tilt'
  | 'fish_pounce_watch'
  | 'fish_paw_shake'
  | 'fish_happy_groove'
  | 'fish_tail_swish';

export type OvertimeMood =
  | 'none'
  | 'overtime_heavy_sigh'
  | 'overtime_head_drop'
  | 'overtime_lazy_poke'
  | 'overtime_glare_up'
  | 'overtime_tail_droop';

export type SpecialEventMood =
  | 'event_new_fish_cheer'
  | 'event_fish_frenzy'
  | 'event_dizzy_recover';

export type PetMood = IdleMood | FishMood | OvertimeMood | SpecialEventMood;

export interface BehaviorContext {
  mode: PetMode;
  /** Minutes continuously spent in the current mode */
  stateMinutes: number;
  isFridayAfternoon: boolean;
  isAfternoonSlump: boolean;
}

export interface AutonomousDirectorState {
  mood: PetMood;
  lastMood: PetMood;
  elapsed: number;
  duration: number;
  nextCooldown: number;
  cancelling: boolean;
  weight: number;
  pendingEvent: { mood: SpecialEventMood; duration: number } | null;
}

const DEFAULT_EVENT_DURATIONS: Record<SpecialEventMood, number> = {
  event_new_fish_cheer: 4.0,
  event_fish_frenzy: 4.4,
  event_dizzy_recover: 2.3,
};

/**
 * Daily harvest fish progression driven by today's NET slacking duration (in seconds).
 * 1 fish default -> 20 min (1200s) unlocks 2nd golden fish -> 45 min (2700s) unlocks 3rd rose-peach fish.
 * Overtime deducts net slacking duration in real time, silently shrinking extra fish away if it drops below thresholds.
 */
export function getHarvestFishCount(netSlackingSec: number): number {
  if (netSlackingSec >= 45 * 60) return 3;
  if (netSlackingSec >= 20 * 60) return 2;
  return 1;
}

export function createDirectorState(): AutonomousDirectorState {
  return {
    mood: 'none',
    lastMood: 'none',
    elapsed: 0,
    duration: 2.8,
    nextCooldown: 2.8,
    cancelling: false,
    weight: 0,
    pendingEvent: null,
  };
}

export function cancelActiveMood(auto: AutonomousDirectorState) {
  auto.pendingEvent = null;
  if (auto.mood !== 'none') {
    auto.cancelling = true;
  } else {
    auto.nextCooldown = 2.6 + Math.random() * 2.4;
  }
}

/**
 * Smoothly queues a special event (new fish harvest, 3x poke frenzy, shake-drag dizzy).
 * If another mood is currently active, gracefully fades it out first so poses NEVER snap.
 */
export function triggerSpecialEvent(
  auto: AutonomousDirectorState,
  mood: SpecialEventMood,
  duration?: number,
) {
  const dur = duration ?? DEFAULT_EVENT_DURATIONS[mood];
  if (auto.mood === 'none' && auto.weight < 0.02) {
    auto.mood = mood;
    auto.elapsed = 0;
    auto.duration = dur;
    auto.cancelling = false;
    auto.pendingEvent = null;
  } else {
    auto.pendingEvent = { mood, duration: dur };
    auto.cancelling = true;
  }
}

function pickAvoidRepeat<T extends PetMood>(pool: T[], lastMood: PetMood): T {
  const filtered = pool.filter((m) => m !== lastMood);
  const src = filtered.length > 0 ? filtered : pool;
  return src[Math.floor(Math.random() * src.length)];
}

function pickNextIdleMood(ctx: BehaviorContext, lastMood: PetMood): { mood: IdleMood; duration: number } {
  const pool: IdleMood[] = [
    'sleep_yawn_stretch',
    'sleep_nod_startle',
    'sleep_dream_paddle',
    'sleep_peek_around',
    'sleep_deep_snore',
    'sleep_ear_twitch',
  ];

  if (ctx.stateMinutes >= 12 || ctx.isAfternoonSlump) {
    pool.push('sleep_yawn_stretch', 'sleep_deep_snore', 'sleep_nod_startle');
  }

  const mood = pickAvoidRepeat(pool, lastMood);
  const duration =
    mood === 'sleep_nod_startle' || mood === 'sleep_peek_around' || mood === 'sleep_deep_snore'
      ? 3.2 + Math.random() * 1.2
      : 2.6 + Math.random() * 1.2;
  return { mood, duration };
}

function pickNextFishMood(ctx: BehaviorContext, lastMood: PetMood): { mood: FishMood; duration: number } {
  const pool: FishMood[] = [
    'fish_double_splash',
    'fish_boss_patrol',
    'fish_curious_tilt',
    'fish_pounce_watch',
    'fish_paw_shake',
    'fish_happy_groove',
    'fish_tail_swish',
  ];

  if (ctx.stateMinutes >= 5) {
    pool.push('fish_boss_patrol');
  }
  if (ctx.stateMinutes >= 15 || ctx.isFridayAfternoon) {
    pool.push('fish_happy_groove', 'fish_tail_swish');
  }

  const mood = pickAvoidRepeat(pool, lastMood);
  const duration =
    mood === 'fish_boss_patrol' || mood === 'fish_pounce_watch'
      ? 3.2 + Math.random() * 1.2
      : 2.6 + Math.random() * 1.3;
  return { mood, duration };
}

function pickNextOvertimeMood(lastMood: PetMood): { mood: OvertimeMood; duration: number } {
  const pool: OvertimeMood[] = [
    'overtime_heavy_sigh',
    'overtime_head_drop',
    'overtime_lazy_poke',
    'overtime_glare_up',
    'overtime_tail_droop',
  ];

  const mood = pickAvoidRepeat(pool, lastMood);
  const duration =
    mood === 'overtime_glare_up' || mood === 'overtime_heavy_sigh'
      ? 3.4 + Math.random() * 1.1
      : 2.8 + Math.random() * 1.2;
  return { mood, duration };
}

/**
 * Advances the autonomous behavior director with smooth bell-curve entry/exit
 * so toggling modes, ending a mood, or chaining special events never snaps.
 */
export function stepAutonomousDirector(
  auto: AutonomousDirectorState,
  ctx: BehaviorContext,
  dt: number,
): number {
  let targetAutoEnv = 0;

  if (auto.mood === 'none') {
    if (auto.pendingEvent) {
      auto.mood = auto.pendingEvent.mood;
      auto.duration = auto.pendingEvent.duration;
      auto.elapsed = 0;
      auto.cancelling = false;
      auto.pendingEvent = null;
    } else {
      auto.nextCooldown -= dt;
      if (auto.nextCooldown <= 0) {
        const picked =
          ctx.mode === 'slacking'
            ? pickNextFishMood(ctx, auto.lastMood)
            : ctx.mode === 'overtime'
              ? pickNextOvertimeMood(auto.lastMood)
              : pickNextIdleMood(ctx, auto.lastMood);
        auto.mood = picked.mood;
        auto.lastMood = picked.mood;
        auto.duration = picked.duration;
        auto.elapsed = 0;
        auto.cancelling = false;
      }
    }
  } else if (!auto.cancelling) {
    auto.elapsed += dt;
    const u = Math.min(1, auto.elapsed / auto.duration);
    targetAutoEnv = Math.sin(u * Math.PI);
    if (auto.elapsed >= auto.duration) {
      auto.cancelling = true;
    }
  }

  const dampSpeed = auto.pendingEvent ? 9.5 : 6.2;
  auto.weight = THREE.MathUtils.damp(auto.weight, targetAutoEnv, dampSpeed, dt);

  if (auto.cancelling && auto.weight < 0.008) {
    auto.weight = 0;
    auto.cancelling = false;
    if (auto.pendingEvent) {
      auto.mood = auto.pendingEvent.mood;
      auto.duration = auto.pendingEvent.duration;
      auto.elapsed = 0;
      auto.pendingEvent = null;
    } else {
      auto.mood = 'none';
      const cadenceMult = ctx.mode === 'overtime' ? 1.15 : ctx.isFridayAfternoon ? 0.82 : 1.0;
      auto.nextCooldown = (3.2 + Math.random() * 3.0) * cadenceMult;
    }
  }

  return auto.weight;
}

export interface BehaviorPoseOffsets {
  spineRx: number;
  sleepHeadRx: number;
  sleepHeadRy: number;
  sleepHeadRz: number;
  fishHeadRx: number;
  fishHeadRy: number;
  fishHeadRz: number;
  overtimeHeadRx: number;
  overtimeHeadRy: number;
  overtimeHeadRz: number;
  sleepPawRx: number;
  fishPawRx: number;
  fishPawRz: number;
  overtimePawRx: number;
  tailSleepOffset: number;
  tailOvertimeOffset: number;
  tailAmpBoost: number;
  happySquint: number;
  forceWake: number;
  ripplePower: number;
  rippleRateBoost: number;
  pawFreq: number;
  fishSpeedBoost: number;
  lightGlowBoost: number;
  bubbleBoost: number;
}

export function evaluateBehaviorOffsets(
  auto: AutonomousDirectorState,
  autoEnv: number,
  t: number,
  basePawRx: number,
): BehaviorPoseOffsets {
  let spineRx = 0;
  let sleepHeadRx = 0;
  let sleepHeadRy = 0;
  let sleepHeadRz = 0;
  let fishHeadRx = 0;
  let fishHeadRy = 0;
  let fishHeadRz = 0;
  let overtimeHeadRx = 0;
  let overtimeHeadRy = 0;
  let overtimeHeadRz = 0;
  let sleepPawRx = 0;
  let fishPawRx = basePawRx;
  let fishPawRz = 0;
  let overtimePawRx = 0;
  let tailSleepOffset = 0;
  let tailOvertimeOffset = 0;
  let tailAmpBoost = 0;
  let happySquint = 0;
  let forceWake = 0;
  let ripplePower = 0;
  let rippleRateBoost = 0;
  let pawFreq = 2.7;
  let fishSpeedBoost = 0;
  let lightGlowBoost = 0;
  let bubbleBoost = 0;

  const u = auto.duration > 0 ? Math.min(1, auto.elapsed / auto.duration) : 0;

  switch (auto.mood) {
    // --- 1. Idle / Sleep Autonomous Library (6 moves) ---
    case 'sleep_yawn_stretch':
      spineRx -= autoEnv * 0.11;
      sleepHeadRx -= autoEnv * 0.25;
      sleepHeadRz += autoEnv * 0.14;
      tailSleepOffset -= autoEnv * 0.22;
      break;

    case 'sleep_nod_startle': {
      // Head dips heavy until ~58%, then cute little startle-jolt awake before dozing back off!
      if (u < 0.58) {
        const dip = Math.sin((u / 0.58) * Math.PI * 0.5);
        sleepHeadRx += dip * 0.22 * autoEnv;
      } else {
        const jolt = Math.sin(((u - 0.58) / 0.42) * Math.PI);
        sleepHeadRx -= jolt * 0.20 * autoEnv;
        sleepHeadRz += jolt * 0.12 * autoEnv;
        forceWake = jolt * 0.88 * autoEnv;
      }
      break;
    }

    case 'sleep_dream_paddle': {
      // Dreaming of fish: eyes closed, front paw gently paddles & tail flicks!
      const pad = Math.sin(auto.elapsed * 5.2);
      sleepPawRx += pad * 0.14 * autoEnv;
      tailSleepOffset += pad * 0.18 * autoEnv;
      sleepHeadRz += Math.cos(auto.elapsed * 2.6) * 0.06 * autoEnv;
      ripplePower = autoEnv * 0.45;
      break;
    }

    case 'sleep_peek_around': {
      // Briefly opens eyes, lifts head to look left & right around the desk, then settles back
      forceWake = autoEnv * 0.92;
      sleepHeadRx -= autoEnv * 0.19;
      sleepHeadRy += Math.sin(auto.elapsed * 2.7) * 0.34 * autoEnv;
      sleepHeadRz += Math.cos(auto.elapsed * 2.7) * 0.08 * autoEnv;
      tailSleepOffset += Math.sin(auto.elapsed * 3.5) * 0.1 * autoEnv;
      break;
    }

    case 'sleep_deep_snore': {
      // Noticeable deep slow rhythmic breathing & sleepy head bob
      const snore = Math.sin(auto.elapsed * 2.3);
      spineRx += snore * 0.055 * autoEnv;
      sleepHeadRx += (0.09 + snore * 0.065) * autoEnv;
      break;
    }

    case 'sleep_ear_twitch':
      sleepHeadRz += Math.sin(auto.elapsed * 12.5) * 0.075 * autoEnv;
      tailSleepOffset += Math.cos(auto.elapsed * 6.5) * 0.14 * autoEnv;
      break;

    // --- 2. Slacking / Fishing Autonomous Library (7 moves) ---
    case 'fish_double_splash':
      pawFreq = THREE.MathUtils.lerp(2.7, 7.4, autoEnv);
      ripplePower = autoEnv;
      rippleRateBoost = autoEnv * 0.78;
      bubbleBoost = autoEnv * 0.45;
      break;

    case 'fish_boss_patrol':
      // Alert "checking left & right if the boss is coming" with paw paused mid-air!
      fishHeadRx -= autoEnv * 0.16;
      fishHeadRy += Math.sin(auto.elapsed * 3.5) * 0.44 * autoEnv;
      fishHeadRz += Math.cos(auto.elapsed * 3.5) * 0.08 * autoEnv;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.26, autoEnv);
      break;

    case 'fish_curious_tilt':
      fishHeadRz += autoEnv * 0.35;
      fishHeadRx += autoEnv * 0.07;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.16, autoEnv);
      break;

    case 'fish_pounce_watch': {
      fishHeadRx += autoEnv * 0.15;
      fishHeadRy += Math.sin(t * 1.8) * 0.12 * autoEnv;
      const pounce = Math.max(0, Math.sin(auto.elapsed * 4.8));
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.20 + pounce * 0.36, autoEnv);
      ripplePower = autoEnv;
      fishSpeedBoost = autoEnv * 0.35;
      break;
    }

    case 'fish_paw_shake':
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.34, autoEnv);
      fishPawRz += Math.sin(t * 14) * 0.11 * autoEnv;
      break;

    case 'fish_happy_groove':
      fishHeadRz += Math.sin(t * 5.0) * 0.19 * autoEnv;
      fishHeadRx -= autoEnv * 0.06;
      tailAmpBoost += autoEnv * 0.85;
      happySquint = autoEnv * 0.92;
      break;

    case 'fish_tail_swish':
      fishHeadRx -= autoEnv * 0.09;
      fishHeadRz += Math.sin(t * 3.8) * 0.10 * autoEnv;
      tailAmpBoost += autoEnv * 1.05;
      lightGlowBoost = autoEnv * 0.35;
      break;

    // --- 3. Overtime / Exhausted Autonomous Library (5 moves) ---
    case 'overtime_heavy_sigh': {
      // Slow weary inhale lift, then heavy deflated slump
      const sighCurve = u < 0.32 ? -Math.sin((u / 0.32) * Math.PI) * 0.6 : Math.sin(((u - 0.32) / 0.68) * Math.PI);
      spineRx += sighCurve * 0.085 * autoEnv;
      overtimeHeadRx += sighCurve * 0.14 * autoEnv;
      tailOvertimeOffset += sighCurve * 0.10 * autoEnv;
      break;
    }

    case 'overtime_head_drop': {
      // Head sinks heavily toward bowl rim, weakly bobs back
      const sink = Math.sin(u * Math.PI);
      overtimeHeadRx += sink * 0.21 * autoEnv;
      overtimeHeadRz += sink * 0.10 * autoEnv;
      spineRx += sink * 0.045 * autoEnv;
      break;
    }

    case 'overtime_lazy_poke': {
      // Half-hearted slow single water tap with barely any energy
      const tap = Math.sin(u * Math.PI * 2);
      overtimePawRx += (-0.12 + Math.max(0, tap) * 0.16) * autoEnv;
      overtimeHeadRx += 0.06 * autoEnv;
      ripplePower = Math.max(0, tap) * 0.42 * autoEnv;
      break;
    }

    case 'overtime_glare_up': {
      // Briefly opens weary eyes and tilts head up to stare plaintively at the user!
      forceWake = autoEnv * 0.92;
      overtimeHeadRx -= autoEnv * 0.28;
      overtimeHeadRz -= autoEnv * 0.16;
      overtimeHeadRy += Math.sin(auto.elapsed * 1.9) * 0.15 * autoEnv;
      spineRx -= autoEnv * 0.035;
      break;
    }

    case 'overtime_tail_droop': {
      // Slow defeated tail flop
      const flop = Math.sin(auto.elapsed * 2.0);
      tailOvertimeOffset += flop * 0.16 * autoEnv;
      spineRx += autoEnv * 0.035;
      break;
    }

    // --- 4. Special Tactile & Harvest Events (work cleanly in ALL 3 modes!) ---
    case 'event_new_fish_cheer': {
      // Discovered a newly unlocked harvest fish swimming into the bowl!
      forceWake = autoEnv;
      const track = Math.sin(auto.elapsed * 3.8);
      sleepHeadRx += autoEnv * 0.06;
      sleepHeadRy += track * 0.24 * autoEnv;
      fishHeadRx += autoEnv * 0.12;
      fishHeadRy += track * 0.26 * autoEnv;
      overtimeHeadRx -= autoEnv * 0.16;
      overtimeHeadRy += track * 0.22 * autoEnv;
      tailSleepOffset += track * 0.2 * autoEnv;
      tailAmpBoost += autoEnv * 0.95;
      fishSpeedBoost = autoEnv * 0.7;
      ripplePower = autoEnv * 0.85;
      lightGlowBoost = autoEnv * 0.75;
      bubbleBoost = autoEnv * 0.65;
      break;
    }

    case 'event_fish_frenzy': {
      // 3x rapid tank pokes -> fish swirl party & cat tracks them eagerly!
      forceWake = autoEnv;
      const scan = Math.sin(auto.elapsed * 5.0);
      sleepHeadRx += autoEnv * 0.04;
      sleepHeadRy += scan * 0.34 * autoEnv;
      sleepHeadRz += Math.cos(auto.elapsed * 5.0) * 0.09 * autoEnv;
      fishHeadRx += autoEnv * 0.11;
      fishHeadRy += scan * 0.36 * autoEnv;
      fishHeadRz += Math.cos(auto.elapsed * 5.0) * 0.09 * autoEnv;
      overtimeHeadRx -= autoEnv * 0.18;
      overtimeHeadRy += scan * 0.30 * autoEnv;
      tailSleepOffset += scan * 0.16 * autoEnv;
      tailAmpBoost += autoEnv * 0.8;
      fishSpeedBoost = autoEnv * 1.15;
      ripplePower = autoEnv;
      rippleRateBoost = autoEnv * 1.0;
      bubbleBoost = autoEnv * 1.0;
      break;
    }

    case 'event_dizzy_recover': {
      // Cute gentle shake-off after user drags & shakes the pet rapidly across screen!
      const shake = Math.sin(auto.elapsed * 13.5);
      sleepHeadRz += shake * 0.2 * autoEnv;
      fishHeadRz += shake * 0.2 * autoEnv;
      overtimeHeadRz += shake * 0.2 * autoEnv;
      fishHeadRy += Math.cos(auto.elapsed * 13.5) * 0.1 * autoEnv;
      break;
    }

    default:
      break;
  }

  return {
    spineRx,
    sleepHeadRx,
    sleepHeadRy,
    sleepHeadRz,
    fishHeadRx,
    fishHeadRy,
    fishHeadRz,
    overtimeHeadRx,
    overtimeHeadRy,
    overtimeHeadRz,
    sleepPawRx,
    fishPawRx,
    fishPawRz,
    overtimePawRx,
    tailSleepOffset,
    tailOvertimeOffset,
    tailAmpBoost,
    happySquint,
    forceWake,
    ripplePower,
    rippleRateBoost,
    pawFreq,
    fishSpeedBoost,
    lightGlowBoost,
    bubbleBoost,
  };
}
