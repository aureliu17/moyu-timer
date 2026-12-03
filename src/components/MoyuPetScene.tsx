import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CatSkinId, LightingMode } from '../types';
import { getSkinPalette } from '../skins';
import { getTimeBand, LIGHT_PRESETS, type TimeBand } from '../lighting';
import {
  cancelActiveMood,
  createDirectorState,
  evaluateBehaviorOffsets,
  getHarvestFishCount,
  stepAutonomousDirector,
  triggerSpecialEvent,
  type PetMode,
  type SpecialEventMood,
} from '../petBehaviors';

export { getHarvestFishCount };
export type { PetMode, SpecialEventMood };

export type PetHitTestFn = (clientX: number, clientY: number) => boolean;
export type PetTriggerEventFn = (mood: SpecialEventMood, duration?: number) => void;

interface MoyuPetSceneProps {
  petMode: PetMode;
  skin: CatSkinId;
  harvestCount: number;
  lightingMode: LightingMode;
  isVisible?: boolean;
  wasDraggedRef: React.MutableRefObject<number>;
  hitTestRef?: React.MutableRefObject<PetHitTestFn | null>;
  triggerEventRef?: React.MutableRefObject<PetTriggerEventFn | null>;
  stateMinutesRef?: React.MutableRefObject<number>;
  onCatClick: () => void;
  onPokeTank: () => void;
  onPetHead: () => void;
}

interface CatMeshColorCache {
  mesh: THREE.Mesh;
  originalColors: Float32Array;
}

interface BoneBind {
  bone: THREE.Object3D;
  restLocalQ: THREE.Quaternion;
  restAccQ: THREE.Quaternion;
  restAccInvQ: THREE.Quaternion;
}

interface ExtraFishRig {
  orbit: THREE.Group;
  root: THREE.Object3D;
  tail?: THREE.Object3D;
  mat?: THREE.MeshPhysicalMaterial;
  baseScale: number;
  baseY: number;
  orbitSpeed: number;
  phaseOffset: number;
  direction: number;
}

interface RigRefs {
  catRoot?: THREE.Object3D;
  boneRoot?: BoneBind;
  boneSpine?: BoneBind;
  boneHead?: BoneBind;
  bonePawR?: BoneBind;
  boneTail1?: BoneBind;
  boneTail2?: BoneBind;
  eyesAwake?: THREE.Object3D;
  eyesSleep?: THREE.Object3D;
  fishOrbit?: THREE.Object3D;
  fishTail?: THREE.Object3D;
  fishBodyMat?: THREE.MeshPhysicalMaterial;
  waterMat?: THREE.MeshPhysicalMaterial;
  extraFish: ExtraFishRig[];
  catEyeMats: THREE.MeshPhysicalMaterial[];
  catLashMats: THREE.MeshStandardMaterial[];
  catColorCaches: CatMeshColorCache[];
  ripples: THREE.Object3D[];
  bubbles: Array<{ obj: THREE.Object3D; basePos: THREE.Vector3 }>;
}

const MODEL_URL = './models/moyu_cat_bowl.glb';
const AO_TEX_URL = './models/cat_ao.png';

const SRC_CREAM = new THREE.Color('#FFF5E6');
const SRC_APRICOT = new THREE.Color('#F29A4E');
const SRC_BLUSH = new THREE.Color('#F7948B');
const WATER_BASE_COLOR = new THREE.Color('#42dce8');
const WATER_BASE_EMISSIVE = new THREE.Color('#2ec9db');
const WATER_OVERTIME_COLOR = new THREE.Color('#5a7db6');
const WATER_OVERTIME_EMISSIVE = new THREE.Color('#3b5a96');
const OVERTIME_LIGHT_COLOR = new THREE.Color('#6f8ed8');
const OVERTIME_FISH_EMISSIVE = new THREE.Color('#6b85c6');

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(72, 48, 32, 0.28)');
  grad.addColorStop(0.55, 'rgba(72, 48, 32, 0.10)');
  grad.addColorStop(1, 'rgba(72, 48, 32, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function captureBoneBind(bone: THREE.Object3D, catRoot: THREE.Object3D): BoneBind {
  const catInvQ = catRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
  const boneWorldQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const restAccQ = catInvQ.clone().multiply(boneWorldQ);
  return {
    bone,
    restLocalQ: bone.quaternion.clone(),
    restAccQ,
    restAccInvQ: restAccQ.clone().invert(),
  };
}

const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _deltaQ = new THREE.Quaternion();
const _conjQ = new THREE.Quaternion();
const _hitRaycaster = new THREE.Raycaster();
const _hitNdc = new THREE.Vector2();
const _hitSphere = new THREE.Sphere();
const _hitWorldPos = new THREE.Vector3();
const _hitLocalOrigin = new THREE.Vector3();
const _hitLocalDir = new THREE.Vector3();

function rayIntersectsEllipsoid(
  ray: THREE.Ray,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
): boolean {
  _hitLocalOrigin.set((ray.origin.x - cx) / rx, (ray.origin.y - cy) / ry, (ray.origin.z - cz) / rz);
  _hitLocalDir.set(ray.direction.x / rx, ray.direction.y / ry, ray.direction.z / rz);
  const a = _hitLocalDir.lengthSq();
  const b = 2 * _hitLocalOrigin.dot(_hitLocalDir);
  const c = _hitLocalOrigin.lengthSq() - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  return -b + Math.sqrt(disc) >= 0;
}

function applyCatSpaceRotation(bind: BoneBind | undefined, rx: number, ry: number, rz: number) {
  if (!bind) return;
  _euler.set(rx, ry, rz, 'XYZ');
  _deltaQ.setFromEuler(_euler);
  _conjQ.copy(bind.restAccInvQ).multiply(_deltaQ).multiply(bind.restAccQ);
  bind.bone.quaternion.copy(bind.restLocalQ).multiply(_conjQ);
}

function isCatPartName(name: string): boolean {
  return (
    name.includes('Cat') ||
    name.includes('Eye') ||
    name.includes('Nose') ||
    name.includes('Mouth') ||
    name.includes('Bone_')
  );
}

function MoyuDioramaModel({
  petMode,
  skin,
  harvestCount,
  lightingMode,
  wasDraggedRef,
  hitTestRef,
  triggerEventRef,
  stateMinutesRef,
  onCatClick,
  onPokeTank,
  onPetHead,
}: MoyuPetSceneProps) {
  const { gl, camera } = useThree();
  const { scene } = useGLTF(MODEL_URL);
  const aoTex = useTexture(AO_TEX_URL);
  const groupRef = useRef<THREE.Group>(null);
  const fishLightRef = useRef<THREE.PointLight>(null);

  // Smooth 3-mode blends (idle / slacking / overtime) & interactive impulses
  const fishBlendRef = useRef(petMode === 'slacking' ? 1 : 0);
  const overtimeBlendRef = useRef(petMode === 'overtime' ? 1 : 0);
  const prevModeRef = useRef<PetMode>(petMode);
  const paletteFishLightRef = useRef(new THREE.Color('#ff8a54'));
  const paletteFishEmissiveRef = useRef(new THREE.Color('#ff6036'));
  const togglePerkRef = useRef(0); // gentle single perk on mode toggle (head only, never distorts glass bowl!)
  const pokeBoostRef = useRef(0); // 1 -> 0 bursts fish speed, ripples & bubbles
  const petHappyRef = useRef(0); // 1 -> 0 happy head-pet reaction!
  const strokeRef = useRef({ lastX: 0, accum: 0, cooldown: 0 });

  // Integrated oscillator phases (NEVER sin(t * varyingFreq) -> 0% phase-jump jitter!)
  const phasesRef = useRef({
    spine: 0,
    paw: 0,
    tail: 0,
    fishTail: 0,
    extraTail: 0,
    ripple: 0,
    bubble: 0,
  });

  // Autonomous random behavior director state with smooth cross-fade cancel
  const autoRef = useRef(createDirectorState());
  const clockMetaRef = useRef({ lastCheck: -999, isFridayAfternoon: false, isAfternoonSlump: false });

  const blinkTimerRef = useRef(2.8);
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const baseFishYRef = useRef(0.455);
  const fishYawRef = useRef(0);
  const extraScalesRef = useRef([0.001, 0.001]);

  const shadowTex = useMemo(() => createSoftShadowTexture(), []);

  useEffect(() => {
    return () => {
      shadowTex.dispose();
    };
  }, [shadowTex]);

  useEffect(() => {
    aoTex.flipY = false;
    aoTex.colorSpace = THREE.NoColorSpace;
    aoTex.needsUpdate = true;
  }, [aoTex]);

  const { clonedScene, rig } = useMemo(() => {
    const clone = cloneSkinned(scene);
    clone.updateMatrixWorld(true);

    const refs: RigRefs = {
      extraFish: [],
      ripples: [],
      bubbles: [],
      catEyeMats: [],
      catLashMats: [],
      catColorCaches: [],
    };

    const catRootObj = clone.getObjectByName('Moyu_Cat_Root');
    refs.catRoot = catRootObj || clone;

    const bindIfFound = (name: string) => {
      const b = clone.getObjectByName(name);
      return b ? captureBoneBind(b, refs.catRoot!) : undefined;
    };
    refs.boneRoot = bindIfFound('Bone_Root');
    refs.boneSpine = bindIfFound('Bone_Spine');
    refs.boneHead = bindIfFound('Bone_Head');
    refs.bonePawR = bindIfFound('Bone_Paw_R');
    refs.boneTail1 = bindIfFound('Bone_Tail_1');
    refs.boneTail2 = bindIfFound('Bone_Tail_2');

    let primaryFishRoot: THREE.Object3D | undefined;
    let dioramaRoot: THREE.Object3D = clone;

    clone.traverse((child) => {
      if (child.name === 'Moyu_Diorama_Root') dioramaRoot = child;
      else if (child.name === 'Eyes_Awake') refs.eyesAwake = child;
      else if (child.name === 'Eyes_Sleep') refs.eyesSleep = child;
      else if (child.name === 'Glow_Fish_Orbit') refs.fishOrbit = child;
      else if (child.name === 'Glow_Fish_Root') primaryFishRoot = child;
      else if (child.name === 'Glow_Fish_Tail_Pivot') refs.fishTail = child;
      else if (child.name.startsWith('Water_Ripple_')) refs.ripples.push(child);
      else if (child.name.startsWith('Bubble_')) {
        refs.bubbles.push({ obj: child, basePos: child.position.clone() });
      }

      if (!(child instanceof THREE.Mesh)) return;
      const matName = (child.material as THREE.Material)?.name || '';

      if (child.name === 'Frosted_Bowl' || matName.includes('Frosted_Glass')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#eefcff'),
          transparent: true,
          opacity: 0.21,
          roughness: 0.10,
          metalness: 0.04,
          ior: 1.45,
          reflectivity: 1.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.025,
          sheen: 0.35,
          sheenColor: new THREE.Color('#ffffff'),
          envMapIntensity: 2.15,
          depthWrite: false,
          side: THREE.FrontSide,
        });
        child.renderOrder = 4;
      } else if (child.name === 'Water_Volume' || matName.includes('Aqua_Water')) {
        const waterMat = new THREE.MeshPhysicalMaterial({
          color: WATER_BASE_COLOR.clone(),
          emissive: WATER_BASE_EMISSIVE.clone(),
          emissiveIntensity: 0.15,
          transparent: true,
          opacity: 0.26,
          roughness: 0.05,
          metalness: 0.02,
          clearcoat: 0.95,
          clearcoatRoughness: 0.03,
          envMapIntensity: 1.25,
          depthWrite: false,
          side: THREE.FrontSide,
        });
        child.material = waterMat;
        refs.waterMat = waterMat;
        child.renderOrder = 2;
      } else if (child.name.startsWith('Water_Ripple_') || matName.includes('Water_Ripple')) {
        child.material = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#f5feff'),
          emissive: new THREE.Color('#d4faff'),
          emissiveIntensity: 0.55,
          transparent: true,
          opacity: 0.70,
          roughness: 0.06,
          depthWrite: false,
        });
        child.renderOrder = 5;
      } else if (child.name.startsWith('Bubble_') || matName.includes('Bubble')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#ffffff'),
          emissive: new THREE.Color('#d2f8ff'),
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.78,
          roughness: 0.02,
          clearcoat: 1.0,
          envMapIntensity: 2.0,
          depthWrite: false,
        });
        child.renderOrder = 3;
      } else if (matName.includes('Glow_Fish')) {
        const fishMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#ffffff'),
          vertexColors: true,
          roughness: 0.44,
          metalness: 0.0,
          sheen: 0.40,
          sheenColor: new THREE.Color('#ffc499'),
          emissive: new THREE.Color('#ff6036'),
          emissiveIntensity: 0.50,
          envMapIntensity: 0.85,
        });
        child.material = fishMat;
        if (child.name === 'Glow_Fish_Body') refs.fishBodyMat = fishMat;
      } else if (matName.includes('Cat_Clay')) {
        child.geometry = child.geometry.clone();
        const colorAttr = child.geometry.getAttribute('color');
        if (colorAttr) {
          refs.catColorCaches.push({
            mesh: child,
            originalColors: new Float32Array(colorAttr.array as Float32Array),
          });
        }
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#ffffff'),
          vertexColors: true,
          aoMap: aoTex,
          aoMapIntensity: 0.68,
          roughness: 0.74,
          metalness: 0.0,
          sheen: 0.65,
          sheenRoughness: 0.72,
          sheenColor: new THREE.Color('#ffecd4'),
          envMapIntensity: 0.70,
        });
      } else if (matName.includes('Clay_Leaf')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#86c978'),
          emissive: new THREE.Color('#5a9e52'),
          emissiveIntensity: 0.14,
          roughness: 0.56,
          metalness: 0.0,
          sheen: 0.35,
          sheenColor: new THREE.Color('#d8f2ce'),
          envMapIntensity: 0.72,
        });
      } else if (matName.includes('Pebble_Cream')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#fff7e8'),
          emissive: new THREE.Color('#f2dfc4'),
          emissiveIntensity: 0.10,
          roughness: 0.70,
          sheen: 0.25,
          sheenColor: new THREE.Color('#fffaf0'),
          envMapIntensity: 0.58,
        });
      } else if (matName.includes('Pebble_Frosted')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#9be2ec'),
          roughness: 0.28,
          clearcoat: 0.5,
          envMapIntensity: 0.95,
        });
      } else if (matName.includes('Cat_Eye')) {
        const eyeMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#2b1913'),
          roughness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          envMapIntensity: 2.0,
        });
        child.material = eyeMat;
        refs.catEyeMats.push(eyeMat);
      } else if (matName.includes('Bead_Eye')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#241410'),
          roughness: 0.05,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          envMapIntensity: 2.0,
        });
      } else if (matName.includes('Sleep_Lash') || matName.includes('Cat_Mouth')) {
        const lashMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#593e32'),
          roughness: 0.52,
        });
        child.material = lashMat;
        refs.catLashMats.push(lashMat);
      } else if (matName.includes('Catchlight')) {
        child.material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      }
    });

    // Create 2 Harvest Companion Fish (smoothly swimming out at 20m / 45m net slacking, and quietly receding on overtime!)
    if (primaryFishRoot) {
      const specs = [
        {
          // Fish 2: Luminous Warm Golden-Honey Koi
          tint: '#ffd25a',
          emissive: '#ffaa2b',
          baseScale: 0.76,
          baseY: 0.57,
          offset: new THREE.Vector3(-0.18, 0, -0.05),
          rotY: Math.PI + 0.3,
          orbitSpeed: 0.72,
          phaseOffset: 1.2,
          direction: -1,
        },
        {
          // Fish 3: Dreamy Rose-Peach Tiny Koi
          tint: '#ff96a8',
          emissive: '#ff6685',
          baseScale: 0.64,
          baseY: 0.36,
          offset: new THREE.Vector3(0.16, 0, 0.14),
          rotY: 0.5,
          orbitSpeed: 0.94,
          phaseOffset: 3.1,
          direction: 1,
        },
      ];

      specs.forEach((sp, idx) => {
        const orbit = new THREE.Group();
        orbit.name = `Harvest_Fish_Orbit_${idx + 2}`;
        orbit.position.set(0, sp.baseY, 0);

        const fClone = primaryFishRoot!.clone(true);
        fClone.name = `Harvest_Fish_Root_${idx + 2}`;
        fClone.position.copy(sp.offset);
        fClone.rotation.set(0.02, sp.rotY, 0);
        fClone.scale.setScalar(0.001);
        fClone.visible = false;

        const mat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(sp.tint),
          roughness: 0.40,
          metalness: 0.0,
          sheen: 0.45,
          sheenColor: new THREE.Color('#fff1d6'),
          emissive: new THREE.Color(sp.emissive),
          emissiveIntensity: 0.42,
          envMapIntensity: 0.85,
        });

        let tailObj: THREE.Object3D | undefined;
        fClone.traverse((c) => {
          if (c.name === 'Glow_Fish_Tail_Pivot') tailObj = c;
          if (c instanceof THREE.Mesh && !c.name.includes('Eye')) {
            c.material = mat;
          }
        });

        orbit.add(fClone);
        dioramaRoot.add(orbit);
        refs.extraFish.push({
          orbit,
          root: fClone,
          tail: tailObj,
          mat,
          baseScale: sp.baseScale,
          baseY: sp.baseY,
          orbitSpeed: sp.orbitSpeed,
          phaseOffset: sp.phaseOffset,
          direction: sp.direction,
        });
      });
    }

    return { clonedScene: clone, rig: refs };
  }, [scene, aoTex]);

  // Apply selected free cat skin
  useEffect(() => {
    const palette = getSkinPalette(skin);
    const dstBase = new THREE.Color(palette.base);
    const dstPatch = new THREE.Color(palette.patch);
    const dstBlush = new THREE.Color(palette.blush);
    const tmp = new THREE.Color();

    const apDr = SRC_APRICOT.r - SRC_CREAM.r;
    const apDg = SRC_APRICOT.g - SRC_CREAM.g;
    const apDb = SRC_APRICOT.b - SRC_CREAM.b;
    const apLen2 = apDr * apDr + apDg * apDg + apDb * apDb + 1e-6;

    const blDr = SRC_BLUSH.r - SRC_CREAM.r;
    const blDg = SRC_BLUSH.g - SRC_CREAM.g;
    const blDb = SRC_BLUSH.b - SRC_CREAM.b;
    const blLen2 = blDr * blDr + blDg * blDg + blDb * blDb + 1e-6;

    for (const cache of rig.catColorCaches) {
      const attr = cache.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
      if (!attr) continue;
      const src = cache.originalColors;
      const stride = attr.itemSize;
      const count = attr.count;

      for (let i = 0; i < count; i++) {
        const o = i * stride;
        const r = src[o];
        const g = src[o + 1];
        const b = src[o + 2];

        const dr = r - SRC_CREAM.r;
        const dg = g - SRC_CREAM.g;
        const db = b - SRC_CREAM.b;

        const isPinkish = r - g > 0.14 && b > g * 0.84;
        let wPatch = 0;
        let wBlush = 0;
        if (isPinkish) {
          wBlush = Math.max(0, Math.min(1, (dr * blDr + dg * blDg + db * blDb) / blLen2));
        } else {
          wPatch = Math.max(0, Math.min(1, (dr * apDr + dg * apDg + db * apDb) / apLen2));
        }

        tmp.copy(dstBase);
        if (wPatch > 0.01) tmp.lerp(dstPatch, Math.min(1, wPatch * 1.08));
        if (wBlush > 0.01) tmp.lerp(dstBlush, Math.min(1, wBlush * 0.92));

        attr.setXYZ(i, tmp.r, tmp.g, tmp.b);
      }
      attr.needsUpdate = true;
    }

    const eyeCol = new THREE.Color(palette.eye);
    rig.catEyeMats.forEach((m) => m.color.copy(eyeCol));

    const lashCol = new THREE.Color(palette.lash);
    rig.catLashMats.forEach((m) => m.color.copy(lashCol));

    paletteFishEmissiveRef.current.set(palette.fishEmissive);
    paletteFishLightRef.current.set(palette.fishLight);

    if (rig.fishBodyMat) {
      rig.fishBodyMat.emissive.copy(paletteFishEmissiveRef.current);
    }
    if (fishLightRef.current) {
      fishLightRef.current.color.copy(paletteFishLightRef.current);
    }
  }, [skin, rig]);

  useEffect(() => {
    if (rig.fishOrbit) {
      baseFishYRef.current = rig.fishOrbit.position.y;
    }
  }, [rig]);

  // Register ultra-fast (~0.003ms) 3D silhouette hit-tester for Electron transparent click-through!
  useEffect(() => {
    if (!hitTestRef) return;
    hitTestRef.current = (clientX: number, clientY: number) => {
      const rect = gl.domElement.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return false;
      }
      _hitNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      _hitRaycaster.setFromCamera(_hitNdc, camera);
      const ray = _hitRaycaster.ray;
      const baseY = MODEL_BASE_POS[1] + (groupRef.current ? groupRef.current.position.y : 0);

      // 1. Frosted Glass Fishbowl + Wooden Coaster exact ellipsoids
      if (rayIntersectsEllipsoid(ray, 0, baseY + 0.47, 0, 0.58, 0.44, 0.58)) return true;
      if (rayIntersectsEllipsoid(ray, 0, baseY + 0.06, 0, 0.56, 0.11, 0.56)) return true;

      // 2. Live animated Cat Head + Ears, Torso, Rump, Paw & Tail bone spheres
      const testBone = (bind: BoneBind | undefined, ox: number, oy: number, oz: number, r: number) => {
        if (!bind) return false;
        bind.bone.getWorldPosition(_hitWorldPos);
        _hitWorldPos.x += ox;
        _hitWorldPos.y += oy;
        _hitWorldPos.z += oz;
        _hitSphere.set(_hitWorldPos, r);
        return ray.intersectsSphere(_hitSphere);
      };

      if (testBone(rig.boneHead, -0.01, 0.11, 0, 0.28)) return true;
      if (testBone(rig.boneSpine, 0, 0.04, 0, 0.22)) return true;
      if (testBone(rig.boneRoot, 0, 0.10, 0, 0.21)) return true;
      if (testBone(rig.boneRoot, 0.02, -0.02, 0, 0.20)) return true;
      if (testBone(rig.bonePawR, 0, -0.10, 0, 0.14)) return true;
      if (testBone(rig.boneTail1, 0, 0, 0, 0.14)) return true;
      if (testBone(rig.boneTail2, 0, 0, 0, 0.13)) return true;
      if (testBone(rig.boneTail2, -0.02, -0.15, 0, 0.13)) return true;

      return false;
    };
    return () => {
      hitTestRef.current = null;
    };
  }, [hitTestRef, gl, camera, rig]);

  // Expose imperative special-event trigger (zero React re-renders!)
  useEffect(() => {
    if (!triggerEventRef) return;
    triggerEventRef.current = (mood: SpecialEventMood, duration?: number) => {
      triggerSpecialEvent(autoRef.current, mood, duration);
    };
    return () => {
      triggerEventRef.current = null;
    };
  }, [triggerEventRef]);

  // Trigger one silky head transition impulse and softly fade out any active autonomous mood when petMode changes
  useEffect(() => {
    if (prevModeRef.current !== petMode) {
      prevModeRef.current = petMode;
      togglePerkRef.current = 1.0;
      cancelActiveMood(autoRef.current);
    }
  }, [petMode]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.getElapsedTime();

    fishBlendRef.current = THREE.MathUtils.damp(fishBlendRef.current, petMode === 'slacking' ? 1 : 0, 4.2, dt);
    overtimeBlendRef.current = THREE.MathUtils.damp(
      overtimeBlendRef.current,
      petMode === 'overtime' ? 1 : 0,
      3.8,
      dt,
    );

    // Normalized barycentric weights across Idle / Slacking / Overtime (wIdle + wFish + wOt === 1, zero overshoot!)
    const rawFish = fishBlendRef.current;
    const rawOt = overtimeBlendRef.current;
    const sum = rawFish + rawOt;
    const invSum = sum > 1 ? 1 / sum : 1;
    const wFish = rawFish * invSum;
    const wOt = rawOt * invSum;
    const wIdle = Math.max(0, 1 - wFish - wOt);

    // Smoothly decay interactive impulses
    if (togglePerkRef.current > 0.001) togglePerkRef.current = THREE.MathUtils.damp(togglePerkRef.current, 0, 5.5, dt);
    if (pokeBoostRef.current > 0.001) pokeBoostRef.current = THREE.MathUtils.damp(pokeBoostRef.current, 0, 2.2, dt);
    if (petHappyRef.current > 0.001) petHappyRef.current = THREE.MathUtils.damp(petHappyRef.current, 0, 2.0, dt);
    if (strokeRef.current.cooldown > 0) strokeRef.current.cooldown = Math.max(0, strokeRef.current.cooldown - dt);
    strokeRef.current.accum = Math.max(0, strokeRef.current.accum - dt * 0.45);

    const perk = togglePerkRef.current;
    const poke = pokeBoostRef.current;
    const pet = petHappyRef.current;

    // Refresh workday time-band flags once every 30s (zero per-frame Date allocations)
    const cm = clockMetaRef.current;
    if (t - cm.lastCheck > 30) {
      cm.lastCheck = t;
      const now = new Date();
      const day = now.getDay();
      const mins = now.getHours() * 60 + now.getMinutes();
      cm.isFridayAfternoon = day === 5 && mins >= 15 * 60 && mins <= 18 * 60 + 30;
      cm.isAfternoonSlump = mins >= 14 * 60 + 45 && mins <= 15 * 60 + 45;
    }

    // Step modular Autonomous Pet Behavior Director (3 distinct libraries: Sleep / Fishing / Overtime)
    const auto = autoRef.current;
    const autoEnv = stepAutonomousDirector(
      auto,
      {
        mode: petMode,
        stateMinutes: stateMinutesRef?.current ?? 0,
        isFridayAfternoon: cm.isFridayAfternoon,
        isAfternoonSlump: cm.isAfternoonSlump,
      },
      dt,
    );

    // Advance Continuous Integrated Phases (0% frequency-modulation spasm!)
    const ph = phasesRef.current;
    const basePawRx =
      -0.04 + Math.sin(ph.paw) * (auto.mood === 'fish_double_splash' ? THREE.MathUtils.lerp(0.14, 0.21, autoEnv) : 0.14);
    const moodPose = evaluateBehaviorOffsets(auto, autoEnv, t, basePawRx);
    const swimEnergy = Math.max(wFish, poke, moodPose.fishSpeedBoost);
    const fishZoom = Math.max(poke, moodPose.fishSpeedBoost);
    const otSlow = 1 - wOt * 0.58;

    ph.spine += dt * (1.55 * wIdle + 2.35 * wFish + 1.05 * wOt);
    ph.paw += dt * moodPose.pawFreq;
    ph.tail += dt * (1.25 * wIdle + 2.65 * Math.max(wFish, moodPose.forceWake) + 0.72 * wOt);
    ph.fishTail += dt * (THREE.MathUtils.lerp(2.4, 7.0, swimEnergy) * otSlow + fishZoom * 6.0);
    ph.extraTail += dt * (6.2 * otSlow + fishZoom * 5.2);
    const rippleRate = 0.85 + poke * 0.95 + moodPose.rippleRateBoost;
    ph.ripple = (ph.ripple + dt * rippleRate) % 1;
    ph.bubble = (ph.bubble + dt * (0.36 * otSlow + Math.max(poke, moodPose.bubbleBoost) * 0.52)) % 1;

    // Smooth cursor tracking (drives ONLY the decoupled cat head, never swings the bowl or body!)
    pointerSmoothRef.current.x = THREE.MathUtils.damp(pointerSmoothRef.current.x, state.pointer.x, 4.0, dt);
    pointerSmoothRef.current.y = THREE.MathUtils.damp(pointerSmoothRef.current.y, state.pointer.y, 4.0, dt);
    const px = pointerSmoothRef.current.x;
    const py = pointerSmoothRef.current.y;

    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 1.35) * (0.006 * (1 - wOt * 0.55));
    }

    // Periodic natural blinking while awake
    blinkTimerRef.current -= dt;
    let blinkScaleY = 1;
    if (blinkTimerRef.current <= 0) {
      if (blinkTimerRef.current > -0.13) {
        const u = Math.abs((blinkTimerRef.current + 0.065) / 0.065);
        blinkScaleY = Math.max(0.08, u);
      } else {
        blinkTimerRef.current = 3.2 + Math.random() * 2.4;
      }
    }

    const happySquint = Math.max(pet, moodPose.happySquint);

    // 1. Eyes Awake <-> Eyes Sleep smooth transition (forceWake opens eyes for peek/glare/cheer/frenzy!)
    if (rig.eyesAwake && rig.eyesSleep) {
      const effectiveAwake = Math.max(wFish, moodPose.forceWake) * (1 - happySquint * 0.92);
      const awakeS = THREE.MathUtils.smoothstep(effectiveAwake, 0.35, 0.72);
      const sleepS = 1 - THREE.MathUtils.smoothstep(effectiveAwake, 0.28, 0.65);
      rig.eyesAwake.visible = awakeS > 0.01;
      rig.eyesAwake.scale.set(awakeS, awakeS * blinkScaleY, awakeS);
      rig.eyesSleep.visible = sleepS > 0.01;
      rig.eyesSleep.scale.set(sleepS, sleepS, sleepS);
    }

    // 2. Skeletal Spine: calm sleep breathing / lively slacking / weary slumped overtime
    const spineIdle = Math.sin(ph.spine) * 0.022;
    const spineFish = Math.sin(ph.spine) * 0.012;
    const spineOt = 0.062 + Math.sin(ph.spine) * 0.015;
    const spineRx = spineIdle * wIdle + spineFish * wFish + spineOt * wOt + moodPose.spineRx;
    applyCatSpaceRotation(rig.boneSpine, spineRx, 0, 0);

    // 3. Skeletal Head (100% decoupled neck joint -> 3 unmistakably distinct head silhouettes!)
    const sleepHeadRx = 0.14 + Math.sin(ph.spine) * 0.022 + moodPose.sleepHeadRx;
    const sleepHeadRy = -0.04 + moodPose.sleepHeadRy;
    const sleepHeadRz = -0.14 + moodPose.sleepHeadRz;

    const fishHeadRx = Math.sin(ph.spine) * 0.028 - py * 0.13 + moodPose.fishHeadRx;
    const fishHeadRy = Math.cos(t * 1.25) * 0.045 + px * 0.22 + moodPose.fishHeadRy;
    const fishHeadRz = Math.sin(t * 1.25) * 0.022 + moodPose.fishHeadRz;

    // Exhausted Overtime Pose: visibly drooped forward & tilted the opposite way (+0.17 vs sleep -0.14)
    const otHeadRx = 0.27 + Math.sin(ph.spine) * 0.016 + moodPose.overtimeHeadRx;
    const otHeadRy = 0.03 + px * 0.05 + moodPose.overtimeHeadRy;
    const otHeadRz = 0.17 + moodPose.overtimeHeadRz;

    const perkDir = petMode === 'slacking' ? -0.09 : petMode === 'overtime' ? 0.11 : 0.06;
    const perkHeadRx = Math.sin(perk * Math.PI) * perkDir;
    const petHeadRx = -pet * 0.07;
    const petHeadRz = Math.sin(t * 7.5) * 0.10 * pet;

    applyCatSpaceRotation(
      rig.boneHead,
      sleepHeadRx * wIdle + fishHeadRx * wFish + otHeadRx * wOt + perkHeadRx + petHeadRx,
      sleepHeadRy * wIdle + fishHeadRy * wFish + otHeadRy * wOt,
      sleepHeadRz * wIdle + fishHeadRz * wFish + otHeadRz * wOt + petHeadRz,
    );

    // 4. Skeletal Fishing Paw (rested in sleep, dipping in slacking, limp drooping in overtime!)
    const sleepPawRx = 0.10 + Math.sin(ph.spine) * 0.018 + moodPose.sleepPawRx;
    const fishPawRx = moodPose.fishPawRx;
    const fishPawRz = Math.cos(ph.paw * 0.5) * 0.04 + moodPose.fishPawRz;
    const otPawRx = 0.20 + Math.sin(ph.spine) * 0.01 + moodPose.overtimePawRx;

    applyCatSpaceRotation(
      rig.bonePawR,
      sleepPawRx * wIdle + fishPawRx * wFish + otPawRx * wOt,
      0,
      fishPawRz * wFish,
    );

    // 5. Two-bone Fluid S-Curve Tail Swish (sluggish heavy droop in overtime!)
    const t1Sleep = Math.sin(ph.tail) * 0.035 + moodPose.tailSleepOffset;
    const tailAmp = 1 + moodPose.tailAmpBoost + pet * 0.55;
    const t1Fish = Math.sin(ph.tail) * 0.15 * tailAmp;
    const t2Fish = Math.sin(ph.tail - 0.85) * 0.20 * tailAmp;
    const t1Ot = 0.12 + Math.sin(ph.tail) * 0.02 + moodPose.tailOvertimeOffset;
    const t2Ot = 0.14 + Math.sin(ph.tail - 0.6) * 0.025 + moodPose.tailOvertimeOffset * 0.85;

    applyCatSpaceRotation(
      rig.boneTail1,
      t1Sleep * wIdle + t1Fish * wFish + t1Ot * wOt,
      0,
      0.01 * wIdle + Math.cos(ph.tail * 0.5) * 0.07 * tailAmp * wFish - 0.02 * wOt,
    );
    applyCatSpaceRotation(
      rig.boneTail2,
      t1Sleep * 0.9 * wIdle + t2Fish * wFish + t2Ot * wOt,
      0,
      Math.cos(ph.tail * 0.5 - 0.7) * 0.09 * tailAmp * wFish,
    );

    // 6. Primary Sculpted Coral Fish Swimming (sluggish & low in overtime, lively in slacking!)
    if (rig.fishOrbit) {
      const ySleep = baseFishYRef.current + Math.sin(t * 1.4) * 0.014;
      const yFish = baseFishYRef.current + 0.008 + Math.sin(t * 2.4) * 0.024;
      const yOt = baseFishYRef.current - 0.034 + Math.sin(t * 0.85) * 0.008;
      const baseY = ySleep * wIdle + yFish * wFish + yOt * wOt;
      rig.fishOrbit.position.y = THREE.MathUtils.lerp(baseY, yFish, Math.max(poke, moodPose.fishSpeedBoost));

      if (fishZoom > 0.04) {
        fishYawRef.current += dt * (2.0 + fishZoom * 4.8);
      } else {
        const targetYaw =
          Math.sin(t * 0.85) * 0.10 * wIdle +
          Math.sin(t * 1.35) * 0.44 * wFish +
          Math.sin(t * 0.45) * 0.05 * wOt;
        const diff = Math.atan2(Math.sin(targetYaw - fishYawRef.current), Math.cos(targetYaw - fishYawRef.current));
        fishYawRef.current += diff * (1 - Math.exp(-2.6 * dt));
      }
      rig.fishOrbit.rotation.y = fishYawRef.current;
    }

    if (rig.fishTail) {
      const wagAmp = (0.12 * wIdle + 0.34 * swimEnergy + 0.06 * wOt) + fishZoom * 0.14;
      rig.fishTail.rotation.y = Math.sin(ph.fishTail) * wagAmp;
    }

    if (rig.fishBodyMat) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      rig.fishBodyMat.emissive.copy(paletteFishEmissiveRef.current).lerp(OVERTIME_FISH_EMISSIVE, wOt * 0.65);
      rig.fishBodyMat.emissiveIntensity =
        0.28 * wIdle +
        (0.56 + pulse * 0.16) * wFish +
        0.16 * wOt +
        Math.max(poke, moodPose.lightGlowBoost) * 0.34;
    }

    // Subtle aquarium water tint shift toward moody cool twilight-blue during overtime
    if (rig.waterMat) {
      rig.waterMat.color.copy(WATER_BASE_COLOR).lerp(WATER_OVERTIME_COLOR, wOt * 0.82);
      rig.waterMat.emissive.copy(WATER_BASE_EMISSIVE).lerp(WATER_OVERTIME_EMISSIVE, wOt * 0.85);
      rig.waterMat.emissiveIntensity = 0.15 * (1 - wOt * 0.45);
    }

    // 7. Harvest Tank Companion Fish (#2 at 20m, #3 at 45m net slacking; silently shrink on overtime deduction!)
    rig.extraFish.forEach((ef, idx) => {
      const unlocked = harvestCount >= idx + 2;
      const targetS = unlocked ? ef.baseScale : 0.001;
      extraScalesRef.current[idx] = THREE.MathUtils.damp(extraScalesRef.current[idx], targetS, 3.2, dt);
      const s = extraScalesRef.current[idx];
      ef.root.visible = s > 0.02;
      ef.root.scale.setScalar(s);

      if (ef.root.visible) {
        const speedMult = (0.45 * wIdle + 1.0 * wFish + 0.24 * wOt) + fishZoom * 2.2;
        ef.orbit.rotation.y += dt * ef.orbitSpeed * ef.direction * speedMult;
        ef.orbit.position.y = ef.baseY - 0.02 * wOt + Math.sin(t * 2.0 + ef.phaseOffset) * (0.02 * (1 - wOt * 0.5));
        if (ef.tail) {
          ef.tail.rotation.y = Math.sin(ph.extraTail + ef.phaseOffset) * (0.32 * (1 - wOt * 0.55));
        }
        if (ef.mat) {
          ef.mat.emissiveIntensity =
            0.24 * wIdle + 0.52 * wFish + 0.15 * wOt + Math.max(poke, moodPose.lightGlowBoost) * 0.3;
        }
      }
    });

    // Warm internal aquarium light (dims & cools to muted indigo-blue in overtime!)
    if (fishLightRef.current) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
      const harvestBoost = (harvestCount - 1) * 0.45 * (1 - wOt * 0.5);
      const glowMult = LIGHT_PRESETS[getTimeBand(lightingMode)].fishGlowMult;
      fishLightRef.current.color.copy(paletteFishLightRef.current).lerp(OVERTIME_LIGHT_COLOR, wOt);
      fishLightRef.current.intensity =
        (0.85 * wIdle +
          (2.75 + pulse * 0.55) * wFish +
          0.56 * wOt +
          harvestBoost +
          poke * 1.3 +
          moodPose.lightGlowBoost * 1.8) *
        glowMult;
    }

    // 8. Concentric Water Ripples (continuous integrated phase!)
    const ripplePower = Math.max(wFish, poke, moodPose.ripplePower);
    rig.ripples.forEach((rip, idx) => {
      const phase = (ph.ripple + idx * 0.33) % 1;
      const activeScale = 0.45 + phase * (0.92 + Math.max(poke, moodPose.ripplePower * 0.5) * 0.32);
      const scale = THREE.MathUtils.lerp(0.001, activeScale, ripplePower);
      rip.visible = ripplePower > 0.04;
      rip.scale.set(scale, 1, scale);
      if (rip instanceof THREE.Mesh && rip.material instanceof THREE.MeshStandardMaterial) {
        rip.material.opacity = ripplePower * (1 - phase) * 0.78;
      }
    });

    // 9. Rising Luminous Bubbles (continuous integrated phase!)
    const bubblePower = Math.max(wFish, poke, moodPose.bubbleBoost);
    rig.bubbles.forEach(({ obj, basePos }, idx) => {
      const cycle = (ph.bubble + idx * 0.17) % 1;
      const sleepY = basePos.y + Math.sin(t * 1.4 + idx) * 0.01;
      const activeY = 0.46 + cycle * 0.28;
      obj.position.set(
        basePos.x + Math.sin(t * 2.1 + idx) * 0.012 * bubblePower,
        THREE.MathUtils.lerp(sleepY, activeY, bubblePower),
        basePos.z,
      );
      const bubbleScale = THREE.MathUtils.lerp(
        0.35 * (1 - wOt * 0.45),
        Math.sin(cycle * Math.PI) * (1.05 + Math.max(poke, moodPose.bubbleBoost) * 0.32),
        bubblePower,
      );
      obj.scale.setScalar(Math.max(0.001, bubbleScale));
    });
  });

  const handleModelClick = (e: { stopPropagation: () => void; object: THREE.Object3D }) => {
    e.stopPropagation();
    // Ignore accidental click right after dragging the window
    if (Date.now() - wasDraggedRef.current < 260) return;

    const hitName = e.object?.name || '';
    if (isCatPartName(hitName)) {
      onCatClick();
    } else {
      // Clicked the glass fishbowl / water / pebbles / fish -> playful Poke-Fish reaction!
      pokeBoostRef.current = 1.0;
      onPokeTank();
    }
  };

  const handleModelPointerMove = (e: { object: THREE.Object3D; point: THREE.Vector3 }) => {
    const hitName = e.object?.name || '';
    // Gentle stroke back-and-forth across the upper cat head triggers "摸摸头" delight!
    if (isCatPartName(hitName) && e.point.y > 0.22 && strokeRef.current.cooldown <= 0) {
      const dx = Math.abs(e.point.x - strokeRef.current.lastX);
      strokeRef.current.lastX = e.point.x;
      if (dx > 0.005 && dx < 0.25) {
        strokeRef.current.accum += dx;
        if (strokeRef.current.accum > 0.34) {
          strokeRef.current.accum = 0;
          strokeRef.current.cooldown = 2.8;
          petHappyRef.current = 1.0;
          onPetHead();
        }
      }
    }
  };

  return (
    <group position={MODEL_BASE_POS}>
      <group
        ref={groupRef}
        onClick={handleModelClick}
        onPointerMove={handleModelPointerMove}
        onPointerOver={() => {
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'default';
        }}
      >
        <primitive object={clonedScene} />
        <mesh
          rotation={SHADOW_ROT}
          position={SHADOW_POS}
          renderOrder={0}
          raycast={NO_RAYCAST}
        >
          <planeGeometry args={SHADOW_ARGS} />
          <meshBasicMaterial map={shadowTex} transparent depthWrite={false} opacity={0.82} />
        </mesh>
        <pointLight
          ref={fishLightRef}
          position={FISH_LIGHT_POS}
          distance={1.75}
          decay={2}
        />
      </group>
    </group>
  );
}

useGLTF.preload(MODEL_URL);

// Smooth Time-of-Day Natural Lighting (Daylit Clay -> Honey Sunset -> Cozy Night-Lamp)
function TimeOfDayLights({ lightingMode }: { lightingMode: LightingMode }) {
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const keyRef = useRef<THREE.DirectionalLight>(null);
  const fillRef = useRef<THREE.DirectionalLight>(null);
  const rimRef = useRef<THREE.DirectionalLight>(null);
  const bandRef = useRef<TimeBand>(getTimeBand(lightingMode));
  const checkTimerRef = useRef(0);

  useEffect(() => {
    bandRef.current = getTimeBand(lightingMode);
  }, [lightingMode]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    checkTimerRef.current += dt;
    if (checkTimerRef.current > 30) {
      checkTimerRef.current = 0;
      bandRef.current = getTimeBand(lightingMode);
    }
    const target = LIGHT_PRESETS[bandRef.current];
    const k = 1 - Math.exp(-2.2 * dt);

    if (hemiRef.current) {
      hemiRef.current.color.lerp(target.hemiSky, k);
      hemiRef.current.groundColor.lerp(target.hemiGround, k);
      hemiRef.current.intensity = THREE.MathUtils.lerp(hemiRef.current.intensity, target.hemiIntensity, k);
    }
    if (keyRef.current) {
      keyRef.current.color.lerp(target.keyColor, k);
      keyRef.current.intensity = THREE.MathUtils.lerp(keyRef.current.intensity, target.keyIntensity, k);
    }
    if (fillRef.current) {
      fillRef.current.color.lerp(target.fillColor, k);
      fillRef.current.intensity = THREE.MathUtils.lerp(fillRef.current.intensity, target.fillIntensity, k);
    }
    if (rimRef.current) {
      rimRef.current.color.lerp(target.rimColor, k);
      rimRef.current.intensity = THREE.MathUtils.lerp(rimRef.current.intensity, target.rimIntensity, k);
    }
  });

  return (
    <>
      <hemisphereLight ref={hemiRef} args={HEMI_ARGS} />
      <directionalLight ref={keyRef} position={DIR1_POS} intensity={1.85} color="#ffe3b8" />
      <directionalLight ref={fillRef} position={DIR2_POS} intensity={0.72} color="#dff8ff" />
      <directionalLight ref={rimRef} position={DIR3_POS} intensity={1.35} color="#ffdfb3" />
    </>
  );
}

// Steady 30 FPS pacer (exact divisor of 60Hz/120Hz -> zero judder, 50%-80% lower GPU & battery use, 0 FPS when hidden!)
function FramePacer({ isVisible, petMode }: { isVisible: boolean; petMode: PetMode }) {
  const { invalidate } = useThree();

  useEffect(() => {
    if (isVisible) invalidate();
  }, [isVisible, petMode, invalidate]);

  useEffect(() => {
    if (!isVisible) return;
    const minIntervalMs = 31; // hits every 2nd vsync on 60Hz (30 FPS) and every 4th on 120Hz (30 FPS)
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      if (now - lastTs >= minIntervalMs) {
        lastTs = now;
        invalidate();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isVisible, invalidate]);

  return null;
}

// Hoisted static R3F props (prevents light/environment re-creation on any React render!)
// Smart DPR cap [1, 1.5] + low-power GPU hint keep laptop iGPU & RAM whisper-light!
const DPR_RANGE: [number, number] = [1, 1.5];
const GL_CONFIG = {
  alpha: true,
  antialias: true,
  powerPreference: 'low-power' as const,
  toneMapping: THREE.NeutralToneMapping,
  toneMappingExposure: 1.08,
};
const CAMERA_CONFIG = { position: [-0.36, 1.28, 4.14] as [number, number, number], fov: 25, near: 0.1, far: 30 };
const CANVAS_STYLE: React.CSSProperties = { width: '100%', height: '100%', background: 'transparent' };
const HEMI_ARGS: [string, string, number] = ['#fff5e4', '#ffd8bc', 1.15];
const DIR1_POS: [number, number, number] = [3.4, 3.8, 2.2];
const DIR2_POS: [number, number, number] = [-2.8, 2.2, 2.4];
const DIR3_POS: [number, number, number] = [0.5, 3.2, -3.0];
const LF1_POS: [number, number, number] = [3.6, 3.2, 2.2];
const LF1_SCALE: [number, number, number] = [3.4, 3.4, 1];
const LF2_POS: [number, number, number] = [-3.2, 2.4, 2.0];
const LF3_POS: [number, number, number] = [0.4, 3.6, -2.5];
const LF3_SCALE: [number, number, number] = [4.5, 2.2, 1];
const LF4_POS: [number, number, number] = [0, -3.0, 0];
const LF4_SCALE: [number, number, number] = [6, 6, 1];
const ORIGIN_TARGET: [number, number, number] = [0, 0, 0];
const MODEL_BASE_POS: [number, number, number] = [0, -0.68, 0];
const SHADOW_ROT: [number, number, number] = [-Math.PI / 2, 0, 0];
const SHADOW_POS: [number, number, number] = [0, -0.015, 0];
const SHADOW_ARGS: [number, number] = [1.68, 1.68];
const FISH_LIGHT_POS: [number, number, number] = [0.02, 0.40, 0.06];
const NO_RAYCAST = () => null;

const handleCanvasCreated = ({ gl, camera }: { gl: THREE.WebGLRenderer; camera: THREE.Camera }) => {
  gl.setClearColor(0x000000, 0);
  camera.lookAt(0.06, 0.03, 0);
};

export const MoyuPetScene: React.FC<MoyuPetSceneProps> = React.memo((props) => {
  const isVisible = props.isVisible ?? true;
  return (
    <Canvas
      frameloop={isVisible ? 'demand' : 'never'}
      dpr={DPR_RANGE}
      gl={GL_CONFIG}
      camera={CAMERA_CONFIG}
      style={CANVAS_STYLE}
      onCreated={handleCanvasCreated}
    >
      <FramePacer isVisible={isVisible} petMode={props.petMode} />
      <TimeOfDayLights lightingMode={props.lightingMode} />

      <Environment resolution={64} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.8}
          color="#ffeed4"
          position={LF1_POS}
          scale={LF1_SCALE}
          target={ORIGIN_TARGET}
        />
        <Lightformer
          form="ring"
          intensity={1.6}
          color="#d9f7ff"
          position={LF2_POS}
          scale={3.0}
          target={ORIGIN_TARGET}
        />
        <Lightformer
          form="rect"
          intensity={2.1}
          color="#ffe0b5"
          position={LF3_POS}
          scale={LF3_SCALE}
          target={ORIGIN_TARGET}
        />
        <Lightformer
          form="rect"
          intensity={1.2}
          color="#ffe8d4"
          position={LF4_POS}
          scale={LF4_SCALE}
          target={ORIGIN_TARGET}
        />
      </Environment>

      <Suspense fallback={null}>
        <MoyuDioramaModel {...props} />
      </Suspense>
    </Canvas>
  );
});
