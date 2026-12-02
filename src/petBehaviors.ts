import * as THREE from 'three';

/**
 * Modular Autonomous Pet Behavior & Spontaneous Event Director.
 * Drives pure 3D body language, fish choreography, water ripples & aquarium glow
 * without any intrusive text speech bubbles.
 */

export type IdleMood =
  | 'none'
  | 'sleep_twitch'
  | 'sleep_dream_tail'
  | 'sleep_deep_nod'
  | 'sleep_stretch'
  | 'sleep_yawn_stretch'
  | 'sleep_deep_snore'
  | 'sleep_peek_nudge';

export type FishMood =
  | 'none'
  | 'fish_double_splash'
  | 'fish_curious_tilt'
  | 'fish_happy_groove'
  | 'fish_look_around'
  | 'fish_paw_shake'
  | 'fish_pounce_watch'
  | 'fish_tail_celebrate'
  | 'fish_boss_patrol'
  | 'fish_deep_groove';

export type SpecialEventMood =
  | 'event_stretch_nudge'
  | 'event_lunch_wiggle'
  | 'event_clockout_party'
  | 'event_coffee_milestone'
  | 'event_new_fish_cheer'
  | 'event_fish_frenzy'
  | 'event_dizzy_recover';

export type PetMood = IdleMood | FishMood | SpecialEventMood;

export interface BehaviorContext {
  isFishing: boolean;
  /** Minutes continuously spent in the current state (continuous work/idle OR continuous slacking) */
  stateMinutes: number;
  isFridayAfternoon: boolean;
  isAfternoonSlump: boolean;
}

export interface AutonomousDirectorState {
  mood: PetMood;
  elapsed: number;
  duration: number;
  nextCooldown: number;
  cancelling: boolean;
  weight: number;
  pendingEvent: { mood: SpecialEventMood; duration: number } | null;
}

const DEFAULT_EVENT_DURATIONS: Record<SpecialEventMood, number> = {
  event_stretch_nudge: 4.2,
  event_lunch_wiggle: 4.6,
  event_clockout_party: 5.8,
  event_coffee_milestone: 4.0,
  event_new_fish_cheer: 4.2,
  event_fish_frenzy: 4.6,
  event_dizzy_recover: 2.3,
};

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
    nextCooldown: 5.0,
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
    auto.nextCooldown = 4.2 + Math.random() * 4.2;
  }
}

/**
 * Smoothly queues a special event (milestone, workday clock, poke-combo, dizzy drop).
 * If another mood is currently active, gracefully fades it out first so poses NEVER snap!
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

function pickNextIdleMood(ctx: BehaviorContext): { mood: IdleMood; duration: number } {
  const pool: IdleMood[] = [
    'sleep_twitch',
    'sleep_dream_tail',
    'sleep_deep_nod',
    'sleep_stretch',
    'sleep_yawn_stretch',
  ];

  // After working/idling 15+ minutes, add cozy deep snore & deeper yawns
  if (ctx.stateMinutes >= 15) {
    pool.push('sleep_deep_snore', 'sleep_deep_snore', 'sleep_yawn_stretch');
  }
  // After 35+ minutes continuously working, cat occasionally peeks up & gently taps the water
  if (ctx.stateMinutes >= 35) {
    pool.push('sleep_peek_nudge', 'sleep_peek_nudge');
  }
  // Afternoon tea slump (14:45 - 15:45): extra cozy yawns & sleepy nods
  if (ctx.isAfternoonSlump) {
    pool.push('sleep_yawn_stretch', 'sleep_deep_nod');
  }

  const mood = pool[Math.floor(Math.random() * pool.length)];
  const duration =
    mood === 'sleep_deep_snore' || mood === 'sleep_peek_nudge'
      ? 3.4 + Math.random() * 1.4
      : 2.4 + Math.random() * 1.8;
  return { mood, duration };
}

function pickNextFishMood(ctx: BehaviorContext): { mood: FishMood; duration: number } {
  const pool: FishMood[] = [
    'fish_double_splash',
    'fish_curious_tilt',
    'fish_happy_groove',
    'fish_look_around',
    'fish_paw_shake',
    'fish_pounce_watch',
    'fish_tail_celebrate',
  ];

  // After 8+ minutes continuous slacking, cat checks for the boss more vigilantly!
  if (ctx.stateMinutes >= 8) {
    pool.push('fish_boss_patrol', 'fish_boss_patrol');
  }
  // After 18+ minutes continuous slacking, cat gets extra groovy & bold!
  if (ctx.stateMinutes >= 18) {
    pool.push('fish_deep_groove', 'fish_deep_groove', 'fish_tail_celebrate');
  }
  // Friday afternoon hype!
  if (ctx.isFridayAfternoon) {
    pool.push('fish_happy_groove', 'fish_tail_celebrate', 'fish_deep_groove');
  }

  const mood = pool[Math.floor(Math.random() * pool.length)];
  const duration =
    mood === 'fish_boss_patrol' || mood === 'fish_deep_groove'
      ? 3.4 + Math.random() * 1.5
      : 2.6 + Math.random() * 1.8;
  return { mood, duration };
}

/**
 * Advances the autonomous behavior director with smooth bell-curve entry/exit
 * so toggling fishing, ending a mood, or chaining special events never snaps.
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
        const picked = ctx.isFishing ? pickNextFishMood(ctx) : pickNextIdleMood(ctx);
        auto.mood = picked.mood;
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

  const dampSpeed = auto.pendingEvent ? 9.5 : 6.0;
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
      const cadenceMult = ctx.isFridayAfternoon ? 0.78 : 1.0;
      auto.nextCooldown = (5.0 + Math.random() * 6.5) * cadenceMult;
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
  sleepPawRx: number;
  fishPawRx: number;
  fishPawRz: number;
  tailSleepOffset: number;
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
  let sleepPawRx = 0;
  let fishPawRx = basePawRx;
  let fishPawRz = 0;
  let tailSleepOffset = 0;
  let tailAmpBoost = 0;
  let happySquint = 0;
  let forceWake = 0;
  let ripplePower = 0;
  let rippleRateBoost = 0;
  let pawFreq = 2.7;
  let fishSpeedBoost = 0;
  let lightGlowBoost = 0;
  let bubbleBoost = 0;

  switch (auto.mood) {
    // --- Idle / Sleep Moods ---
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
    case 'sleep_deep_snore': {
      // Deep slow peaceful breathing cycle after long continuous work
      const snore = Math.sin(auto.elapsed * 2.1);
      spineRx += snore * 0.042 * autoEnv;
      sleepHeadRx += (0.07 + snore * 0.05) * autoEnv;
      break;
    }
    case 'sleep_peek_nudge': {
      // Gently opens eyes, looks up at user, taps the water once to nudge you to stretch!
      forceWake = autoEnv * 0.85;
      sleepHeadRx -= autoEnv * 0.19;
      sleepHeadRz += autoEnv * 0.18;
      const tap = Math.max(0, Math.sin(auto.elapsed * 3.4));
      sleepPawRx += tap * 0.14 * autoEnv;
      ripplePower = autoEnv * 0.72;
      tailSleepOffset += Math.sin(t * 4.5) * 0.1 * autoEnv;
      break;
    }

    // --- Fishing / Slacking Moods ---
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
    case 'fish_boss_patrol': {
      // Sharp "checking left & right if the boss is coming" lookout with paw paused mid-air!
      fishHeadRx -= autoEnv * 0.16;
      fishHeadRy += Math.sin(auto.elapsed * 3.4) * 0.42 * autoEnv;
      fishHeadRz += Math.cos(auto.elapsed * 3.4) * 0.07 * autoEnv;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.24, autoEnv);
      break;
    }
    case 'fish_deep_groove':
      // Bold celebratory slacking groove after 18+ continuous minutes
      fishHeadRz += Math.sin(t * 5.2) * 0.2 * autoEnv;
      fishHeadRx += Math.sin(t * 2.6) * 0.06 * autoEnv;
      pawFreq = THREE.MathUtils.lerp(2.7, 5.8, autoEnv);
      tailAmpBoost += autoEnv * 0.95;
      happySquint = autoEnv * 0.85;
      ripplePower = autoEnv * 0.85;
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

    // --- Special Spontaneous & Milestone Events (work cleanly in BOTH sleep & fishing!) ---
    case 'event_stretch_nudge': {
      // Long continuous work (40+ min): wakes up, big cozy stretch, gentle water tap reminder
      forceWake = autoEnv;
      spineRx -= autoEnv * 0.095;
      sleepHeadRx -= autoEnv * 0.22;
      sleepHeadRz += Math.sin(auto.elapsed * 2.2) * 0.16 * autoEnv;
      fishHeadRx -= autoEnv * 0.12;
      fishHeadRz += Math.sin(auto.elapsed * 2.2) * 0.16 * autoEnv;
      const nudgeTap = Math.max(0, Math.sin(auto.elapsed * 3.8));
      sleepPawRx += nudgeTap * 0.16 * autoEnv;
      ripplePower = autoEnv * 0.8;
      tailSleepOffset -= autoEnv * 0.18;
      break;
    }
    case 'event_lunch_wiggle': {
      // Noon 12:00 lunchtime excitement!
      forceWake = autoEnv;
      const wig = Math.sin(auto.elapsed * 5.2);
      sleepHeadRx -= autoEnv * 0.16;
      sleepHeadRz += wig * 0.16 * autoEnv;
      fishHeadRx -= autoEnv * 0.09;
      fishHeadRz += wig * 0.16 * autoEnv;
      tailSleepOffset += wig * 0.18 * autoEnv;
      tailAmpBoost += autoEnv * 0.85;
      fishSpeedBoost = autoEnv * 0.65;
      ripplePower = autoEnv * 0.65;
      bubbleBoost = autoEnv * 0.5;
      break;
    }
    case 'event_clockout_party': {
      // Clock-out celebration (e.g. 18:00): joyful head bob, lively paw splashes, warm golden tank party!
      forceWake = autoEnv;
      const party = Math.sin(auto.elapsed * 6.0);
      spineRx -= autoEnv * 0.04;
      sleepHeadRx -= autoEnv * 0.18;
      sleepHeadRz += party * 0.2 * autoEnv;
      fishHeadRx -= autoEnv * 0.1;
      fishHeadRz += party * 0.2 * autoEnv;
      pawFreq = THREE.MathUtils.lerp(2.7, 7.6, autoEnv);
      sleepPawRx -= Math.abs(party) * 0.22 * autoEnv;
      fishPawRx = THREE.MathUtils.lerp(fishPawRx, -0.08 + party * 0.24, autoEnv);
      tailSleepOffset += party * 0.22 * autoEnv;
      tailAmpBoost += autoEnv * 1.15;
      ripplePower = autoEnv;
      rippleRateBoost = autoEnv * 0.9;
      fishSpeedBoost = autoEnv * 0.95;
      lightGlowBoost = autoEnv * 0.9;
      bubbleBoost = autoEnv * 0.85;
      break;
    }
    case 'event_coffee_milestone': {
      // Earned another full cup of coffee! Happy squint + proud little nod + warm glow
      forceWake = autoEnv;
      happySquint = autoEnv * 0.92;
      const sway = Math.sin(auto.elapsed * 4.8);
      sleepHeadRx -= autoEnv * 0.14;
      sleepHeadRz += sway * 0.15 * autoEnv;
      fishHeadRx -= autoEnv * 0.08;
      fishHeadRz += sway * 0.15 * autoEnv;
      tailAmpBoost += autoEnv * 0.85;
      ripplePower = autoEnv * 0.8;
      lightGlowBoost = autoEnv * 0.7;
      bubbleBoost = autoEnv * 0.55;
      break;
    }
    case 'event_new_fish_cheer': {
      // Discovered a newly unlocked harvest fish swimming into the bowl!
      forceWake = autoEnv;
      const track = Math.sin(auto.elapsed * 3.8);
      sleepHeadRx += autoEnv * 0.06;
      sleepHeadRy += track * 0.24 * autoEnv;
      fishHeadRx += autoEnv * 0.12;
      fishHeadRy += track * 0.26 * autoEnv;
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
    sleepPawRx,
    fishPawRx,
    fishPawRz,
    tailSleepOffset,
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
