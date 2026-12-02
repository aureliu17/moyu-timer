import * as THREE from 'three';

/**
 * Modular Autonomous Pet Behavior & Event Director.
 * Add new idle/fishing moods here without touching Three.js scene/rig setup!
 */

export type IdleMood =
  | 'none'
  | 'sleep_twitch'
  | 'sleep_dream_tail'
  | 'sleep_deep_nod'
  | 'sleep_stretch'
  | 'sleep_yawn_stretch';

export type FishMood =
  | 'none'
  | 'fish_double_splash'
  | 'fish_curious_tilt'
  | 'fish_happy_groove'
  | 'fish_look_around'
  | 'fish_paw_shake'
  | 'fish_pounce_watch'
  | 'fish_tail_celebrate';

export type PetMood = IdleMood | FishMood;

export interface AutonomousDirectorState {
  mood: PetMood;
  elapsed: number;
  duration: number;
  nextCooldown: number;
  cancelling: boolean;
  weight: number;
}

const IDLE_MOODS: IdleMood[] = [
  'sleep_twitch',
  'sleep_dream_tail',
  'sleep_deep_nod',
  'sleep_stretch',
  'sleep_yawn_stretch',
];

const FISH_MOODS: FishMood[] = [
  'fish_double_splash',
  'fish_curious_tilt',
  'fish_happy_groove',
  'fish_look_around',
  'fish_paw_shake',
  'fish_pounce_watch',
  'fish_tail_celebrate',
];

/**
 * Daily harvest fish milestone progression inside the frosted bowl.
 * 1 fish default -> 2nd golden fish at ¥5 -> 3rd rose-peach fish at ¥15.
 */
export function getHarvestFishCount(todayTotal: number): number {
  if (todayTotal >= 15) return 3;
  if (todayTotal >= 5) return 2;
  return 1;
}

export function createDirectorState(): AutonomousDirectorState {
  return {
    mood: 'none',
    elapsed: 0,
    duration: 2.8,
    nextCooldown: 5.5,
    cancelling: false,
    weight: 0,
  };
}

export function cancelActiveMood(auto: AutonomousDirectorState) {
  if (auto.mood !== 'none') {
    auto.cancelling = true;
  } else {
    auto.nextCooldown = 4.5 + Math.random() * 4.5;
  }
}

/**
 * Advances the autonomous behavior director with smooth bell-curve entry/exit
 * so toggling fishing or ending a mood never causes abrupt pose snaps.
 */
export function stepAutonomousDirector(auto: AutonomousDirectorState, isFishing: boolean, dt: number): number {
  let targetAutoEnv = 0;

  if (auto.mood === 'none') {
    auto.nextCooldown -= dt;
    if (auto.nextCooldown <= 0) {
      if (isFishing) {
        auto.mood = FISH_MOODS[Math.floor(Math.random() * FISH_MOODS.length)];
        auto.duration = 2.6 + Math.random() * 1.8;
      } else {
        auto.mood = IDLE_MOODS[Math.floor(Math.random() * IDLE_MOODS.length)];
        auto.duration = 2.4 + Math.random() * 1.8;
      }
      auto.elapsed = 0;
      auto.cancelling = false;
    }
  } else if (!auto.cancelling) {
    auto.elapsed += dt;
    const u = Math.min(1, auto.elapsed / auto.duration);
    targetAutoEnv = Math.sin(u * Math.PI);
    if (auto.elapsed >= auto.duration) {
      auto.cancelling = true;
    }
  }

  auto.weight = THREE.MathUtils.damp(auto.weight, targetAutoEnv, 6.0, dt);
  if (auto.cancelling && auto.weight < 0.005) {
    auto.weight = 0;
    auto.mood = 'none';
    auto.cancelling = false;
    auto.nextCooldown = 5.5 + Math.random() * 7.0;
  }

  return auto.weight;
}

export interface BehaviorPoseOffsets {
  spineRx: number;
  sleepHeadRx: number;
  sleepHeadRz: number;
  fishHeadRx: number;
  fishHeadRy: number;
  fishHeadRz: number;
  fishPawRx: number;
  fishPawRz: number;
  tailSleepOffset: number;
  tailAmpBoost: number;
  happySquint: number;
  ripplePower: number;
  rippleRateBoost: number;
  pawFreq: number;
}

export function evaluateBehaviorOffsets(
  auto: AutonomousDirectorState,
  autoEnv: number,
  t: number,
  basePawRx: number,
): BehaviorPoseOffsets {
  let spineRx = 0;
  let sleepHeadRx = 0;
  let sleepHeadRz = 0;
  let fishHeadRx = 0;
  let fishHeadRy = 0;
  let fishHeadRz = 0;
  let fishPawRx = basePawRx;
  let fishPawRz = 0;
  let tailSleepOffset = 0;
  let tailAmpBoost = 0;
  let happySquint = 0;
  let ripplePower = 0;
  let rippleRateBoost = 0;
  let pawFreq = 2.7;

  switch (auto.mood) {
    case 'sleep_stretch':
      spineRx -= autoEnv * 0.06;
      break;
    case 'sleep_yawn_stretch':
      spineRx -= autoEnv * 0.095;
      sleepHeadRx -= autoEnv * 0.22;
      sleepHeadRz += autoEnv * 0.1;
      tailSleepOffset -= autoEnv * 0.18;
      break;
    case 'sleep_twitch':
      sleepHeadRz += Math.sin(auto.elapsed * 11) * 0.045 * autoEnv;
      break;
    case 'sleep_deep_nod':
      sleepHeadRx += autoEnv * 0.12;
      break;
    case 'sleep_dream_tail':
      tailSleepOffset += Math.sin(t * 4.2) * 0.12 * autoEnv;
      break;
    case 'fish_double_splash':
      pawFreq = THREE.MathUtils.lerp(2.7, 7.2, autoEnv);
      ripplePower = autoEnv;
      rippleRateBoost = autoEnv * 0.7;
      break;
    case 'fish_curious_tilt':
      fishHeadRz += autoEnv * 0.32;
      fishHeadRx += autoEnv * 0.05;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.14, autoEnv);
      break;
    case 'fish_happy_groove':
      fishHeadRz += Math.sin(t * 4.8) * 0.16 * autoEnv;
      fishHeadRx -= autoEnv * 0.05;
      tailAmpBoost += autoEnv * 0.65;
      happySquint = autoEnv * 0.92;
      break;
    case 'fish_look_around':
      fishHeadRx -= autoEnv * 0.1;
      fishHeadRy += Math.sin(auto.elapsed * 2.6) * 0.34 * autoEnv;
      break;
    case 'fish_paw_shake':
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.32, autoEnv);
      fishPawRz += Math.sin(t * 12) * 0.09 * autoEnv;
      break;
    case 'fish_pounce_watch': {
      fishHeadRx += autoEnv * 0.13;
      fishHeadRy += Math.sin(t * 1.6) * 0.1 * autoEnv;
      const pounce = Math.max(0, Math.sin(auto.elapsed * 4.5));
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.18 + pounce * 0.34, autoEnv);
      ripplePower = autoEnv;
      break;
    }
    case 'fish_tail_celebrate':
      fishHeadRx -= autoEnv * 0.07;
      fishHeadRz += Math.sin(t * 3.8) * 0.09 * autoEnv;
      tailAmpBoost += autoEnv * 0.95;
      break;
    default:
      break;
  }

  return {
    spineRx,
    sleepHeadRx,
    sleepHeadRz,
    fishHeadRx,
    fishHeadRy,
    fishHeadRz,
    fishPawRx,
    fishPawRz,
    tailSleepOffset,
    tailAmpBoost,
    happySquint,
    ripplePower,
    rippleRateBoost,
    pawFreq,
  };
}
