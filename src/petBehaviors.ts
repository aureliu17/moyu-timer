import * as THREE from 'three';
export { getHarvestFishCount } from './store';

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
  | 'fish_hook_scoop'
  | 'fish_lick_paw'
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
  | 'event_dizzy_recover'
  | 'event_pet_bliss';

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
  event_pet_bliss: 2.9,
};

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
    'fish_hook_scoop',
    'fish_hook_scoop',
    'fish_lick_paw',
    'fish_lick_paw',
    'fish_double_splash',
    'fish_boss_patrol',
    'fish_curious_tilt',
    'fish_pounce_watch',
    'fish_paw_shake',
    'fish_happy_groove',
    'fish_tail_swish',
  ];

  if (ctx.stateMinutes >= 5) {
    pool.push('fish_boss_patrol', 'fish_lick_paw');
  }
  if (ctx.stateMinutes >= 15 || ctx.isFridayAfternoon) {
    pool.push('fish_happy_groove', 'fish_tail_swish');
  }

  const mood = pickAvoidRepeat(pool, lastMood);
  const duration =
    mood === 'fish_lick_paw' || mood === 'fish_boss_patrol' || mood === 'fish_pounce_watch'
      ? 3.3 + Math.random() * 1.1
      : mood === 'fish_hook_scoop'
        ? 2.7 + Math.random() * 0.7
        : 2.6 + Math.random() * 1.2;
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
  fishPawRy: number;
  fishPawRz: number;
  overtimePawRx: number;
  /** Extra upward hook curl on right wrist (negative = hooks up toward camera showing pink pads!) */
  wristHookOffset: number;
  /** Extra wrist flick roll (for wet paw shake!) */
  wristShakeRz: number;
  /** Left resting paw subtle press/knead offset */
  pawLRx: number;
  /** Independent left/right ear pitch (+ = perk forward, - = pin back) */
  earLRx: number;
  earRRx: number;
  /** Independent left/right ear flare (+ on L / - on R = airplane/droop!) */
  earLRz: number;
  earRRz: number;
  /** Independent left/right ear radar swivel */
  earLRy: number;
  earRRy: number;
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
  let fishPawRy = 0;
  let fishPawRz = 0;
  let overtimePawRx = 0;
  let wristHookOffset = 0;
  let wristShakeRz = 0;
  let pawLRx = 0;
  let earLRx = 0;
  let earRRx = 0;
  let earLRz = 0;
  let earRRz = 0;
  let earLRy = 0;
  let earRRy = 0;
  let tailSleepOffset = 0;
  let tailOvertimeOffset = 0;
  let tailAmpBoost = 0;
  let happySquint = 0;
  let forceWake = 0;
  let ripplePower = 0;
  let rippleRateBoost = 0;
  let pawFreq = 2.15;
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
      pawLRx += autoEnv * 0.14;
      earLRz += autoEnv * 0.24;
      earRRz -= autoEnv * 0.24;
      earLRx -= autoEnv * 0.16;
      earRRx -= autoEnv * 0.16;
      tailSleepOffset += autoEnv * 0.32;
      break;

    case 'sleep_nod_startle': {
      if (u < 0.58) {
        const dip = Math.sin((u / 0.58) * Math.PI * 0.5);
        sleepHeadRx += dip * 0.22 * autoEnv;
        earLRz += dip * 0.14 * autoEnv;
        earRRz -= dip * 0.14 * autoEnv;
      } else {
        const jolt = Math.sin(((u - 0.58) / 0.42) * Math.PI);
        sleepHeadRx -= jolt * 0.20 * autoEnv;
        sleepHeadRz += jolt * 0.12 * autoEnv;
        // Startled alert upright ears!
        earLRz -= jolt * 0.22 * autoEnv;
        earRRz += jolt * 0.22 * autoEnv;
        earLRx += jolt * 0.20 * autoEnv;
        earRRx += jolt * 0.20 * autoEnv;
        forceWake = jolt * 0.88 * autoEnv;
      }
      break;
    }

    case 'sleep_dream_paddle': {
      // Dreaming of fish: eyes closed, front paw gently scoops & hooks its pink toe beans!
      const pad = Math.sin(auto.elapsed * 4.8);
      sleepPawRx += pad * 0.15 * autoEnv;
      wristHookOffset -= Math.max(0, -pad) * 0.58 * autoEnv;
      tailSleepOffset += pad * 0.28 * autoEnv;
      sleepHeadRz += Math.cos(auto.elapsed * 2.4) * 0.06 * autoEnv;
      earLRx += Math.sin(auto.elapsed * 4.8) * 0.10 * autoEnv;
      ripplePower = autoEnv * 0.45;
      break;
    }

    case 'sleep_peek_around': {
      forceWake = autoEnv * 0.92;
      sleepHeadRx -= autoEnv * 0.16;
      const scan = Math.sin(auto.elapsed * 2.7);
      sleepHeadRy += scan * 0.22 * autoEnv;
      sleepHeadRz += Math.cos(auto.elapsed * 2.7) * 0.06 * autoEnv;
      // Radar ears swivel with look direction
      earLRx += 0.16 * autoEnv;
      earRRx += 0.16 * autoEnv;
      earLRy += scan * 0.22 * autoEnv;
      earRRy += scan * 0.22 * autoEnv;
      tailSleepOffset += Math.sin(auto.elapsed * 3.5) * 0.18 * autoEnv;
      break;
    }

    case 'sleep_deep_snore': {
      const snore = Math.sin(auto.elapsed * 2.3);
      spineRx += snore * 0.055 * autoEnv;
      sleepHeadRx += (0.09 + snore * 0.065) * autoEnv;
      pawLRx += snore * 0.05 * autoEnv;
      earLRz += (0.10 + snore * 0.04) * autoEnv;
      earRRz -= (0.10 + snore * 0.04) * autoEnv;
      break;
    }

    case 'sleep_ear_twitch': {
      // Crisp real-cat single-ear rapid radar flick while head stays mostly cozy!
      const flick = Math.pow(Math.max(0, Math.sin(auto.elapsed * 11.5)), 3);
      const flick2 = Math.pow(Math.max(0, Math.sin(auto.elapsed * 7.5 + 1.2)), 4);
      earLRz += flick * 0.46 * autoEnv;
      earLRx -= flick * 0.30 * autoEnv;
      earRRz -= flick2 * 0.34 * autoEnv;
      earRRx -= flick2 * 0.22 * autoEnv;
      sleepHeadRz += Math.sin(auto.elapsed * 5.0) * 0.03 * autoEnv;
      tailSleepOffset += Math.cos(auto.elapsed * 5.5) * 0.22 * autoEnv;
      break;
    }

    // --- 2. Slacking / Fishing Autonomous Library (9 distinct moves!) ---
    case 'fish_hook_scoop': {
      // Occasional signature cat hook-scoop ('偶尔勾手捞一捞'): gentle dip -> crisp upward hook flashing pink pads -> inspect!
      const dipPhase = u < 0.28 ? Math.sin((u / 0.28) * Math.PI) : 0;
      const hookPhase = u >= 0.24 && u < 0.84 ? Math.sin(((u - 0.24) / 0.60) * Math.PI) : 0;
      const scoopHold = Math.pow(Math.max(0, hookPhase), 0.72) * autoEnv;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, 0.13 * dipPhase - 0.36 * scoopHold, Math.min(1, dipPhase * autoEnv + scoopHold));
      fishPawRy += 0.26 * scoopHold;
      fishPawRz += 0.10 * scoopHold;
      wristHookOffset += 0.10 * dipPhase * autoEnv - 0.92 * scoopHold;
      fishHeadRx += 0.09 * scoopHold;
      fishHeadRz -= 0.09 * scoopHold;
      earLRx += 0.16 * scoopHold;
      earRRx += 0.16 * scoopHold;
      ripplePower = Math.max(dipPhase, scoopHold * 0.85) * autoEnv;
      rippleRateBoost = scoopHold * 0.65;
      bubbleBoost = scoopHold * 0.45;
      break;
    }

    case 'fish_lick_paw': {
      // Adorable kitten paw-lick ('举爪舔舔手'): lifts wet pink paw to muzzle & blissfully licks 3 times!
      const hold = Math.pow(Math.max(0, autoEnv), 0.75);
      const lickBob = Math.sin(auto.elapsed * 8.8);
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -1.22 + lickBob * 0.05, hold);
      fishPawRy += 0.32 * hold;
      fishPawRz += 0.20 * hold;
      wristHookOffset -= (0.72 + Math.max(0, lickBob) * 0.14) * hold;
      fishHeadRx += (0.15 + lickBob * 0.065) * hold;
      fishHeadRy -= 0.10 * hold;
      fishHeadRz -= 0.09 * hold;
      // Blissful closed smile eyes + cozy airplane ears!
      happySquint = hold * 0.96;
      earLRz += 0.26 * hold;
      earRRz -= 0.26 * hold;
      earLRx -= 0.10 * hold;
      earRRx -= 0.10 * hold;
      tailAmpBoost += hold * 0.45;
      break;
    }

    case 'fish_double_splash':
      pawFreq = THREE.MathUtils.lerp(2.15, 6.2, autoEnv);
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.06 + Math.sin(auto.elapsed * 6.5) * 0.18, autoEnv);
      wristHookOffset -= Math.max(0, -Math.sin(auto.elapsed * 6.5)) * 0.52 * autoEnv;
      earLRx += autoEnv * 0.14;
      earRRx += autoEnv * 0.14;
      ripplePower = autoEnv;
      rippleRateBoost = autoEnv * 0.78;
      bubbleBoost = autoEnv * 0.45;
      break;

    case 'fish_boss_patrol': {
      // Alert "checking left & right if the boss is coming" (safe chibi neck yaw -> 0% clipping!) + guilty hooked paw!
      const scan = Math.sin(auto.elapsed * 3.5);
      fishHeadRx -= autoEnv * 0.14;
      fishHeadRy += scan * 0.24 * autoEnv;
      fishHeadRz += Math.cos(auto.elapsed * 3.5) * 0.06 * autoEnv;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.28, autoEnv);
      fishPawRy += 0.18 * autoEnv;
      wristHookOffset -= autoEnv * 0.68;
      earLRz -= autoEnv * 0.14;
      earRRz += autoEnv * 0.14;
      earLRx += autoEnv * 0.20;
      earRRx += autoEnv * 0.20;
      earLRy += scan * 0.26 * autoEnv;
      earRRy += scan * 0.26 * autoEnv;
      break;
    }

    case 'fish_curious_tilt':
      fishHeadRz += autoEnv * 0.23;
      fishHeadRx += autoEnv * 0.05;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.16, autoEnv);
      wristHookOffset -= autoEnv * 0.36;
      earLRz -= autoEnv * 0.12;
      earRRz -= autoEnv * 0.24;
      earLRx += autoEnv * 0.16;
      break;

    case 'fish_pounce_watch': {
      fishHeadRx += autoEnv * 0.12;
      fishHeadRy += Math.sin(t * 1.8) * 0.10 * autoEnv;
      const pounce = Math.max(0, Math.sin(auto.elapsed * 4.8));
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.26 + pounce * 0.38, autoEnv);
      fishPawRy += (1 - pounce) * 0.20 * autoEnv;
      wristHookOffset -= (1 - pounce) * 0.74 * autoEnv;
      earLRx += autoEnv * 0.22;
      earRRx += autoEnv * 0.22;
      earLRz += autoEnv * 0.12;
      earRRz -= autoEnv * 0.12;
      ripplePower = autoEnv;
      fishSpeedBoost = autoEnv * 0.35;
      break;
    }

    case 'fish_paw_shake':
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.34, autoEnv);
      fishPawRy += 0.20 * autoEnv;
      fishPawRz += Math.sin(t * 15) * 0.09 * autoEnv;
      wristHookOffset -= autoEnv * 0.64;
      wristShakeRz += Math.sin(t * 22) * 0.34 * autoEnv;
      earLRz += Math.sin(t * 15) * 0.10 * autoEnv;
      earRRz -= Math.sin(t * 15) * 0.10 * autoEnv;
      break;

    case 'fish_happy_groove':
      fishHeadRz += Math.sin(t * 5.0) * 0.15 * autoEnv;
      fishHeadRx -= autoEnv * 0.06;
      pawLRx += Math.sin(t * 5.0) * 0.10 * autoEnv;
      earLRz += autoEnv * 0.30;
      earRRz -= autoEnv * 0.30;
      earLRx -= autoEnv * 0.12;
      earRRx -= autoEnv * 0.12;
      tailAmpBoost += autoEnv * 0.85;
      happySquint = autoEnv * 0.92;
      break;

    case 'fish_tail_swish':
      fishHeadRx -= autoEnv * 0.09;
      fishHeadRz += Math.sin(t * 3.8) * 0.10 * autoEnv;
      earLRx += Math.sin(t * 3.8) * 0.10 * autoEnv;
      earRRx -= Math.sin(t * 3.8) * 0.10 * autoEnv;
      tailAmpBoost += autoEnv * 1.15;
      lightGlowBoost = autoEnv * 0.35;
      break;

    // --- 3. Overtime / Exhausted Autonomous Library (5 moves) ---
    case 'overtime_heavy_sigh': {
      const sighCurve = u < 0.32 ? -Math.sin((u / 0.32) * Math.PI) * 0.6 : Math.sin(((u - 0.32) / 0.68) * Math.PI);
      spineRx += sighCurve * 0.085 * autoEnv;
      overtimeHeadRx += sighCurve * 0.14 * autoEnv;
      earLRx += Math.max(0, sighCurve) * 0.14 * autoEnv;
      earRRx += Math.max(0, sighCurve) * 0.14 * autoEnv;
      earLRz += Math.max(0, sighCurve) * 0.10 * autoEnv;
      earRRz -= Math.max(0, sighCurve) * 0.10 * autoEnv;
      tailOvertimeOffset += sighCurve * 0.16 * autoEnv;
      break;
    }

    case 'overtime_head_drop': {
      const sink = Math.sin(u * Math.PI);
      overtimeHeadRx += sink * 0.21 * autoEnv;
      overtimeHeadRz += sink * 0.10 * autoEnv;
      spineRx += sink * 0.045 * autoEnv;
      earLRx += sink * 0.14 * autoEnv;
      earRRx += sink * 0.14 * autoEnv;
      earLRz += sink * 0.10 * autoEnv;
      earRRz -= sink * 0.10 * autoEnv;
      break;
    }

    case 'overtime_lazy_poke': {
      const tap = Math.sin(u * Math.PI * 2);
      overtimePawRx += (-0.14 + Math.max(0, tap) * 0.18) * autoEnv;
      wristHookOffset -= Math.max(0, -tap) * 0.32 * autoEnv;
      overtimeHeadRx += 0.06 * autoEnv;
      ripplePower = Math.max(0, tap) * 0.42 * autoEnv;
      break;
    }

    case 'overtime_glare_up': {
      forceWake = autoEnv * 0.92;
      overtimeHeadRx -= autoEnv * 0.28;
      overtimeHeadRz -= autoEnv * 0.16;
      overtimeHeadRy += Math.sin(auto.elapsed * 1.9) * 0.15 * autoEnv;
      // Plaintively lifts forward-folded ears halfway up while staring at user
      earLRz -= autoEnv * 0.22;
      earRRz += autoEnv * 0.22;
      earLRx -= autoEnv * 0.55;
      earRRx -= autoEnv * 0.55;
      spineRx -= autoEnv * 0.035;
      break;
    }

    case 'overtime_tail_droop': {
      const flop = Math.sin(auto.elapsed * 2.0);
      tailOvertimeOffset += flop * 0.24 * autoEnv;
      spineRx += autoEnv * 0.035;
      break;
    }

    // --- 4. Special Tactile & Harvest Events (work cleanly in ALL 3 modes!) ---
    case 'event_new_fish_cheer': {
      forceWake = autoEnv;
      const track = Math.sin(auto.elapsed * 3.8);
      sleepHeadRx += autoEnv * 0.05;
      sleepHeadRy += track * 0.18 * autoEnv;
      fishHeadRx += autoEnv * 0.09;
      fishHeadRy += track * 0.20 * autoEnv;
      overtimeHeadRx -= autoEnv * 0.15;
      overtimeHeadRy += track * 0.18 * autoEnv;
      earLRz -= autoEnv * 0.16;
      earRRz += autoEnv * 0.16;
      earLRx += autoEnv * 0.18;
      earRRx += autoEnv * 0.18;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.32, autoEnv);
      fishPawRy += 0.22 * autoEnv;
      wristHookOffset -= autoEnv * 0.72;
      tailSleepOffset += track * 0.34 * autoEnv;
      tailAmpBoost += autoEnv * 1.1;
      fishSpeedBoost = autoEnv * 0.7;
      ripplePower = autoEnv * 0.85;
      lightGlowBoost = autoEnv * 0.75;
      bubbleBoost = autoEnv * 0.65;
      break;
    }

    case 'event_fish_frenzy': {
      forceWake = autoEnv;
      const scan = Math.sin(auto.elapsed * 5.0);
      sleepHeadRx += autoEnv * 0.04;
      sleepHeadRy += scan * 0.22 * autoEnv;
      sleepHeadRz += Math.cos(auto.elapsed * 5.0) * 0.07 * autoEnv;
      fishHeadRx += autoEnv * 0.09;
      fishHeadRy += scan * 0.24 * autoEnv;
      fishHeadRz += Math.cos(auto.elapsed * 5.0) * 0.07 * autoEnv;
      overtimeHeadRx -= autoEnv * 0.16;
      overtimeHeadRy += scan * 0.20 * autoEnv;
      earLRx += autoEnv * 0.20;
      earRRx += autoEnv * 0.20;
      earLRy += scan * 0.28 * autoEnv;
      earRRy += scan * 0.28 * autoEnv;
      wristHookOffset -= autoEnv * 0.48;
      tailSleepOffset += scan * 0.28 * autoEnv;
      tailAmpBoost += autoEnv * 0.95;
      fishSpeedBoost = autoEnv * 1.15;
      ripplePower = autoEnv;
      rippleRateBoost = autoEnv * 1.0;
      bubbleBoost = autoEnv * 1.0;
      break;
    }

    case 'event_dizzy_recover': {
      const shake = Math.sin(auto.elapsed * 13.5);
      sleepHeadRz += shake * 0.14 * autoEnv;
      fishHeadRz += shake * 0.14 * autoEnv;
      overtimeHeadRz += shake * 0.14 * autoEnv;
      fishHeadRy += Math.cos(auto.elapsed * 13.5) * 0.08 * autoEnv;
      earLRz += (0.28 + shake * 0.22) * autoEnv;
      earRRz -= (0.28 - shake * 0.22) * autoEnv;
      break;
    }

    case 'event_pet_bliss': {
      // Dedicated "摸摸头" signature choreography (strictly anti-clipping safe envelope!):
      // centers head cleanly, cozy gentle cheek-nuzzle sway, soft airplane ears,
      // happy alternating two-paw kneading ("踩奶") flashing pink pads, ^ ^ squint & joyful tail swish!
      const hold = Math.pow(Math.max(0, autoEnv), 0.72);
      const nuzzle = Math.sin(auto.elapsed * 4.2);
      const nuzzleCos = Math.cos(auto.elapsed * 4.2);
      const knead = Math.sin(auto.elapsed * 7.2);

      // Subtle cozy back lift (stays well clear of neck/head!)
      spineRx -= 0.032 * hold;

      // Center base head tilt first, then apply symmetric clip-free left-right nuzzle sway!
      sleepHeadRx -= 0.10 * hold;
      sleepHeadRy += (0.04 + nuzzleCos * 0.08) * hold;
      sleepHeadRz += (0.12 + nuzzle * 0.11) * hold;

      fishHeadRx -= 0.05 * hold;
      fishHeadRy += nuzzleCos * 0.08 * hold;
      fishHeadRz += nuzzle * 0.11 * hold;

      overtimeHeadRx -= 0.20 * hold;
      overtimeHeadRy += (-0.02 + nuzzleCos * 0.08) * hold;
      overtimeHeadRz += (-0.14 + nuzzle * 0.11) * hold;

      // Single-source cozy airplane ears (never hits back/shoulder!)
      earLRz += 0.28 * hold;
      earRRz -= 0.28 * hold;
      earLRx -= 0.10 * hold;
      earRRx -= 0.10 * hold;

      // Alternating joyful front-paw kneading ("踩奶") showing pink pads cleanly below chin
      pawLRx += knead * 0.11 * hold;
      const rightKnead = -0.22 - knead * 0.09;
      sleepPawRx = THREE.MathUtils.lerp(sleepPawRx, rightKnead, hold);
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, rightKnead, hold);
      overtimePawRx = THREE.MathUtils.lerp(overtimePawRx, rightKnead, hold);
      fishPawRy += 0.16 * hold;
      wristHookOffset -= (0.48 + Math.max(0, -knead) * 0.18) * hold;
      wristShakeRz += nuzzle * 0.08 * hold;

      // Joyful high tail swish + happy ^ ^ eyes!
      tailSleepOffset += Math.sin(auto.elapsed * 5.4) * 0.42 * hold;
      tailOvertimeOffset += Math.sin(auto.elapsed * 5.4) * 0.38 * hold;
      tailAmpBoost += 1.15 * hold;
      happySquint = hold;
      lightGlowBoost = 0.26 * hold;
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
    fishPawRy,
    fishPawRz,
    overtimePawRx,
    wristHookOffset,
    wristShakeRz,
    pawLRx,
    earLRx,
    earRRx,
    earLRz,
    earRRz,
    earLRy,
    earRRy,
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
