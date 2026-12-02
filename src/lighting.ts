import * as THREE from 'three';
import type { LightingMode } from './types';

export type TimeBand = 'day' | 'sunset' | 'night';

export interface TimeLightPreset {
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  keyColor: THREE.Color;
  keyIntensity: number;
  fillColor: THREE.Color;
  fillIntensity: number;
  rimColor: THREE.Color;
  rimIntensity: number;
  fishGlowMult: number;
}

/**
 * Natural time-of-day lighting presets calibrated for sunlit clay + frosted glass.
 * - day (06:00-16:59): bright sunlit cream & vibrant turquoise water
 * - sunset (17:00-19:59): warm honey-peach golden hour rim
 * - night (20:00-05:59): cozy desk lamp key + luminous aquarium night-light
 */
export const LIGHT_PRESETS: Record<TimeBand, TimeLightPreset> = {
  day: {
    hemiSky: new THREE.Color('#fff5e4'),
    hemiGround: new THREE.Color('#ffd8bc'),
    hemiIntensity: 1.15,
    keyColor: new THREE.Color('#ffe3b8'),
    keyIntensity: 1.85,
    fillColor: new THREE.Color('#dff8ff'),
    fillIntensity: 0.72,
    rimColor: new THREE.Color('#ffdfb3'),
    rimIntensity: 1.35,
    fishGlowMult: 1.0,
  },
  sunset: {
    hemiSky: new THREE.Color('#ffecd4'),
    hemiGround: new THREE.Color('#ffc9a3'),
    hemiIntensity: 1.04,
    keyColor: new THREE.Color('#ffc788'),
    keyIntensity: 1.92,
    fillColor: new THREE.Color('#d8e8ff'),
    fillIntensity: 0.62,
    rimColor: new THREE.Color('#ffac6e'),
    rimIntensity: 1.56,
    fishGlowMult: 1.28,
  },
  night: {
    hemiSky: new THREE.Color('#dce7ff'),
    hemiGround: new THREE.Color('#ffd7be'),
    hemiIntensity: 0.9,
    keyColor: new THREE.Color('#ffdba8'),
    keyIntensity: 1.4,
    fillColor: new THREE.Color('#b9ddff'),
    fillIntensity: 0.68,
    rimColor: new THREE.Color('#cae5ff'),
    rimIntensity: 1.2,
    fishGlowMult: 1.65,
  },
};

export function getTimeBand(mode: LightingMode): TimeBand {
  if (mode === 'sunlit') return 'day';
  const h = new Date().getHours();
  if (h >= 17 && h < 20) return 'sunset';
  if (h >= 20 || h < 6) return 'night';
  return 'day';
}
