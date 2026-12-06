import React, { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { CatSkinId, LightingMode } from '../types';
import { getSkinPalette } from '../skins';
import { getTimeBand, LIGHT_PRESETS, type TimeBand } from '../lighting';
import {
  createFurShellMaterial,
  createFurStrandTexture,
  createJewelWaterMaterial,
  createPainterlyBrushBumpTexture,
  createPainterlyCatBaseMaterial,
  createStylizedGlassMaterial,
  type PainterlyFurSharedUniforms,
} from '../painterlyFur';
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
  boneEarL?: BoneBind;
  boneEarR?: BoneBind;
  bonePawR?: BoneBind;
  bonePawRWrist?: BoneBind;
  bonePawL?: BoneBind;
  boneTail1?: BoneBind;
  boneTail2?: BoneBind;
  boneTail3?: BoneBind;
  eyesAwake?: THREE.Object3D;
  eyesSleep?: THREE.Object3D;
  eyeSleepPivotL?: THREE.Group;
  eyeSleepPivotR?: THREE.Group;
  eyesHappy?: THREE.Group;
  sadBrowPivotL?: THREE.Group;
  sadBrowPivotR?: THREE.Group;
  mouthHappyPivot?: THREE.Group;
  mouthSadPivot?: THREE.Group;
  fishOrbit?: THREE.Object3D;
  fishTail?: THREE.Object3D;
  fishBodyMat?: THREE.MeshPhysicalMaterial;
  waterMat?: THREE.MeshPhysicalMaterial;
  extraFish: ExtraFishRig[];
  catEyeMats: THREE.MeshPhysicalMaterial[];
  catLashMats: THREE.MeshStandardMaterial[];
  catPawPadMats: THREE.MeshPhysicalMaterial[];
  catColorCaches: CatMeshColorCache[];
  ripples: THREE.Object3D[];
  bubbles: Array<{ obj: THREE.Object3D; basePos: THREE.Vector3 }>;
}

const MODEL_URL = './models/moyu_cat_bowl.glb';
const AO_TEX_URL = './models/cat_ao.png';

// Start fetching & decoding GLB + AO texture the instant PetWidget chunk loads (kills 3D mount waterfall!)
useGLTF.preload(MODEL_URL);
useTexture.preload(AO_TEX_URL);

const SRC_CREAM = new THREE.Color('#FFF5E6');
const SRC_APRICOT = new THREE.Color('#F29A4E');
const SRC_BLUSH = new THREE.Color('#F7948B');
const WATER_BASE_COLOR = new THREE.Color('#1ae6f5');
const WATER_BASE_EMISSIVE = new THREE.Color('#0ecde2');
const WATER_OVERTIME_COLOR = new THREE.Color('#5a7db6');
const WATER_OVERTIME_EMISSIVE = new THREE.Color('#3b5a96');
const OVERTIME_LIGHT_COLOR = new THREE.Color('#6f8ed8');
const OVERTIME_FISH_EMISSIVE = new THREE.Color('#6b85c6');
const FUR_SHELL_COUNT = 10;

function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.45);
  grad.addColorStop(0, 'rgba(72, 48, 32, 0.24)');
  grad.addColorStop(0.55, 'rgba(72, 48, 32, 0.08)');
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

function createRoundedStrokeGroup(
  points: Array<[number, number, number]>,
  radius: number,
  mat: THREE.Material,
  name: string,
): THREE.Group {
  const grp = new THREE.Group();
  grp.name = name;
  const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecs);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, radius, 8, false), mat);
  tube.raycast = NO_RAYCAST;
  grp.add(tube);

  const capGeo = new THREE.SphereGeometry(radius, 8, 6);
  for (const pt of [vecs[0], vecs[vecs.length - 1]]) {
    const cap = new THREE.Mesh(capGeo, mat);
    cap.position.copy(pt);
    cap.raycast = NO_RAYCAST;
    grp.add(cap);
  }
  return grp;
}

function wrapInFacePivot(obj: THREE.Object3D, pivotPos: THREE.Vector3, name: string): THREE.Group {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.position.copy(pivotPos);
  if (obj.parent) {
    obj.parent.add(pivot);
  }
  pivot.add(obj);
  obj.position.sub(pivotPos);
  return pivot;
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
  const petHappyRef = useRef(0); // 1 -> 0 happy head-pet burst
  const petTouchRef = useRef(0); // soft live touch response after 1st intentional stroke reversal
  const strokeRef = useRef({
    lastX: 0,
    lastY: 0,
    hasLast: false,
    currentLeg: 0,
    prevDirX: 0,
    prevDirY: 0,
    hasPrevDir: false,
    reversals: 0,
    accum: 0,
    idleTime: 0,
    cooldown: 0,
  });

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
  const earTwitchRef = useRef({ side: 1 as -1 | 1, timer: 2.2, elapsed: 0, active: false, duration: 0.28 });
  const pointerSmoothRef = useRef({ x: 0, y: 0 });
  const baseFishYRef = useRef(0.455);
  const fishYawRef = useRef(0);
  const extraScalesRef = useRef([0.001, 0.001]);

  const shadowTex = useMemo(() => createSoftShadowTexture(), []);
  const furTex = useMemo(() => createFurStrandTexture(), []);
  const brushBumpTex = useMemo(() => createPainterlyBrushBumpTexture(), []);
  const furUniformsRef = useRef<PainterlyFurSharedUniforms>({
    uShadowTint: { value: new THREE.Color('#E57446') },
    uRimTint: { value: new THREE.Color('#FFE8B0') },
    uFaceCenter: { value: new THREE.Vector3(-0.15, 0.18, 0.28) },
    uPawPadCenter: { value: new THREE.Vector3(-0.24, -0.19, 0.16) },
    uOvertime: { value: 0 },
  });

  useEffect(() => {
    return () => {
      shadowTex.dispose();
      furTex.dispose();
      brushBumpTex.dispose();
    };
  }, [shadowTex, furTex, brushBumpTex]);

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
      catPawPadMats: [],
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
    refs.boneEarL = bindIfFound('Bone_Ear_L');
    refs.boneEarR = bindIfFound('Bone_Ear_R');
    refs.bonePawR = bindIfFound('Bone_Paw_R');
    refs.bonePawRWrist = bindIfFound('Bone_Paw_R_Wrist');
    refs.bonePawL = bindIfFound('Bone_Paw_L');
    refs.boneTail1 = bindIfFound('Bone_Tail_1');
    refs.boneTail2 = bindIfFound('Bone_Tail_2');
    refs.boneTail3 = bindIfFound('Bone_Tail_3');

    let primaryFishRoot: THREE.Object3D | undefined;
    let dioramaRoot: THREE.Object3D = clone;
    let catSkinnedMesh: THREE.SkinnedMesh | null = null;
    const furUniforms = furUniformsRef.current;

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
        child.material = createStylizedGlassMaterial();
        child.renderOrder = 4;
      } else if (child.name === 'Oak_Coaster' || matName.includes('Oak_Coaster')) {
        const prevMap = (child.material as THREE.MeshStandardMaterial)?.map || null;
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#ffffff'),
          map: prevMap,
          bumpMap: brushBumpTex,
          bumpScale: 0.015,
          roughness: 0.56,
          metalness: 0.0,
          sheen: 0.28,
          sheenColor: new THREE.Color('#ffe0a8'),
          emissive: new THREE.Color('#b8641e'),
          emissiveIntensity: 0.09,
          envMapIntensity: 0.72,
        });
      } else if (child.name === 'Water_Volume' || matName.includes('Aqua_Water')) {
        const waterMat = createJewelWaterMaterial(WATER_BASE_COLOR, WATER_BASE_EMISSIVE);
        child.material = waterMat;
        refs.waterMat = waterMat;
        child.renderOrder = 2;
      } else if (child.name.startsWith('Water_Ripple_') || matName.includes('Water_Ripple')) {
        child.material = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#f5feff'),
          emissive: new THREE.Color('#d4faff'),
          emissiveIntensity: 0.62,
          transparent: true,
          opacity: 0.74,
          roughness: 0.06,
          depthWrite: false,
        });
        child.renderOrder = 5;
      } else if (child.name.startsWith('Bubble_') || matName.includes('Bubble')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#ffffff'),
          emissive: new THREE.Color('#d2f8ff'),
          emissiveIntensity: 0.48,
          transparent: true,
          opacity: 0.80,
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
          bumpMap: brushBumpTex,
          bumpScale: 0.008,
          roughness: 0.42,
          metalness: 0.0,
          sheen: 0.45,
          sheenColor: new THREE.Color('#ffd096'),
          emissive: new THREE.Color('#ff5930'),
          emissiveIntensity: 0.54,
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
        child.material = createPainterlyCatBaseMaterial(aoTex, brushBumpTex, furUniforms);
        if (child instanceof THREE.SkinnedMesh) {
          catSkinnedMesh = child;
        }
      } else if (matName.includes('Clay_Leaf')) {
        const hasVCol = Boolean(child.geometry.getAttribute('color'));
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(hasVCol ? '#ffffff' : '#65d162'),
          vertexColors: hasVCol,
          bumpMap: brushBumpTex,
          bumpScale: 0.014,
          emissive: new THREE.Color('#38ba58'),
          emissiveIntensity: 0.16,
          roughness: 0.50,
          metalness: 0.0,
          sheen: 0.42,
          sheenColor: new THREE.Color('#e4ffb5'),
          envMapIntensity: 0.78,
        });
      } else if (matName.includes('Pebble_Cream')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#fff2d4'),
          bumpMap: brushBumpTex,
          bumpScale: 0.013,
          emissive: new THREE.Color('#eccca0'),
          emissiveIntensity: 0.14,
          roughness: 0.66,
          sheen: 0.25,
          sheenColor: new THREE.Color('#fffaf0'),
          envMapIntensity: 0.62,
        });
      } else if (matName.includes('Pebble_Frosted')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#7ee4ee'),
          roughness: 0.25,
          clearcoat: 0.55,
          envMapIntensity: 0.98,
        });
      } else if (matName.includes('Cat_Eye')) {
        const eyeMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#2a1812'),
          roughness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          envMapIntensity: 2.1,
        });
        child.material = eyeMat;
        refs.catEyeMats.push(eyeMat);
      } else if (matName.includes('Bead_Eye')) {
        child.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#201310'),
          roughness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          envMapIntensity: 2.1,
        });
      } else if (matName.includes('Sleep_Lash') || matName.includes('Cat_Mouth')) {
        const lashMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#5c3b2d'),
          roughness: 0.50,
        });
        child.material = lashMat;
        refs.catLashMats.push(lashMat);
      } else if (matName.includes('Cat_PawPad')) {
        const padMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#ff92a2'),
          emissive: new THREE.Color('#ff7c94'),
          emissiveIntensity: 0.12,
          roughness: 0.24,
          metalness: 0.0,
          clearcoat: 0.68,
          clearcoatRoughness: 0.16,
          sheen: 0.28,
          sheenColor: new THREE.Color('#ffdbe2'),
          envMapIntensity: 0.95,
        });
        child.material = padMat;
        refs.catPawPadMats.push(padMat);
      } else if (matName.includes('Catchlight')) {
        child.material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      }
    });

    // Build smooth 3D facial expression controls under Cat_Face_Anchor (overtime downdown & blissful petting ^ ^!)
    const faceAnchor = clone.getObjectByName('Cat_Face_Anchor');
    if (faceAnchor) {
      const exprMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color('#5c3b2d'),
        roughness: 0.48,
      });
      refs.catLashMats.push(exprMat);

      // Pivot each sleep eye around its own center so overtime can droop them smoothly outward-down!
      const sleepEyeL = clone.getObjectByName('Cat_Eye_Sleep_L');
      const sleepEyeR = clone.getObjectByName('Cat_Eye_Sleep_R');
      if (sleepEyeL) {
        refs.eyeSleepPivotL = wrapInFacePivot(sleepEyeL, new THREE.Vector3(-0.090, -0.028, 0.207), 'Eye_Sleep_Pivot_L');
      }
      if (sleepEyeR) {
        refs.eyeSleepPivotR = wrapInFacePivot(sleepEyeR, new THREE.Vector3(0.090, -0.028, 0.207), 'Eye_Sleep_Pivot_R');
      }

      // Sculpted blissful ^ ^ curved eyes for petting / paw-licking / happy groove
      const eyesHappy = new THREE.Group();
      eyesHappy.name = 'Eyes_Happy';
      eyesHappy.visible = false;
      for (const sgn of [-1, 1] as const) {
        const cx = sgn * 0.090;
        const arc = createRoundedStrokeGroup(
          [
            [cx - 0.032, -0.035, 0.202],
            [cx - 0.015, -0.019, 0.214],
            [cx, -0.014, 0.217],
            [cx + 0.015, -0.019, 0.214],
            [cx + 0.032, -0.035, 0.202],
          ],
          0.0072,
          exprMat,
          sgn < 0 ? 'Cat_Eye_Happy_L' : 'Cat_Eye_Happy_R',
        );
        eyesHappy.add(arc);
      }
      faceAnchor.add(eyesHappy);
      refs.eyesHappy = eyesHappy;

      // Sculpted worried/sad chibi eyebrows (╱  ╲) that smoothly scale in when slumping into overtime!
      for (const sgn of [-1, 1] as const) {
        const browPivotPos = new THREE.Vector3(sgn * 0.086, 0.021, 0.219);
        const browPivot = new THREE.Group();
        browPivot.name = sgn < 0 ? 'Cat_Sad_Brow_Pivot_L' : 'Cat_Sad_Brow_Pivot_R';
        browPivot.position.copy(browPivotPos);
        browPivot.visible = false;
        const pts: Array<[number, number, number]> = [
          [sgn * 0.055 - browPivotPos.x, 0.032 - browPivotPos.y, 0.225 - browPivotPos.z],
          [sgn * 0.087 - browPivotPos.x, 0.023 - browPivotPos.y, 0.221 - browPivotPos.z],
          [sgn * 0.119 - browPivotPos.x, 0.005 - browPivotPos.y, 0.208 - browPivotPos.z],
        ];
        browPivot.add(createRoundedStrokeGroup(pts, 0.0074, exprMat, sgn < 0 ? 'Cat_Sad_Brow_L' : 'Cat_Sad_Brow_R'));
        faceAnchor.add(browPivot);
        if (sgn < 0) refs.sadBrowPivotL = browPivot;
        else refs.sadBrowPivotR = browPivot;
      }

      // Wrap original proud ":3" mouth in a muzzle pivot & add matching sad "︵" pout mouth for smooth cross-morph!
      const mouthPivotPos = new THREE.Vector3(0, -0.064, 0.229);
      const mouthL = clone.getObjectByName('Cat_Mouth_L');
      const mouthR = clone.getObjectByName('Cat_Mouth_R');
      if (mouthL || mouthR) {
        const happyMouthPivot = new THREE.Group();
        happyMouthPivot.name = 'Cat_Mouth_Happy_Pivot';
        happyMouthPivot.position.copy(mouthPivotPos);
        faceAnchor.add(happyMouthPivot);
        for (const m of [mouthL, mouthR]) {
          if (m) {
            happyMouthPivot.add(m);
            m.position.sub(mouthPivotPos);
          }
        }
        refs.mouthHappyPivot = happyMouthPivot;
      }

      const sadMouthPivot = new THREE.Group();
      sadMouthPivot.name = 'Cat_Mouth_Sad_Pivot';
      sadMouthPivot.position.copy(mouthPivotPos);
      sadMouthPivot.visible = false;
      const sadMouthArc = createRoundedStrokeGroup(
        [
          [-0.032 - mouthPivotPos.x, -0.080 - mouthPivotPos.y, 0.227 - mouthPivotPos.z],
          [-0.016 - mouthPivotPos.x, -0.067 - mouthPivotPos.y, 0.236 - mouthPivotPos.z],
          [0.0 - mouthPivotPos.x, -0.060 - mouthPivotPos.y, 0.239 - mouthPivotPos.z],
          [0.016 - mouthPivotPos.x, -0.067 - mouthPivotPos.y, 0.236 - mouthPivotPos.z],
          [0.032 - mouthPivotPos.x, -0.080 - mouthPivotPos.y, 0.227 - mouthPivotPos.z],
        ],
        0.0060,
        exprMat,
        'Cat_Mouth_Sad',
      );
      sadMouthPivot.add(sadMouthArc);
      faceAnchor.add(sadMouthPivot);
      refs.mouthSadPivot = sadMouthPivot;
    }

    // Attach 10 Concentric Skinned Shell Fur Layers (Party Animals fluffy silhouette, zero geometry duplication!)
    if (catSkinnedMesh && (catSkinnedMesh as THREE.SkinnedMesh).parent) {
      const baseCat = catSkinnedMesh as THREE.SkinnedMesh;
      const noseObj = clone.getObjectByName('Cat_Nose');
      if (noseObj) {
        const nosePos = noseObj.getWorldPosition(new THREE.Vector3());
        baseCat.worldToLocal(nosePos);
        furUniforms.uFaceCenter.value.copy(nosePos);
      }
      const pawPadsObj = clone.getObjectByName('Cat_PawPads_R_Anchor');
      if (pawPadsObj) {
        const padPos = pawPadsObj.getWorldPosition(new THREE.Vector3());
        baseCat.worldToLocal(padPos);
        // Nudge slightly toward the front-bottom palm pad surface so outer paw sides stay fluffy!
        padPos.y -= 0.015;
        padPos.z += 0.048;
        furUniforms.uPawPadCenter.value.copy(padPos);
      }
      for (let i = 0; i < FUR_SHELL_COUNT; i++) {
        const shellMat = createFurShellMaterial(furTex, i, FUR_SHELL_COUNT, furUniforms);
        const shellMesh = new THREE.SkinnedMesh(baseCat.geometry, shellMat);
        shellMesh.name = `Cat_Fur_Shell_${i}`;
        shellMesh.position.copy(baseCat.position);
        shellMesh.quaternion.copy(baseCat.quaternion);
        shellMesh.scale.copy(baseCat.scale);
        shellMesh.bind(baseCat.skeleton, baseCat.bindMatrix);
        shellMesh.frustumCulled = false;
        shellMesh.raycast = NO_RAYCAST;
        baseCat.parent!.add(shellMesh);
      }
    }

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
  }, [scene, aoTex, furTex, brushBumpTex]);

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

    const padCol = new THREE.Color(palette.pawPad);
    rig.catPawPadMats.forEach((m) => {
      m.color.copy(padCol);
      m.emissive.copy(padCol);
    });

    paletteFishEmissiveRef.current.set(palette.fishEmissive);
    paletteFishLightRef.current.set(palette.fishLight);
    furUniformsRef.current.uShadowTint.value.set(palette.shadowTint);
    furUniformsRef.current.uRimTint.value.set(palette.rimTint);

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
      if (testBone(rig.boneEarL, 0, 0.06, 0, 0.12)) return true;
      if (testBone(rig.boneEarR, 0, 0.06, 0, 0.12)) return true;
      if (testBone(rig.boneSpine, 0, 0.04, 0, 0.22)) return true;
      if (testBone(rig.boneRoot, 0, 0.10, 0, 0.21)) return true;
      if (testBone(rig.boneRoot, 0.02, -0.02, 0, 0.20)) return true;
      if (testBone(rig.bonePawR, 0, -0.08, 0, 0.13)) return true;
      if (testBone(rig.bonePawRWrist, 0, -0.04, 0, 0.11)) return true;
      if (testBone(rig.boneTail1, 0, -0.04, 0, 0.14)) return true;
      if (testBone(rig.boneTail2, 0, -0.06, 0, 0.15)) return true;
      if (testBone(rig.boneTail3, 0, -0.05, 0, 0.16)) return true;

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
    furUniformsRef.current.uOvertime.value = wOt;

    // Smoothly decay interactive impulses
    if (togglePerkRef.current > 0.001) togglePerkRef.current = THREE.MathUtils.damp(togglePerkRef.current, 0, 5.5, dt);
    if (pokeBoostRef.current > 0.001) pokeBoostRef.current = THREE.MathUtils.damp(pokeBoostRef.current, 0, 2.2, dt);
    if (petHappyRef.current > 0.001) petHappyRef.current = THREE.MathUtils.damp(petHappyRef.current, 0, 1.6, dt);
    if (petTouchRef.current > 0.001) petTouchRef.current = THREE.MathUtils.damp(petTouchRef.current, 0, 4.5, dt);
    if (strokeRef.current.cooldown > 0) strokeRef.current.cooldown = Math.max(0, strokeRef.current.cooldown - dt);
    strokeRef.current.idleTime += dt;
    if (strokeRef.current.idleTime > 0.75) {
      strokeRef.current.reversals = 0;
      strokeRef.current.accum = 0;
      strokeRef.current.currentLeg = 0;
      strokeRef.current.hasPrevDir = false;
    }

    const perk = togglePerkRef.current;
    const poke = pokeBoostRef.current;
    const pet = petHappyRef.current;
    const touch = petTouchRef.current;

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
    // Calm, soothing baseline water-stirring (gentle circular dabbing; big hook-scoop & paw-lick happen via autonomous library!)
    const stirWave = Math.sin(ph.paw);
    const basePawRx = 0.02 + stirWave * 0.065;
    const moodPose = evaluateBehaviorOffsets(auto, autoEnv, t, basePawRx);
    const swimEnergy = Math.max(wFish, poke, moodPose.fishSpeedBoost);
    const fishZoom = Math.max(poke, moodPose.fishSpeedBoost);
    const otSlow = 1 - wOt * 0.58;

    ph.spine += dt * (1.55 * wIdle + 2.35 * wFish + 1.05 * wOt);
    ph.paw += dt * moodPose.pawFreq;
    ph.tail += dt * (1.35 * wIdle + 2.95 * Math.max(wFish, moodPose.forceWake) + 0.85 * wOt);
    ph.fishTail += dt * (THREE.MathUtils.lerp(2.4, 7.0, swimEnergy) * otSlow + fishZoom * 6.0);
    ph.extraTail += dt * (6.2 * otSlow + fishZoom * 5.2);
    const rippleRate = 0.85 + poke * 0.95 + moodPose.rippleRateBoost;
    ph.ripple = (ph.ripple + dt * rippleRate) % 1;
    ph.bubble = (ph.bubble + dt * (0.36 * otSlow + Math.max(poke, moodPose.bubbleBoost) * 0.52)) % 1;

    // Smooth cursor tracking (drives ONLY the decoupled cat head + radar ears!)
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

    // Real-cat periodic autonomous single-ear flick (every ~2.4..6.0s!)
    const et = earTwitchRef.current;
    let flickL = 0;
    let flickR = 0;
    if (et.active) {
      et.elapsed += dt;
      const uFlick = et.elapsed / et.duration;
      if (uFlick >= 1) {
        et.active = false;
        et.timer = 2.4 + Math.random() * 3.8;
      } else {
        // Snappy real-cat double micro-flick pulse!
        const pulse = Math.sin(uFlick * Math.PI) * (0.65 + 0.35 * Math.sin(uFlick * Math.PI * 3));
        if (et.side < 0) flickL = pulse;
        else flickR = pulse;
      }
    } else {
      et.timer -= dt;
      if (et.timer <= 0) {
        et.active = true;
        et.elapsed = 0;
        et.duration = 0.22 + Math.random() * 0.10;
        et.side = Math.random() < 0.5 ? -1 : 1;
      }
    }

    const happySquint = Math.max(pet, moodPose.happySquint);
    // Smooth facial sadness intensity for overtime (briefly softens into happy smile if user pets the tired cat!)
    const sadFace = THREE.MathUtils.clamp(wOt * (1 - happySquint * 0.88), 0, 1);

    // 1. Smooth 3-Way Facial Expression Morphs: Awake <-> Sleep/Droopy-Overtime <-> Happy ^ ^ Petting!
    const happyEyeS = THREE.MathUtils.smoothstep(happySquint, 0.22, 0.68);
    if (rig.eyesAwake && rig.eyesSleep) {
      const effectiveAwake = Math.max(wFish, moodPose.forceWake) * (1 - happyEyeS * 0.98);
      const awakeS = THREE.MathUtils.smoothstep(effectiveAwake, 0.32, 0.70);
      const sleepS = (1 - THREE.MathUtils.smoothstep(effectiveAwake, 0.26, 0.64)) * (1 - happyEyeS);

      // In overtime glare-up, open eyes look half-lidded weary under the worried brows!
      const wearyLidScale = 1 - sadFace * 0.34;
      rig.eyesAwake.visible = awakeS > 0.01;
      rig.eyesAwake.scale.set(awakeS, awakeS * blinkScaleY * wearyLidScale, awakeS);

      rig.eyesSleep.visible = sleepS > 0.01;
      rig.eyesSleep.scale.set(sleepS, sleepS, sleepS);
    }

    // Droop left/right closed eye lashes outward-down smoothly as overtime sets in!
    if (rig.eyeSleepPivotL) {
      rig.eyeSleepPivotL.rotation.z = 0.44 * sadFace;
      rig.eyeSleepPivotL.position.y = -0.028 - 0.008 * sadFace;
      rig.eyeSleepPivotL.scale.set(1, 1 - 0.24 * sadFace, 1);
    }
    if (rig.eyeSleepPivotR) {
      rig.eyeSleepPivotR.rotation.z = -0.44 * sadFace;
      rig.eyeSleepPivotR.position.y = -0.028 - 0.008 * sadFace;
      rig.eyeSleepPivotR.scale.set(1, 1 - 0.24 * sadFace, 1);
    }

    // Blissful upturned ^ ^ smiling eyes during petting / paw-licking / happy groove
    if (rig.eyesHappy) {
      rig.eyesHappy.visible = happyEyeS > 0.01;
      rig.eyesHappy.scale.set(happyEyeS, happyEyeS, happyEyeS);
    }

    // Worried chibi eyebrows (╱  ╲) smoothly appear in overtime
    const browS = THREE.MathUtils.smoothstep(sadFace, 0.14, 0.80);
    if (rig.sadBrowPivotL) {
      rig.sadBrowPivotL.visible = browS > 0.01;
      rig.sadBrowPivotL.scale.setScalar(Math.max(0.001, browS));
    }
    if (rig.sadBrowPivotR) {
      rig.sadBrowPivotR.visible = browS > 0.01;
      rig.sadBrowPivotR.scale.setScalar(Math.max(0.001, browS));
    }

    // Smooth ":3" smile <-> "︵" down-down pout mouth transition
    if (rig.mouthHappyPivot && rig.mouthSadPivot) {
      const happyMouthY = (1 - THREE.MathUtils.smoothstep(sadFace, 0.08, 0.50)) * (1 + happyEyeS * 0.14);
      const sadMouthY = THREE.MathUtils.smoothstep(sadFace, 0.42, 0.86);
      rig.mouthHappyPivot.visible = happyMouthY > 0.015;
      rig.mouthHappyPivot.scale.set(1 + happyEyeS * 0.08, Math.max(0.001, happyMouthY), 1);
      rig.mouthSadPivot.visible = sadMouthY > 0.015;
      rig.mouthSadPivot.scale.set(1, Math.max(0.001, sadMouthY), 1);
    }

    // 2. Skeletal Spine: calm sleep breathing / lively slacking / weary slumped overtime
    const spineIdle = Math.sin(ph.spine) * 0.022;
    const spineFish = Math.sin(ph.spine) * 0.012;
    const spineOt = 0.062 + Math.sin(ph.spine) * 0.015;
    const spineRx = spineIdle * wIdle + spineFish * wFish + spineOt * wOt + moodPose.spineRx;
    applyCatSpaceRotation(rig.boneSpine, spineRx, 0, 0);

    // 3. Skeletal Head (100% decoupled neck joint + anti-clipping safety envelope & chin clearance!)
    const sleepHeadRx = 0.12 + Math.sin(ph.spine) * 0.020 + moodPose.sleepHeadRx;
    const sleepHeadRy = -0.04 + moodPose.sleepHeadRy;
    const sleepHeadRz = -0.13 + moodPose.sleepHeadRz;

    const fishHeadRx = Math.sin(ph.spine) * 0.026 - py * 0.10 + moodPose.fishHeadRx;
    const fishHeadRy = Math.cos(t * 1.25) * 0.035 + px * 0.16 + moodPose.fishHeadRy;
    const fishHeadRz = Math.sin(t * 1.25) * 0.020 + moodPose.fishHeadRz;

    const otHeadRx = 0.25 + Math.sin(ph.spine) * 0.015 + moodPose.overtimeHeadRx;
    const otHeadRy = 0.02 + px * 0.04 + moodPose.overtimeHeadRy;
    const otHeadRz = 0.15 + moodPose.overtimeHeadRz;

    const perkDir = petMode === 'slacking' ? -0.09 : petMode === 'overtime' ? 0.10 : 0.06;
    const perkHeadRx = Math.sin(perk * Math.PI) * perkDir;
    // Let event_pet_bliss own the full petting head pose (no double-stacking with pet!)
    const petHeadRx = -touch * 0.035;
    const petHeadRz = 0;

    const finalHeadRy = THREE.MathUtils.clamp(
      sleepHeadRy * wIdle + fishHeadRy * wFish + otHeadRy * wOt,
      -0.24,
      0.20,
    );
    const finalHeadRz = THREE.MathUtils.clamp(
      sleepHeadRz * wIdle + fishHeadRz * wFish + otHeadRz * wOt + petHeadRz,
      -0.20,
      0.20,
    );
    // Automatic subtle chin lift when turning right or rolling deeply -> 0% cheek-into-shoulder clipping!
    const neckClearLift = Math.max(0, finalHeadRy) * 0.18 + Math.max(0, finalHeadRz - 0.08) * 0.12;
    const finalHeadRx = THREE.MathUtils.clamp(
      sleepHeadRx * wIdle + fishHeadRx * wFish + otHeadRx * wOt + perkHeadRx + petHeadRx - neckClearLift,
      -0.16,
      0.42,
    );

    applyCatSpaceRotation(rig.boneHead, finalHeadRx, finalHeadRy, finalHeadRz);

    // 3B. Independent Real-Cat Ears (radar perk in slacking, gentle airplane ears on pet, forward-down wilted fold in overtime, snappy flicks!)
    const baseEarIdleRx = 0.08;
    const baseEarIdleRz = 0.14; // soft cozy relaxed ear angle
    const baseEarFishRx = 0.10 + Math.sin(t * 1.9) * 0.04;
    const baseEarFishRz = -0.06; // alert perky kitten ears!
    // Overtime wilted droop: fold genuinely FORWARD (+Rx) & DOWNWARD over both temples (like real sad/folded kitten ears!)
    const baseEarOtRx = 1.42;
    const baseEarOtRzL = 0.58;
    const baseEarOtRzR = 0.66; // subtle compensation for tilted overtime head so BOTH ears droop symmetrically forward-down
    const baseEarOtRyInward = 0.14; // turns folded tips gently forward-inward over temples instead of flaring open sideways

    const petAirplane = touch * 0.16;
    const pokeAlert = poke * 0.16;
    const earBreath = Math.sin(ph.spine - 0.4) * 0.025;

    const earLRx =
      baseEarIdleRx * wIdle +
      baseEarFishRx * wFish +
      baseEarOtRx * wOt +
      moodPose.earLRx +
      pokeAlert -
      touch * 0.06 -
      flickL * 0.28 +
      earBreath;
    const earRRx =
      baseEarIdleRx * wIdle +
      baseEarFishRx * wFish +
      baseEarOtRx * wOt +
      moodPose.earRRx +
      pokeAlert -
      touch * 0.06 -
      flickR * 0.28 +
      earBreath;

    const earLRz =
      baseEarIdleRz * wIdle +
      baseEarFishRz * wFish +
      baseEarOtRzL * wOt +
      moodPose.earLRz +
      petAirplane +
      flickL * 0.38 -
      pokeAlert * 0.5;
    const earRRz =
      -baseEarIdleRz * wIdle -
      baseEarFishRz * wFish -
      baseEarOtRzR * wOt +
      moodPose.earRRz -
      petAirplane -
      flickR * 0.38 +
      pokeAlert * 0.5;

    const radarYaw = px * 0.26 * wFish;
    applyCatSpaceRotation(
      rig.boneEarL,
      earLRx,
      radarYaw + baseEarOtRyInward * wOt + moodPose.earLRy - flickL * 0.20,
      earLRz,
    );
    applyCatSpaceRotation(
      rig.boneEarR,
      earRRx,
      radarYaw - baseEarOtRyInward * wOt + moodPose.earRRy + flickR * 0.20,
      earRRz,
    );

    // 4. Articulated Right Fishing Paw (calm circular water-stirring by default; occasional hook-scoop & paw-lick via library!)
    const sleepPawRx = 0.08 + Math.sin(ph.spine) * 0.018 + moodPose.sleepPawRx;
    const fishPawRx = moodPose.fishPawRx;
    const fishPawRy = moodPose.fishPawRy;
    const fishPawRz = Math.cos(ph.paw) * 0.075 + moodPose.fishPawRz;
    const otPawRx = 0.18 + Math.sin(ph.spine) * 0.01 + moodPose.overtimePawRx;

    const pawRyWeight = auto.mood === 'event_pet_bliss' ? Math.max(wFish, autoEnv) : wFish;
    applyCatSpaceRotation(
      rig.bonePawR,
      sleepPawRx * wIdle + fishPawRx * wFish + otPawRx * wOt,
      fishPawRy * pawRyWeight,
      fishPawRz * wFish,
    );

    // Wrist Curl: gently relaxed while stirring water; curls into crisp pink-pad hook during hook_scoop / lick_paw / shake / pet!
    const wristIdleRx = -0.10 + Math.sin(ph.spine) * 0.02;
    const wristFishRx = -0.16 + stirWave * 0.06;
    const wristOtRx = 0.08 + Math.sin(ph.spine) * 0.015;
    const wristRx =
      wristIdleRx * wIdle +
      wristFishRx * wFish +
      wristOtRx * wOt +
      moodPose.wristHookOffset;
    const wristRz =
      Math.cos(ph.paw) * 0.06 * wFish +
      Math.max(0, -moodPose.wristHookOffset) * 0.20 +
      moodPose.wristShakeRz;
    applyCatSpaceRotation(rig.bonePawRWrist, wristRx, 0, wristRz);

    // 4B. Subtle Articulated Left Resting Paw on Bowl Rim (breathing press & happy kneading!)
    const pawLRx =
      Math.sin(ph.spine) * 0.03 +
      moodPose.pawLRx +
      0.05 * wOt;
    applyCatSpaceRotation(rig.bonePawL, pawLRx, 0, Math.sin(ph.spine * 0.5) * 0.025 * wFish);

    // 5. Three-Segment Draped Hanging Fluffy Tail (0% body sticking, graceful front-visible pendulum S-wave!)
    // Positive rz lifts/swings the hanging tail outward-right (+X) clear of the glass bowl!
    const tailAmp = 1 + moodPose.tailAmpBoost + pet * 0.65 + poke * 0.35;

    // Sleep: hanging cozy and soft with lazy creamy tip curl
    const t1SleepRz = 0.02 + Math.sin(ph.tail) * 0.05 + moodPose.tailSleepOffset * 0.25;
    const t2SleepRz = 0.04 + Math.sin(ph.tail - 0.65) * 0.09 + moodPose.tailSleepOffset * 0.45;
    const t3SleepRz = 0.10 + Math.sin(ph.tail - 1.30) * 0.16 + moodPose.tailSleepOffset * 0.70;

    // Slacking: lively playful 3-joint S-curve sway swinging gracefully outward & up beside the bowl!
    const t1FishRz = 0.13 + Math.sin(ph.tail) * 0.15 * tailAmp;
    const t2FishRz = 0.14 + Math.sin(ph.tail - 0.65) * 0.22 * tailAmp;
    const t3FishRz = 0.18 + Math.sin(ph.tail - 1.30) * 0.30 * tailAmp;
    const t1FishRx = Math.cos(ph.tail * 0.5) * 0.11 * tailAmp;
    const t2FishRx = Math.cos(ph.tail * 0.5 - 0.55) * 0.15 * tailAmp;
    const t3FishRx = Math.sin(ph.tail - 1.0) * 0.18 * tailAmp;

    // Overtime: hangs heavy, limp & low beside the bowl with tiny weary sway
    const t1OtRz = -0.02 + Math.sin(ph.tail) * 0.02 + moodPose.tailOvertimeOffset * 0.18;
    const t2OtRz = -0.03 + Math.sin(ph.tail - 0.5) * 0.03 + moodPose.tailOvertimeOffset * 0.28;
    const t3OtRz = -0.04 + Math.sin(ph.tail - 1.0) * 0.05 + moodPose.tailOvertimeOffset * 0.40;

    applyCatSpaceRotation(
      rig.boneTail1,
      t1FishRx * wFish + Math.sin(ph.tail) * 0.03 * wIdle,
      Math.cos(ph.tail * 0.5) * 0.10 * tailAmp * wFish,
      t1SleepRz * wIdle + t1FishRz * wFish + t1OtRz * wOt,
    );
    applyCatSpaceRotation(
      rig.boneTail2,
      t2FishRx * wFish + Math.sin(ph.tail - 0.6) * 0.05 * wIdle,
      Math.cos(ph.tail * 0.5 - 0.5) * 0.14 * tailAmp * wFish,
      t2SleepRz * wIdle + t2FishRz * wFish + t2OtRz * wOt,
    );
    applyCatSpaceRotation(
      rig.boneTail3,
      t3FishRx * wFish + Math.sin(ph.tail - 1.1) * 0.08 * wIdle,
      Math.cos(ph.tail * 0.5 - 1.0) * 0.16 * tailAmp * wFish,
      t3SleepRz * wIdle + t3FishRz * wFish + t3OtRz * wOt,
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
        0.50 * wIdle +
        (0.82 + pulse * 0.16) * wFish +
        0.26 * wOt +
        Math.max(poke, moodPose.lightGlowBoost) * 0.34;
    }

    // Subtle aquarium water tint shift toward moody cool twilight-blue during overtime
    if (rig.waterMat) {
      rig.waterMat.color.copy(WATER_BASE_COLOR).lerp(WATER_OVERTIME_COLOR, wOt * 0.85);
      rig.waterMat.emissive.copy(WATER_BASE_EMISSIVE).lerp(WATER_OVERTIME_EMISSIVE, wOt * 0.88);
      rig.waterMat.emissiveIntensity = 0.28 * (1 - wOt * 0.58);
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
    // Requires genuine deliberate back-and-forth petting (>= 3 reversals, wide strokes >= 0.085 each, total >= 0.40);
    // one-way mouse passes AND short micro left-right jiggles will NEVER accidentally trigger petting!
    if (isCatPartName(hitName) && e.point.y > 0.18) {
      const sr = strokeRef.current;
      if (!sr.hasLast) {
        sr.lastX = e.point.x;
        sr.lastY = e.point.y;
        sr.hasLast = true;
        sr.idleTime = 0;
        return;
      }
      const dx = e.point.x - sr.lastX;
      const dy = e.point.y - sr.lastY;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.008) return;
      sr.lastX = e.point.x;
      sr.lastY = e.point.y;
      if (dist >= 0.28) return;

      sr.idleTime = 0;
      const sx = dx / dist;
      const sy = dy / dist;

      if (!sr.hasPrevDir) {
        sr.prevDirX = sx;
        sr.prevDirY = sy;
        sr.hasPrevDir = true;
        sr.currentLeg = dist;
        return;
      }

      const dot = sx * sr.prevDirX + sy * sr.prevDirY;
      if (dot < -0.30) {
        if (sr.currentLeg >= 0.085) {
          // Genuine wide direction reversal (deliberate back-and-forth pet!)
          sr.reversals += 1;
          sr.accum += sr.currentLeg;
          sr.currentLeg = dist;
          sr.prevDirX = sx;
          sr.prevDirY = sy;

          if (sr.reversals === 2 && sr.cooldown <= 0) {
            // Soft subtle ear-lean only after 2 full wide strokes confirm real petting
            petTouchRef.current = Math.min(0.55, petTouchRef.current + 0.38);
          }
        } else {
          // Short nervous micro-jiggle: reset current leg without counting as a pet stroke!
          sr.currentLeg = dist;
          sr.prevDirX = sx;
          sr.prevDirY = sy;
        }
      } else if (dot > 0.15) {
        // Continuing current stroke direction (one-way hover keeps reversals === 0!)
        sr.currentLeg += dist;
        const bx = sr.prevDirX * 0.65 + sx * 0.35;
        const by = sr.prevDirY * 0.65 + sy * 0.35;
        const bl = Math.hypot(bx, by) || 1;
        sr.prevDirX = bx / bl;
        sr.prevDirY = by / bl;
      }

      if (sr.reversals >= 3 && sr.accum + sr.currentLeg >= 0.40 && sr.cooldown <= 0) {
        sr.reversals = 0;
        sr.accum = 0;
        sr.currentLeg = 0;
        sr.hasPrevDir = false;
        sr.cooldown = 3.0;
        petHappyRef.current = 1.0;
        triggerSpecialEvent(autoRef.current, 'event_pet_bliss', 2.9);
        onPetHead();
      }
    } else {
      strokeRef.current.hasLast = false;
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
          strokeRef.current.hasLast = false;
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
  toneMappingExposure: 1.12,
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
const SHADOW_ARGS: [number, number] = [1.44, 1.44];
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
