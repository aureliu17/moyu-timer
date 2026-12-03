import * as THREE from 'three';

/**
 * V3 Procedural Fluffy Fur (Party Animals Shell Texturing) +
 * Vibrant 3D Impasto Painterly Shaders (Tiny Glade colored shadows & brushstroke relief).
 * Zero external image assets required — generated deterministically on offscreen Canvas in < 5ms.
 */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a tileable 512x512 lush plush fur strand height + subtle painterly tint map.
 * IMPORTANT: generateMipmaps MUST remain false so small widget windows never average away
 * outer fur strand peaks (which would collapse outer fluffy shells!).
 */
export function createFurStrandTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(20261203);

  // Plush undercoat base
  ctx.fillStyle = 'rgb(72, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  // 6,200 lush velvety Party Animals fur tufts with tall bright peaks (keeps all 10 shells rich & fuzzy!)
  const count = 6200;
  for (let i = 0; i < count; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const h = Math.floor((0.48 + Math.pow(rand(), 0.62) * 0.52) * 255);
    const tone = Math.floor((0.43 + rand() * 0.14) * 255);
    const rx = 3.2 + rand() * 3.4;
    const ry = rx * (1.18 + rand() * 0.34);
    const tilt = (rand() - 0.5) * 0.42;

    const drawTuft = (dx: number, dy: number) => {
      ctx.save();
      ctx.translate(x + dx, y + dy);
      ctx.rotate(tilt);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, rx * 0.22, 0, 0, rx);
      grad.addColorStop(0, `rgba(${h}, ${tone}, 220, 0.98)`);
      grad.addColorStop(0.64, `rgba(${Math.floor(h * 0.80)}, ${tone}, 170, 0.86)`);
      grad.addColorStop(1, `rgba(38, ${tone}, 128, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const margin = ry + 2;
    drawTuft(0, 0);
    if (x < margin) drawTuft(size, 0);
    if (x > size - margin) drawTuft(-size, 0);
    if (y < margin) drawTuft(0, size);
    if (y > size - margin) drawTuft(0, -size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a tileable 256x256 directional impasto oil-painting brushstroke relief bump map.
 */
export function createPainterlyBrushBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = mulberry32(991731);

  ctx.fillStyle = 'rgb(128, 128, 128)';
  ctx.fillRect(0, 0, size, size);

  // 720 directional oval gouache/oil brushstrokes
  for (let i = 0; i < 720; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 5 + rand() * 14;
    const ry = 2 + rand() * 4.5;
    const angle = -0.35 + (rand() - 0.5) * 0.75;
    const lum = Math.floor(86 + rand() * 88);

    const drawStroke = (ox: number, oy: number) => {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(angle);
      const grad = ctx.createRadialGradient(0, 0, ry * 0.1, 0, 0, rx);
      grad.addColorStop(0, `rgba(${lum}, ${lum}, ${lum}, 0.42)`);
      grad.addColorStop(0.7, `rgba(${lum}, ${lum}, ${lum}, 0.20)`);
      grad.addColorStop(1, `rgba(128, 128, 128, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    drawStroke(0, 0);
    if (x < 20) drawStroke(size, 0);
    if (x > size - 20) drawStroke(-size, 0);
    if (y < 20) drawStroke(0, size);
    if (y > size - 20) drawStroke(0, -size);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 2.4);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface PainterlyFurSharedUniforms {
  uShadowTint: { value: THREE.Color };
  uRimTint: { value: THREE.Color };
  uFaceCenter: { value: THREE.Vector3 };
  uPawPadCenter: { value: THREE.Vector3 };
  uOvertime: { value: number };
}

/**
 * Tiny-Glade Painterly Cat Undercoat Material:
 * - Replaces dull gray AO shadows with rich sunlit colored shadows (coral/peach/violet).
 * - Adds subtle impasto brushstroke micro-variation & warm golden velvet rim glow.
 */
export function createPainterlyCatBaseMaterial(
  aoTex: THREE.Texture,
  bumpTex: THREE.Texture,
  shared: PainterlyFurSharedUniforms,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0,
    bumpMap: bumpTex,
    bumpScale: 0.0105,
    envMapIntensity: 0.54,
  });

  mat.customProgramCacheKey = () => 'moyu-painterly-cat-base-v4b';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAoMap = { value: aoTex };
    shader.uniforms.uShadowTint = shared.uShadowTint;
    shader.uniforms.uRimTint = shared.uRimTint;
    shader.uniforms.uOvertime = shared.uOvertime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vCatAoUv;
        varying vec3 vCatBindPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vCatAoUv = uv;
        vCatBindPos = position;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uAoMap;
        uniform vec3 uShadowTint;
        uniform vec3 uRimTint;
        uniform float uOvertime;
        varying vec2 vCatAoUv;
        varying vec3 vCatBindPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Subtle painterly gouache brushstroke color variation across bind-pose space (0 UV seams!)
        float brushWave = sin(vCatBindPos.x * 34.0 + vCatBindPos.y * 22.0) * cos(vCatBindPos.z * 28.0 - vCatBindPos.y * 17.0);
        diffuseColor.rgb *= (1.0 + brushWave * 0.025);
        // Tiny Glade sunlit colored AO warmth (keeps cream bright & clean, tints only true crevices warm peach!)
        float catAo = texture2D(uAoMap, vCatAoUv).r;
        float aoMask = smoothstep(0.20, 0.94, catAo);
        vec3 warmShadowCol = mix(diffuseColor.rgb * 0.88, diffuseColor.rgb * uShadowTint * 1.22, 0.45);
        diffuseColor.rgb = mix(warmShadowCol, diffuseColor.rgb, mix(0.66, 1.0, aoMask));`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// Warm sunlit Party Animals velvet rim fuzz + clean vibrant oil-paint lift
        vec3 viewDirCat = normalize(vViewPosition);
        float ndotvCat = clamp(abs(dot(normalize(normal), viewDirCat)), 0.0, 1.0);
        float rimCat = pow(1.0 - ndotvCat, 2.55);
        float rimStrength = mix(0.22, 0.10, uOvertime);
        outgoingLight += uRimTint * rimCat * rimStrength;
        float lumaCat = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight = mix(vec3(lumaCat), outgoingLight, mix(1.10, 0.86, uOvertime));
        #include <opaque_fragment>`,
      );
  };

  return mat;
}

/**
 * Party Animals Skinned Shell Fur Layer Material:
 * - Shares exact SkinnedMesh GPU geometry & 6-bone skeleton (zero geometry RAM duplication!).
 * - Pushes vertices smoothly outward along skinned normals with a face-clearance taper around nose/eyes.
 * - Uses seamless 3D triplanar bind-pose coordinates so fur strands never slide or show UV seams!
 */
export function createFurShellMaterial(
  furTex: THREE.Texture,
  shellIndex: number,
  totalShells: number,
  shared: PainterlyFurSharedUniforms,
): THREE.MeshLambertMaterial {
  const shellHeight = (shellIndex + 1) / totalShells; // 0.10 .. 1.0
  const maxFurLen = 0.0162; // Lush Party Animals fluffy plush halo (all 10 layers visible & velvety!)

  const mat = new THREE.MeshLambertMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    side: THREE.FrontSide,
    transparent: false,
  });

  mat.customProgramCacheKey = () => `moyu-shell-fur-v4d-${shellIndex}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFurTex = { value: furTex };
    shader.uniforms.uShellHeight = { value: shellHeight };
    shader.uniforms.uMaxFurLen = { value: maxFurLen };
    shader.uniforms.uShadowTint = shared.uShadowTint;
    shader.uniforms.uRimTint = shared.uRimTint;
    shader.uniforms.uFaceCenter = shared.uFaceCenter;
    shader.uniforms.uPawPadCenter = shared.uPawPadCenter;
    shader.uniforms.uOvertime = shared.uOvertime;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uShellHeight;
        uniform float uMaxFurLen;
        uniform vec3 uFaceCenter;
        uniform vec3 uPawPadCenter;
        varying vec3 vFurBindPos;
        varying vec3 vFurBindNormal;
        varying float vFaceClear;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFurBindPos = position;
        vFurBindNormal = normal;`,
      )
      .replace(
        '#include <skinning_vertex>',
        `#include <skinning_vertex>
        // Keep snout, pink nose, ":3" mouth, eyes & inner pink paw-pad palm 100% crisp while cheeks/ears/tail stay super fluffy!
        float distFace = length(vFurBindPos - uFaceCenter);
        float faceMask = smoothstep(0.086, 0.178, distFace);
        float distPad = length(vFurBindPos - uPawPadCenter);
        float padMask = smoothstep(0.056, 0.105, distPad);
        float clearMask = faceMask * padMask;
        vFaceClear = clearMask;
        float shellExtrude = uShellHeight * uMaxFurLen * clearMask;
        transformed += normalize(objectNormal) * shellExtrude;
        transformed.y -= (uShellHeight * uShellHeight) * shellExtrude * 0.14;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uFurTex;
        uniform float uShellHeight;
        uniform vec3 uShadowTint;
        uniform vec3 uRimTint;
        uniform float uOvertime;
        varying vec3 vFurBindPos;
        varying vec3 vFurBindNormal;
        varying float vFaceClear;`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        // Clean muzzle & paw-pad palm clearance so nose, smile & pink toe beans stay crisp while cheeks/ears/tail stay super fluffy!
        if (vFaceClear < 0.10) discard;
        // Seamless 3D triplanar bind-pose sampling (crisp 512px plush wool strands, zero mipmap collapse!)
        vec3 triW = pow(abs(normalize(vFurBindNormal)), vec3(4.0));
        triW /= max(triW.x + triW.y + triW.z, 0.0001);
        float furFreq = 5.8;
        vec2 sXY = texture2D(uFurTex, vFurBindPos.xy * furFreq).rg;
        vec2 sXZ = texture2D(uFurTex, vFurBindPos.xz * furFreq).rg;
        vec2 sYZ = texture2D(uFurTex, vFurBindPos.yz * furFreq).rg;
        vec2 furSample = sXY * triW.z + sXZ * triW.y + sYZ * triW.x;

        float cutoff = mix(0.24, 0.78, uShellHeight);
        if (furSample.r < cutoff) discard;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Rich plush root-to-tip velvety depth gradient (clear tactile fur volume on every tuft!)
        float rootOcclusion = mix(0.83, 1.06, pow(uShellHeight, 0.74));
        vec3 rootWarm = mix(uShadowTint, vec3(1.0), 0.76 + 0.24 * uShellHeight);
        diffuseColor.rgb *= rootWarm * rootOcclusion;
        diffuseColor.rgb *= (0.96 + furSample.g * 0.08);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// Lush sunlit Party Animals velvet backlit rim fuzz halo!
        vec3 viewDirFur = normalize(vViewPosition);
        float ndotvFur = clamp(abs(dot(normalize(normal), viewDirFur)), 0.0, 1.0);
        float rimFur = pow(1.0 - ndotvFur, 2.2) * (0.28 + 0.72 * uShellHeight);
        vec3 velvetRimCol = mix(diffuseColor.rgb * 1.44, uRimTint, 0.50);
        outgoingLight += velvetRimCol * rimFur * mix(0.44, 0.14, uOvertime);
        float lumaFur = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight = mix(vec3(lumaFur), outgoingLight, mix(1.09, 0.86, uOvertime));
        #include <opaque_fragment>`,
      );
  };

  return mat;
}

/**
 * Crystal-Clear Stylized Fresnel Glass Bowl Material:
 * Eliminates milky center fog so the vivid turquoise water, glowing coral koi & emerald leaves
 * shine through at full saturation while keeping crisp gleaming glass rim highlights!
 */
export function createStylizedGlassMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#f4feff'),
    transparent: true,
    opacity: 0.24,
    roughness: 0.04,
    metalness: 0.0,
    ior: 1.45,
    reflectivity: 1.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.85,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  mat.customProgramCacheKey = () => 'moyu-crystal-fresnel-glass-v3';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 vDirGlass = normalize(vViewPosition);
      float ndotvGlass = clamp(abs(dot(normalize(normal), vDirGlass)), 0.0, 1.0);
      float fresnelGlass = pow(1.0 - ndotvGlass, 2.35);
      // 95% crystal-clear window in center -> crisp bright aqua-white rim edge!
      diffuseColor.a = mix(0.045, 0.46, fresnelGlass);
      outgoingLight += vec3(0.86, 0.98, 1.0) * fresnelGlass * 0.55;
      #include <opaque_fragment>`,
    );
  };

  return mat;
}

/**
 * Tiny-Glade Jewel Aqua Water Material:
 * Clear luminous window in the middle, deeper turquoise-teal tint toward the curved glass edges!
 */
export function createJewelWaterMaterial(
  baseColor: THREE.Color,
  baseEmissive: THREE.Color,
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: baseColor.clone(),
    emissive: baseEmissive.clone(),
    emissiveIntensity: 0.28,
    transparent: true,
    opacity: 0.30,
    roughness: 0.03,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.45,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  mat.customProgramCacheKey = () => 'moyu-jewel-water-v3';
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 vDirW = normalize(vViewPosition);
      float ndotvW = clamp(abs(dot(normalize(normal), vDirW)), 0.0, 1.0);
      float edgeW = pow(1.0 - ndotvW, 1.85);
      // Clear center lets koi pop vividly; rich turquoise-emerald accumulates along bowl walls!
      diffuseColor.a = mix(0.18, 0.52, edgeW);
      outgoingLight += diffuseColor.rgb * edgeW * 0.26;
      #include <opaque_fragment>`,
    );
  };

  return mat;
}
