/**
 * Animated 3D Outer-Space Galaxy Environment for the floating THIS IS BUSINESS board.
 *
 * Designed for crisp board readability, vivid midnight-navy / royal-blue / violet / cyan / gold
 * cosmic atmosphere, and high performance across desktop, mobile, and software WebGL:
 *  - Procedural GLSL nebula & distant spiral-galaxy sky dome (zero external assets)
 *  - Multi-layer twinkling starfields (far stars + tilted galactic band + parallax cosmic dust)
 *  - 4 composite distant planets (Sapphire w/ futuristic city lights & rings, Amethyst gas giant,
 *    Emerald sovereign world, Aurelia gold horizon planet) with Fresnel atmospheric rim shaders
 *  - Far-background composite spacecraft / executive satellites on slow elliptical orbits
 *  - Subtle golden celestial coin-ring economic motifs floating in the distance
 *  - Illuminated 3D "THIS IS BUSINESS" galactic identity logo crest floating above the horizon
 *  - Floating board underside atmospheric levitation halo & perimeter orbital motes
 *  - Full support for `simplified` quality mode & `reducedMotion` accessibility
 */
import * as THREE from 'three';
import type { AppTheme } from '../components/ui.tsx';

export type SpaceQualityMode = 'high' | 'simplified';

export interface SpaceUniverseHandle {
  /** Background galaxy objects (sky dome, stars, planets, logo, ships, coins). */
  group: THREE.Group;
  /** Underside atmospheric glow & orbital particles intended to move with the floating board plinth. */
  boardFloatFxGroup: THREE.Group;
  update: (
    elapsed: number,
    delta: number,
    reducedMotion: boolean,
    cameraPos: THREE.Vector3
  ) => void;
  setTheme: (theme: AppTheme) => void;
  setQuality: (quality: SpaceQualityMode) => void;
  dispose: () => void;
}

// Reusable module-scope math helpers (zero per-frame GC allocations)
const _vecA = new THREE.Vector3();

// ── Procedural Canvas Texture Generators ────────────────────────────────────

function createSoftGlowTexture(
  stops: Array<[number, string]>,
  size = 128
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createPlanetSurfaceTexture(
  palette: [string, string, string, string],
  opts: {
    bands?: boolean;
    cityLights?: boolean;
    cityColor?: string;
    seed?: number;
  } = {}
): { map: THREE.CanvasTexture; emissiveMap?: THREE.CanvasTexture } {
  const w = 512;
  const h = 256;
  const seed = opts.seed ?? 17;
  const rand = (() => {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, palette[0]);
  grad.addColorStop(0.32, palette[1]);
  grad.addColorStop(0.68, palette[2]);
  grad.addColorStop(1, palette[3]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (opts.bands) {
    // Swirling gas-giant atmospheric belts
    for (let i = 0; i < 28; i++) {
      const y = rand() * h;
      const bandH = 4 + rand() * 18;
      ctx.fillStyle = i % 3 === 0 ? palette[0] : i % 3 === 1 ? palette[2] : palette[3];
      ctx.globalAlpha = 0.18 + rand() * 0.24;
      ctx.fillRect(0, y, w, bandH);
    }
    ctx.globalAlpha = 0.22;
    for (let i = 0; i < 16; i++) {
      const cx = rand() * w;
      const cy = 24 + rand() * (h - 48);
      const rx = 18 + rand() * 44;
      const ry = 5 + rand() * 12;
      ctx.fillStyle = i % 2 === 0 ? '#f5d0fe' : '#fde68a';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    // Stylized oceanic continents & luminous atmospheric wisps
    for (let i = 0; i < 26; i++) {
      const cx = rand() * w;
      const cy = 28 + rand() * (h - 56);
      const rx = 16 + rand() * 48;
      const ry = 10 + rand() * 26;
      const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      cg.addColorStop(0, i % 2 === 0 ? palette[2] : palette[3]);
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.36;
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, (rand() - 0.5) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    // Thin cloud streaks
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#e0f2fe';
    for (let i = 0; i < 22; i++) {
      const cx = rand() * w;
      const cy = 18 + rand() * (h - 36);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24 + rand() * 48, 2.5 + rand() * 5, (rand() - 0.5) * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  if (!opts.cityLights) return { map };

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const ectx = emCanvas.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const cityColor = opts.cityColor ?? '#fde68a';
  // Futuristic luminous metropolitan clusters + faint orbital trade arcs
  const hubs: Array<[number, number]> = [];
  for (let i = 0; i < 24; i++) {
    const hx = 30 + rand() * (w - 60);
    const hy = 46 + rand() * (h - 92);
    hubs.push([hx, hy]);
    const g = ectx.createRadialGradient(hx, hy, 0.5, hx, hy, 6 + rand() * 14);
    g.addColorStop(0, cityColor);
    g.addColorStop(0.4, 'rgba(56,189,248,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ectx.fillStyle = g;
    ectx.beginPath();
    ectx.arc(hx, hy, 14, 0, Math.PI * 2);
    ectx.fill();

    // Cluster micro-dots
    ectx.fillStyle = cityColor;
    for (let d = 0; d < 10; d++) {
      const dx = hx + (rand() - 0.5) * 28;
      const dy = hy + (rand() - 0.5) * 16;
      ectx.globalAlpha = 0.55 + rand() * 0.45;
      ectx.fillRect(dx, dy, 1.5, 1.5);
    }
    ectx.globalAlpha = 1;
  }

  // Subtle trade-network lines connecting nearby hubs
  ectx.strokeStyle = cityColor;
  ectx.lineWidth = 0.7;
  ectx.globalAlpha = 0.28;
  for (let i = 0; i < hubs.length; i++) {
    const [x1, y1] = hubs[i];
    const [x2, y2] = hubs[(i + 3) % hubs.length];
    if (Math.hypot(x2 - x1, y2 - y1) < 120) {
      ectx.beginPath();
      ectx.moveTo(x1, y1);
      ectx.quadraticCurveTo((x1 + x2) / 2, (y1 + y2) / 2 - 12, x2, y2);
      ectx.stroke();
    }
  }
  ectx.globalAlpha = 1;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.needsUpdate = true;
  return { map, emissiveMap };
}

function createPlanetaryRingTexture(innerColor: string, midColor: string, outerColor: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2;

  ctx.clearRect(0, 0, size, size);
  const g = ctx.createRadialGradient(cx, cy, maxR * 0.52, cx, cy, maxR);
  g.addColorStop(0.0, 'rgba(0,0,0,0)');
  g.addColorStop(0.14, innerColor);
  g.addColorStop(0.32, 'rgba(0,0,0,0.08)');
  g.addColorStop(0.48, midColor);
  g.addColorStop(0.62, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.76, outerColor);
  g.addColorStop(0.88, 'rgba(0,0,0,0.04)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');

  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** High-DPI illuminated 3D galactic identity plaque: exact spelling "THIS IS BUSINESS". */
function createGalacticLogoTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 1536;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Subtle translucent deep-space glass plaque silhouette
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, 'rgba(4, 12, 34, 0.72)');
  bg.addColorStop(0.5, 'rgba(11, 28, 72, 0.78)');
  bg.addColorStop(1, 'rgba(16, 12, 48, 0.72)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(24, 34, w - 48, h - 68, 34);
  ctx.fill();

  // Outer electric-cyan & gold illuminated hairline border
  const borderGrad = ctx.createLinearGradient(24, 34, w - 24, h - 34);
  borderGrad.addColorStop(0, '#38BDF8');
  borderGrad.addColorStop(0.32, '#FDE68A');
  borderGrad.addColorStop(0.5, '#E6C068');
  borderGrad.addColorStop(0.68, '#FDE68A');
  borderGrad.addColorStop(1, '#A78BFA');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(24, 34, w - 48, h - 68, 34);
  ctx.stroke();

  // Inner subtle cyan trace
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(38, 48, w - 76, h - 96, 26);
  ctx.stroke();

  // Subtle orbital swoosh behind lettering
  ctx.save();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2 - 4, 590, 96, -0.04, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Stylized glowing corner diamonds
  for (const dx of [64, w - 64]) {
    ctx.save();
    ctx.translate(dx, h / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#38BDF8';
    ctx.shadowColor = '#38BDF8';
    ctx.shadowBlur = 16;
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();
  }

  // Exact wordmark: "THIS IS BUSINESS" with deep 3D gold extrusion + crisp electric blue rim
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 128px "Outfit", system-ui, sans-serif';

  // Extruded shadow layers for true metallic 3D depth
  for (let i = 7; i >= 1; i--) {
    ctx.fillStyle = i > 4 ? 'rgba(6, 16, 44, 0.92)' : '#6B4706';
    ctx.fillText('THIS IS BUSINESS', w / 2, 166 + i * 2.1);
  }

  // Subtle electric blue aura behind main glyphs
  ctx.shadowColor = 'rgba(56, 189, 248, 0.65)';
  ctx.shadowBlur = 26;
  const goldGrad = ctx.createLinearGradient(0, 92, 0, 224);
  goldGrad.addColorStop(0.0, '#FFF8DC');
  goldGrad.addColorStop(0.28, '#FDE68A');
  goldGrad.addColorStop(0.54, '#E6C068');
  goldGrad.addColorStop(0.78, '#B8860B');
  goldGrad.addColorStop(1.0, '#FCE7A2');
  ctx.fillStyle = goldGrad;
  ctx.fillText('THIS IS BUSINESS', w / 2, 166);
  ctx.shadowBlur = 0;

  // Fine bright top bevel rim stroke
  ctx.strokeStyle = 'rgba(255, 251, 235, 0.52)';
  ctx.lineWidth = 1.6;
  ctx.strokeText('THIS IS BUSINESS', w / 2, 166);

  // Horizontal illuminated divider under wordmark
  const lineGrad = ctx.createLinearGradient(220, 0, w - 220, 0);
  lineGrad.addColorStop(0, 'rgba(56,189,248,0)');
  lineGrad.addColorStop(0.3, '#38BDF8');
  lineGrad.addColorStop(0.5, '#FDE68A');
  lineGrad.addColorStop(0.7, '#A78BFA');
  lineGrad.addColorStop(1, 'rgba(167,139,250,0)');
  ctx.fillStyle = lineGrad;
  ctx.fillRect(220, 244, w - 440, 3.5);

  // Crisp subtitle
  ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#BAE6FD';
  ctx.shadowColor = 'rgba(56, 189, 248, 0.55)';
  ctx.shadowBlur = 12;
  ctx.fillText('GLOBAL EMPIRE  •  48-SPACE GALAXY EDITION', w / 2, 290);
  ctx.shadowBlur = 0;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Faint golden coin-like celestial medallion disc texture for business-galaxy motifs. */
function createCelestialCoinTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  ctx.clearRect(0, 0, size, size);
  const bg = ctx.createRadialGradient(c * 0.85, c * 0.8, 12, c, c, c);
  bg.addColorStop(0, 'rgba(254, 240, 138, 0.58)');
  bg.addColorStop(0.55, 'rgba(217, 159, 32, 0.28)');
  bg.addColorStop(0.88, 'rgba(146, 96, 10, 0.14)');
  bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(c, c, c - 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(253, 224, 71, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(c, c, c - 14, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, c - 28, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle global meridian emblem
  ctx.strokeStyle = 'rgba(254, 240, 138, 0.52)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(c, c, 21, 46, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(c - 46, c);
  ctx.lineTo(c + 46, c);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Fresnel atmospheric rim shell shader for realistic glowing planets. */
function createAtmosphereMaterial(colorHex: number, power = 3.2, intensity = 0.78): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float rim = 1.0 - max(dot(normalize(vNormalView), normalize(vViewPos)), 0.0);
        float glow = pow(rim, uPower) * uIntensity;
        gl_FragColor = vec4(uColor * glow, glow);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/** Deep-space nebula & spiral galaxy dome GLSL shader (slow, velvety, rich, zero washout). */
function createNebulaDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBrightness: { value: 1.0 },
      uOctaves: { value: 3.0 },
      uBaseColor: { value: new THREE.Color(0x020617) },
      uBlueColor: { value: new THREE.Color(0x0d2b6e) },
      uVioletColor: { value: new THREE.Color(0x3a1470) },
      uCyanColor: { value: new THREE.Color(0x0e7490) },
      uGoldColor: { value: new THREE.Color(0x9a6b16) },
      uEmeraldColor: { value: new THREE.Color(0x065f46) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uBrightness;
      uniform float uOctaves;
      uniform vec3 uBaseColor;
      uniform vec3 uBlueColor;
      uniform vec3 uVioletColor;
      uniform vec3 uCyanColor;
      uniform vec3 uGoldColor;
      uniform vec3 uEmeraldColor;
      varying vec3 vDir;

      float hash31(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float vnoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float n000 = hash31(i);
        float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
        float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
        float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
        float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
        float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
        float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
        float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
        float nx00 = mix(n000, n100, f.x);
        float nx10 = mix(n010, n110, f.x);
        float nx01 = mix(n001, n101, f.x);
        float nx11 = mix(n011, n111, f.x);
        return mix(mix(nx00, nx10, f.y), mix(nx01, nx11, f.y), f.z);
      }

      float fbm(vec3 p) {
        float val = 0.0;
        float amp = 0.52;
        val += amp * vnoise(p);
        p *= 2.04;
        amp *= 0.5;
        val += amp * vnoise(p);
        if (uOctaves > 2.5) {
          p *= 2.08;
          amp *= 0.5;
          val += amp * vnoise(p);
        }
        return val;
      }

      void main() {
        vec3 d = normalize(vDir);
        float t = uTime * 0.018;

        // Subtle vertical midnight-to-royal gradient
        vec3 col = mix(uBaseColor, uBlueColor * 0.36, smoothstep(-0.85, 0.25, d.y));

        // Tilted galactic band arching cleanly behind the floating board horizon
        vec3 gNormal = normalize(vec3(0.24, 0.88, -0.40));
        float band = 1.0 - abs(dot(d, gNormal));
        float bandMask = pow(clamp(band, 0.0, 1.0), 4.2);

        float n1 = fbm(d * 2.7 + vec3(t, -t * 0.5, t * 0.4));
        float n2 = fbm(d * 4.1 + vec3(-t * 0.7, t * 0.6, n1 * 1.4));

        // Rich royal-blue & cosmic-purple nebula clouds
        col += uBlueColor * smoothstep(0.28, 0.78, n1) * (0.42 + bandMask * 0.55);
        col += uVioletColor * smoothstep(0.36, 0.84, n2) * (0.48 + bandMask * 0.48);

        // Luminous electric-cyan & emerald wisps nestled along the galactic plane
        float cyanWisp = smoothstep(0.46, 0.86, n1 * n2 * 2.05) * bandMask;
        col += uCyanColor * cyanWisp * 0.62;
        col += uEmeraldColor * smoothstep(0.58, 0.92, n2) * bandMask * 0.26;

        // Distant spiral galaxy core glowing behind the board & THIS IS BUSINESS crest
        vec3 galCenter = normalize(vec3(-0.08, -0.28, -0.95));
        float coreDot = max(dot(d, galCenter), 0.0);
        float coreGlow = pow(coreDot, 11.0);
        float coreHalo = pow(coreDot, 3.6);
        col += uGoldColor * coreGlow * 0.46;
        col += uVioletColor * coreHalo * 0.28;

        // Secondary far blue-cyan nebula pocket near upper-left Sapphire planet
        vec3 nebL = normalize(vec3(-0.56, -0.18, -0.80));
        col += uCyanColor * pow(max(dot(d, nebL), 0.0), 7.0) * 0.34;

        // Secondary magenta-violet pocket near upper-right Amethyst gas giant
        vec3 nebR = normalize(vec3(0.54, -0.14, -0.82));
        col += vec3(0.48, 0.14, 0.56) * pow(max(dot(d, nebR), 0.0), 6.5) * 0.34;

        gl_FragColor = vec4(col * uBrightness, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/** Custom GLSL twinkling starfield Points shader (crisp, circular, soft-glow stars). */
function createStarFieldMaterial(pixelRatio: number, sizeScale: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: pixelRatio },
      uSizeScale: { value: sizeScale },
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      attribute float aSpeed;
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uSizeScale;
      void main() {
        vColor = color;
        float tw = 0.62 + 0.38 * sin(uTime * aSpeed + aPhase);
        vTwinkle = tw;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uSizeScale * uPixelRatio * (210.0 / max(-mvPosition.z, 10.0)) * (0.85 + tw * 0.25), 1.0, 22.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vTwinkle;
      uniform float uOpacity;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = smoothstep(0.5, 0.04, d);
        float hot = pow(smoothstep(0.32, 0.0, d), 2.0);
        vec3 col = mix(vColor, vec3(1.0), hot * 0.45);
        gl_FragColor = vec4(col, core * vTwinkle * uOpacity);
      }
    `,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function buildStarPoints(
  count: number,
  radiusMin: number,
  radiusMax: number,
  bandTightness: number,
  paletteHex: number[],
  pixelRatio: number,
  sizeScale: number,
  seed: number
): THREE.Points {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  const palette = paletteHex.map((h) => new THREE.Color(h));

  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    let yNorm: number;
    if (bandTightness > 0) {
      // Cluster softly along a tilted Milky Way band
      const g = (rand() + rand() + rand() - 1.5) * 0.65;
      yNorm = THREE.MathUtils.clamp(g / bandTightness, -1, 1);
    } else {
      yNorm = rand() * 2 - 1;
    }
    const rPlane = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const rad = radiusMin + rand() * (radiusMax - radiusMin);

    let x = Math.cos(theta) * rPlane * rad;
    let y = yNorm * rad;
    let z = Math.sin(theta) * rPlane * rad;

    if (bandTightness > 0) {
      // Tilt band diagonally behind board
      const tilt = 0.42;
      const ny = y * Math.cos(tilt) - z * Math.sin(tilt);
      const nz = y * Math.sin(tilt) + z * Math.cos(tilt);
      y = ny;
      z = nz;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    const c = palette[Math.floor(rand() * palette.length)];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    sizes[i] = 0.6 + Math.pow(rand(), 2.4) * 2.4;
    phases[i] = rand() * Math.PI * 2;
    speeds[i] = 0.7 + rand() * 1.9;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = createStarFieldMaterial(pixelRatio, sizeScale);
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/** Sleek multi-part composite executive satellite / futuristic spacecraft (7 parts). */
function buildSpacecraft(accentHex: number): THREE.Group {
  const ship = new THREE.Group();
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.24,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe6c068,
    metalness: 0.9,
    roughness: 0.2,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.55,
    metalness: 0.7,
    roughness: 0.22,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: accentHex });

  // Fuselage hull
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 1.8, 12), hullMat);
  body.rotation.z = Math.PI / 2;
  ship.add(body);

  // Nose cone
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.65, 12), goldMat);
  nose.rotation.z = -Math.PI / 2;
  nose.position.x = 1.22;
  ship.add(nose);

  // Twin sweeping wings / solar arrays
  const wingGeo = new THREE.BoxGeometry(0.58, 0.04, 2.2);
  const wings = new THREE.Mesh(wingGeo, solarMat);
  wings.position.x = -0.15;
  ship.add(wings);

  // Dorsal fin
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.04), goldMat);
  fin.position.set(-0.62, 0.28, 0);
  ship.add(fin);

  // Ion thruster glow cone
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.85, 10), glowMat);
  flame.rotation.z = Math.PI / 2;
  flame.position.x = -1.28;
  ship.add(flame);

  // Faint trailing glow halo
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), glowMat);
  halo.position.x = -0.94;
  halo.scale.set(1.4, 0.9, 0.9);
  ship.add(halo);

  return ship;
}

/** Composite distant ringed/city-lit planet builder. */
function buildPlanet(config: {
  radius: number;
  palette: [string, string, string, string];
  bands?: boolean;
  cityLights?: boolean;
  cityColor?: string;
  atmoColor: number;
  atmoIntensity?: number;
  ring?: {
    innerR: number;
    outerR: number;
    innerColor: string;
    midColor: string;
    outerColor: string;
    tiltX: number;
    tiltZ: number;
  };
  moon?: { orbitR: number; radius: number; color: number };
  seed: number;
}): {
  group: THREE.Group;
  body: THREE.Mesh;
  moonPivot?: THREE.Group;
  textures: THREE.Texture[];
} {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];

  const surf = createPlanetSurfaceTexture(config.palette, {
    bands: config.bands,
    cityLights: config.cityLights,
    cityColor: config.cityColor,
    seed: config.seed,
  });
  textures.push(surf.map);
  if (surf.emissiveMap) textures.push(surf.emissiveMap);

  const mat = new THREE.MeshStandardMaterial({
    map: surf.map,
    emissiveMap: surf.emissiveMap,
    emissive: surf.emissiveMap ? new THREE.Color(0xffffff) : new THREE.Color(config.palette[1]),
    emissiveIntensity: surf.emissiveMap ? 1.15 : 0.16,
    metalness: 0.08,
    roughness: 0.68,
    envMapIntensity: 0.3,
    fog: false,
  });

  const body = new THREE.Mesh(new THREE.SphereGeometry(config.radius, 36, 26), mat);
  group.add(body);

  // Fresnel atmospheric rim shell
  const atmoMat = createAtmosphereMaterial(config.atmoColor, 2.9, config.atmoIntensity ?? 0.85);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(config.radius * 1.11, 32, 22), atmoMat);
  group.add(atmo);

  if (config.ring) {
    const rTex = createPlanetaryRingTexture(
      config.ring.innerColor,
      config.ring.midColor,
      config.ring.outerColor
    );
    textures.push(rTex);
    const rMat = new THREE.MeshBasicMaterial({
      map: rTex,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      opacity: 0.86,
      fog: false,
    });
    const rMesh = new THREE.Mesh(
      new THREE.RingGeometry(config.ring.innerR, config.ring.outerR, 64),
      rMat
    );
    rMesh.rotation.x = config.ring.tiltX;
    rMesh.rotation.z = config.ring.tiltZ;
    group.add(rMesh);
  }

  let moonPivot: THREE.Group | undefined;
  if (config.moon) {
    moonPivot = new THREE.Group();
    const moonMat = new THREE.MeshStandardMaterial({
      color: config.moon.color,
      roughness: 0.78,
      metalness: 0.12,
      emissive: config.moon.color,
      emissiveIntensity: 0.14,
      fog: false,
    });
    const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(config.moon.radius, 18, 14), moonMat);
    moonMesh.position.set(config.moon.orbitR, 0.8, 0);
    moonPivot.add(moonMesh);
    group.add(moonPivot);
  }

  return { group, body, moonPivot, textures };
}

// ── Main Factory ─────────────────────────────────────────────────────────────

export function createSpaceUniverse(opts: {
  anisotropy: number;
  pixelRatio: number;
  boardW: number;
  boardD: number;
  initialTheme: AppTheme;
  initialQuality: SpaceQualityMode;
}): SpaceUniverseHandle {
  const { anisotropy, pixelRatio, boardW, boardD } = opts;
  const group = new THREE.Group();
  const boardFloatFxGroup = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // ── 1. Deep-Space Nebula & Spiral Galaxy Sky Dome ─────────────────────────
  const domeGeo = new THREE.SphereGeometry(260, 40, 28);
  const domeMat = createNebulaDomeMaterial();
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.renderOrder = -100;
  group.add(domeMesh);

  // ── 2. Multi-Layer Twinkling Starfields & Parallax Cosmic Dust ────────────
  const farStarsHigh = buildStarPoints(
    1400,
    170,
    245,
    0,
    [0xffffff, 0xe0f2fe, 0x93c5fd, 0xc4b5fd, 0xfde68a, 0x67e8f9],
    pixelRatio,
    1.15,
    101
  );
  const farStarsLite = buildStarPoints(
    520,
    170,
    245,
    0,
    [0xffffff, 0xbae6fd, 0xc4b5fd, 0xfde68a],
    pixelRatio,
    1.25,
    101
  );
  const bandStarsHigh = buildStarPoints(
    560,
    140,
    210,
    2.8,
    [0xbae6fd, 0x38bdf8, 0xd8b4fe, 0xfef08a, 0xf5d0fe],
    pixelRatio,
    1.0,
    202
  );
  const bandStarsLite = buildStarPoints(
    190,
    140,
    210,
    2.8,
    [0xbae6fd, 0xd8b4fe, 0xfef08a],
    pixelRatio,
    1.05,
    202
  );

  // Parallax cosmic dust floating in mid-space well outside the board area
  const dustHigh = buildStarPoints(
    140,
    28,
    68,
    1.35,
    [0x38bdf8, 0xa78bfa, 0xfde047, 0x34d399],
    pixelRatio,
    0.82,
    303
  );
  const dustLite = buildStarPoints(
    52,
    28,
    68,
    1.35,
    [0x38bdf8, 0xfde047, 0xa78bfa],
    pixelRatio,
    0.88,
    303
  );

  group.add(farStarsHigh, farStarsLite, bandStarsHigh, bandStarsLite, dustHigh, dustLite);

  // ── 3. Distant Global-Business Planets (framed cleanly behind the board) ──
  // Hero 1: Sapphire Capital World (left-rear, glowing city lights + double gold/cyan rings + moon)
  const sapphire = buildPlanet({
    radius: 6.2,
    palette: ['#071947', '#0e3c8c', '#0284c7', '#04122e'],
    cityLights: true,
    cityColor: '#fde047',
    atmoColor: 0x38bdf8,
    atmoIntensity: 0.95,
    ring: {
      innerR: 7.9,
      outerR: 12.6,
      innerColor: 'rgba(230, 192, 104, 0.56)',
      midColor: 'rgba(56, 189, 248, 0.52)',
      outerColor: 'rgba(167, 139, 250, 0.34)',
      tiltX: Math.PI / 2 - 0.38,
      tiltZ: 0.32,
    },
    moon: { orbitR: 10.6, radius: 0.92, color: 0xcbd5e1 },
    seed: 41,
  });
  sapphire.group.position.set(-30, -3.5, -36);
  group.add(sapphire.group);
  disposables.push(...sapphire.textures);

  // Hero 2: Amethyst Trade Gas Giant (right-rear, swirling violet/magenta/gold bands + subtle ring)
  const amethyst = buildPlanet({
    radius: 7.4,
    palette: ['#1e0a3c', '#5b21b6', '#9d174d', '#31105c'],
    bands: true,
    atmoColor: 0xc084fc,
    atmoIntensity: 0.88,
    ring: {
      innerR: 9.2,
      outerR: 13.8,
      innerColor: 'rgba(253, 224, 71, 0.42)',
      midColor: 'rgba(192, 132, 252, 0.46)',
      outerColor: 'rgba(56, 189, 248, 0.22)',
      tiltX: Math.PI / 2 + 0.36,
      tiltZ: -0.28,
    },
    seed: 88,
  });
  amethyst.group.position.set(32, -2.0, -40);
  group.add(amethyst.group);
  disposables.push(...amethyst.textures);

  // Secondary 3: Emerald Sovereign World (right flank)
  const emerald = buildPlanet({
    radius: 5.2,
    palette: ['#022c22', '#065f46', '#0d9488', '#042f2e'],
    cityLights: true,
    cityColor: '#67e8f9',
    atmoColor: 0x34d399,
    atmoIntensity: 0.78,
    ring: {
      innerR: 6.8,
      outerR: 9.2,
      innerColor: 'rgba(52, 211, 153, 0.38)',
      midColor: 'rgba(230, 192, 104, 0.28)',
      outerColor: 'rgba(0,0,0,0)',
      tiltX: Math.PI / 2 - 0.55,
      tiltZ: 0.18,
    },
    seed: 123,
  });
  emerald.group.position.set(42, -14.5, -14);
  group.add(emerald.group);
  disposables.push(...emerald.textures);

  // Secondary 4: Aurelia Gold Horizon World (left flank)
  const aurelia = buildPlanet({
    radius: 4.5,
    palette: ['#3b1d06', '#92400e', '#d97706', '#1c1917'],
    bands: true,
    atmoColor: 0xfbbf24,
    atmoIntensity: 0.72,
    seed: 211,
  });
  aurelia.group.position.set(-40, -15.5, -15);
  group.add(aurelia.group);
  disposables.push(...aurelia.textures);

  // Dedicated soft directional space fill so planets show sculpted day/night crescent shading
  const spaceSun = new THREE.DirectionalLight(0xfff4d6, 0.55);
  spaceSun.position.set(-40, 26, 20);
  group.add(spaceSun);

  // ── 4. Subtle Golden Economic Celestial Coin Motifs ───────────────────────
  const coinTex = createCelestialCoinTexture();
  disposables.push(coinTex);
  const coinMat = new THREE.MeshBasicMaterial({
    map: coinTex,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const coinMeshes: Array<{ mesh: THREE.Mesh; baseY: number; speed: number; phase: number }> = [];
  const coinConfigs: Array<[number, number, number, number, number]> = [
    [-21, -2.5, -34, 4.4, 0.35],
    [22, -1.8, -35, 4.0, -0.28],
    [0, 5.2, -52, 6.2, 0.22],
  ];
  coinConfigs.forEach(([cx, cy, cz, size, speed], idx) => {
    const coin = new THREE.Mesh(new THREE.PlaneGeometry(size, size), coinMat);
    coin.position.set(cx, cy, cz);
    coin.rotation.y = idx * 0.65;
    group.add(coin);
    coinMeshes.push({ mesh: coin, baseY: cy, speed, phase: idx * 2.1 });
  });

  // ── 5. Distant Orbiting Spacecraft / Executive Satellites ─────────────────
  const ship1 = buildSpacecraft(0x38bdf8);
  const ship2 = buildSpacecraft(0xfbbf24);
  ship1.scale.setScalar(0.95);
  ship2.scale.setScalar(0.75);
  group.add(ship1, ship2);

  // ── 6. Illuminated 3D "THIS IS BUSINESS" Galactic Identity Logo ───────────
  const logoGroup = new THREE.Group();
  // Exact sweet-spot calculated from DEFAULT_CAMERA_POSE (0, 22.5, 29.5) -> (0, 0.3, 0.6)
  // Sits majestically inside the upper sky band above the board's top edge without blocking tiles!
  const logoBasePos = new THREE.Vector3(0, -1.1, -28.5);
  logoGroup.position.copy(logoBasePos);
  logoGroup.rotation.x = -0.36;

  // Soft volumetric cosmic backdrop halo behind logo
  const logoGlowTex = createSoftGlowTexture(
    [
      [0.0, 'rgba(56, 189, 248, 0.38)'],
      [0.36, 'rgba(37, 99, 235, 0.26)'],
      [0.65, 'rgba(139, 92, 246, 0.14)'],
      [1.0, 'rgba(0, 0, 0, 0)'],
    ],
    256
  );
  disposables.push(logoGlowTex);
  const logoHaloMat = new THREE.MeshBasicMaterial({
    map: logoGlowTex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const logoHalo = new THREE.Mesh(new THREE.PlaneGeometry(34, 13.5), logoHaloMat);
  logoHalo.position.z = -0.65;
  logoGroup.add(logoHalo);

  // Real 3D beveled metallic housing frame
  const logoWidth = 24.4;
  const logoHeight = 6.1;
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xe6c068,
    metalness: 0.92,
    roughness: 0.2,
    emissive: 0x855806,
    emissiveIntensity: 0.28,
    fog: false,
  });
  const backBodyMat = new THREE.MeshStandardMaterial({
    color: 0x05112c,
    metalness: 0.65,
    roughness: 0.34,
    fog: false,
  });
  const cyanEdgeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.85,
    fog: false,
  });

  const frameBox = new THREE.Mesh(new THREE.BoxGeometry(logoWidth, logoHeight, 0.52), backBodyMat);
  frameBox.position.z = -0.28;
  logoGroup.add(frameBox);

  // Metallic gold side wing fins flanking the galactic logo
  const wingGeo = new THREE.BoxGeometry(1.5, 0.22, 0.42);
  for (const sx of [-1, 1]) {
    const wingTop = new THREE.Mesh(wingGeo, goldTrimMat);
    wingTop.position.set(sx * (logoWidth / 2 + 0.85), 0.7, -0.2);
    wingTop.rotation.z = sx * 0.14;
    const wingBot = new THREE.Mesh(wingGeo, cyanEdgeMat);
    wingBot.position.set(sx * (logoWidth / 2 + 0.65), -0.55, -0.2);
    wingBot.scale.set(0.8, 0.5, 0.7);
    wingBot.rotation.z = sx * -0.14;
    logoGroup.add(wingTop, wingBot);
  }

  // Front illuminated high-DPI logo face
  const logoTex = createGalacticLogoTexture(anisotropy);
  disposables.push(logoTex);
  const logoFaceMat = new THREE.MeshBasicMaterial({
    map: logoTex,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const logoFace = new THREE.Mesh(new THREE.PlaneGeometry(logoWidth, logoHeight), logoFaceMat);
  logoFace.position.z = 0.04;
  logoGroup.add(logoFace);

  // Thin electric-cyan neon bar under the logo frame
  const underBar = new THREE.Mesh(new THREE.BoxGeometry(logoWidth * 0.68, 0.1, 0.14), cyanEdgeMat);
  underBar.position.set(0, -logoHeight / 2 - 0.18, -0.05);
  logoGroup.add(underBar);

  group.add(logoGroup);

  // ── 7. Floating Board Underside Atmospheric Glow & Orbital Particles ──────
  // Underside levitation glow disc (moves WITH boardRoot so there is zero drift!)
  const underGlowTex = createSoftGlowTexture(
    [
      [0.0, 'rgba(56, 189, 248, 0.46)'],
      [0.35, 'rgba(37, 99, 235, 0.34)'],
      [0.64, 'rgba(124, 58, 237, 0.20)'],
      [0.85, 'rgba(230, 192, 104, 0.07)'],
      [1.0, 'rgba(0, 0, 0, 0)'],
    ],
    256
  );
  disposables.push(underGlowTex);

  const underGlowMat = new THREE.MeshBasicMaterial({
    map: underGlowTex,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const underGlowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(boardW * 1.48, boardD * 1.54),
    underGlowMat
  );
  underGlowDisc.rotation.x = -Math.PI / 2;
  underGlowDisc.position.y = -1.65;
  boardFloatFxGroup.add(underGlowDisc);

  // Soft lower floating shadow/halo echo beneath plinth
  const haloRingMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const rimPts = [
    new THREE.Vector3(-boardW / 2 - 0.55, -1.24, -boardD / 2 - 0.55),
    new THREE.Vector3(boardW / 2 + 0.55, -1.24, -boardD / 2 - 0.55),
    new THREE.Vector3(boardW / 2 + 0.55, -1.24, boardD / 2 + 0.55),
    new THREE.Vector3(-boardW / 2 - 0.55, -1.24, boardD / 2 + 0.55),
    new THREE.Vector3(-boardW / 2 - 0.55, -1.24, -boardD / 2 - 0.55),
  ];
  const haloLineGeo = new THREE.BufferGeometry().setFromPoints(rimPts);
  const haloLine = new THREE.Line(haloLineGeo, haloRingMat);
  boardFloatFxGroup.add(haloLine);

  // Gentle illuminated gold lower levitation ring slightly smaller & lower
  const goldHoverRingMat = new THREE.MeshBasicMaterial({
    color: 0xe6c068,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const goldHoverRing = new THREE.Mesh(
    new THREE.TorusGeometry(Math.max(boardW, boardD) * 0.44, 0.06, 8, 84),
    goldHoverRingMat
  );
  goldHoverRing.rotation.x = Math.PI / 2;
  goldHoverRing.scale.set(1.06, 0.88, 1);
  goldHoverRing.position.y = -2.35;
  boardFloatFxGroup.add(goldHoverRing);

  // Subtle orbital particles circling outside the floating board perimeter
  const orbitCountHigh = 48;
  const orbitPositions = new Float32Array(orbitCountHigh * 3);
  const orbitColors = new Float32Array(orbitCountHigh * 3);
  const orbitSizes = new Float32Array(orbitCountHigh);
  const orbitPhases = new Float32Array(orbitCountHigh);
  const orbitSpeeds = new Float32Array(orbitCountHigh);
  const orbitAngles = new Float32Array(orbitCountHigh);
  const orbitRadX = new Float32Array(orbitCountHigh);
  const orbitRadZ = new Float32Array(orbitCountHigh);
  const orbitBaseY = new Float32Array(orbitCountHigh);
  const orbitPal = [
    new THREE.Color(0x38bdf8),
    new THREE.Color(0xfde047),
    new THREE.Color(0xa78bfa),
    new THREE.Color(0x34d399),
  ];
  for (let i = 0; i < orbitCountHigh; i++) {
    const ang = (i / orbitCountHigh) * Math.PI * 2 + (i % 3) * 0.14;
    const rx = boardW / 2 + 1.8 + ((i * 37) % 10) * 0.48;
    const rz = boardD / 2 + 1.8 + ((i * 53) % 10) * 0.44;
    const y = -1.6 + ((i * 29) % 10) * 0.28;
    orbitAngles[i] = ang;
    orbitRadX[i] = rx;
    orbitRadZ[i] = rz;
    orbitBaseY[i] = y;
    orbitPositions[i * 3] = Math.cos(ang) * rx;
    orbitPositions[i * 3 + 1] = y;
    orbitPositions[i * 3 + 2] = Math.sin(ang) * rz;
    const c = orbitPal[i % orbitPal.length];
    orbitColors[i * 3] = c.r;
    orbitColors[i * 3 + 1] = c.g;
    orbitColors[i * 3 + 2] = c.b;
    orbitSizes[i] = 1.0 + (i % 4) * 0.55;
    orbitPhases[i] = i * 0.9;
    orbitSpeeds[i] = 1.2 + (i % 5) * 0.22;
  }
  const orbitGeo = new THREE.BufferGeometry();
  orbitGeo.setAttribute('position', new THREE.BufferAttribute(orbitPositions, 3));
  orbitGeo.setAttribute('color', new THREE.BufferAttribute(orbitColors, 3));
  orbitGeo.setAttribute('aSize', new THREE.BufferAttribute(orbitSizes, 1));
  orbitGeo.setAttribute('aPhase', new THREE.BufferAttribute(orbitPhases, 1));
  orbitGeo.setAttribute('aSpeed', new THREE.BufferAttribute(orbitSpeeds, 1));
  orbitGeo.setDrawRange(0, orbitCountHigh);
  const orbitMat = createStarFieldMaterial(pixelRatio, 1.35);
  const orbitPoints = new THREE.Points(orbitGeo, orbitMat);
  orbitPoints.frustumCulled = false;
  boardFloatFxGroup.add(orbitPoints);

  // ── State Application (Theme & Quality Mode) ──────────────────────────────
  let quality: SpaceQualityMode = opts.initialQuality;
  let currentTheme: AppTheme = opts.initialTheme;

  const setQuality = (next: SpaceQualityMode) => {
    quality = next;
    const isHigh = next === 'high';
    domeMat.uniforms.uOctaves.value = isHigh ? 3.0 : 2.0;

    farStarsHigh.visible = isHigh;
    farStarsLite.visible = !isHigh;
    bandStarsHigh.visible = isHigh;
    bandStarsLite.visible = !isHigh;
    dustHigh.visible = isHigh;
    dustLite.visible = !isHigh;

    emerald.group.visible = isHigh;
    aurelia.group.visible = isHigh;
    ship2.visible = isHigh;
    if (coinMeshes[2]) coinMeshes[2].mesh.visible = isHigh;
    orbitGeo.setDrawRange(0, isHigh ? orbitCountHigh : 24);
  };

  const setTheme = (next: AppTheme) => {
    currentTheme = next;
    if (next === 'light') {
      // Refined twilight sapphire galaxy — keeps space rich & vibrant, never washed out white
      domeMat.uniforms.uBaseColor.value.setHex(0x0b1c42);
      domeMat.uniforms.uBlueColor.value.setHex(0x1d4ed8);
      domeMat.uniforms.uVioletColor.value.setHex(0x5b21b6);
      domeMat.uniforms.uCyanColor.value.setHex(0x0891b2);
      domeMat.uniforms.uBrightness.value = 1.08;
      underGlowMat.opacity = 0.62;
      logoHaloMat.opacity = 0.65;
    } else {
      domeMat.uniforms.uBaseColor.value.setHex(0x020617);
      domeMat.uniforms.uBlueColor.value.setHex(0x0d2b6e);
      domeMat.uniforms.uVioletColor.value.setHex(0x3a1470);
      domeMat.uniforms.uCyanColor.value.setHex(0x0e7490);
      domeMat.uniforms.uBrightness.value = 1.0;
      underGlowMat.opacity = 0.82;
      logoHaloMat.opacity = 0.78;
    }
  };

  setQuality(opts.initialQuality);
  setTheme(opts.initialTheme);

  // ── Per-frame update (slow, majestic, zero GC) ────────────────────────────
  const update = (
    elapsed: number,
    delta: number,
    reducedMotion: boolean,
    cameraPos: THREE.Vector3
  ) => {
    // Keep sky dome centered around camera so horizon never shifts unnaturally
    domeMesh.position.copy(cameraPos);

    // Subtle parallax sway on cosmic dust relative to camera movement
    const activeDust = quality === 'high' ? dustHigh : dustLite;
    activeDust.position.set(cameraPos.x * 0.08, cameraPos.y * 0.05, cameraPos.z * 0.06);

    if (reducedMotion) return;

    domeMat.uniforms.uTime.value = elapsed;

    const farMat = (quality === 'high' ? farStarsHigh : farStarsLite).material as THREE.ShaderMaterial;
    const bandMat = (quality === 'high' ? bandStarsHigh : bandStarsLite).material as THREE.ShaderMaterial;
    const dustMat = activeDust.material as THREE.ShaderMaterial;
    farMat.uniforms.uTime.value = elapsed;
    bandMat.uniforms.uTime.value = elapsed;
    dustMat.uniforms.uTime.value = elapsed;
    orbitMat.uniforms.uTime.value = elapsed;

    // Very slow celestial rotation of distant stars & nebula feel
    farStarsHigh.rotation.y += delta * 0.004;
    farStarsLite.rotation.y += delta * 0.004;
    bandStarsHigh.rotation.y += delta * 0.006;
    bandStarsLite.rotation.y += delta * 0.006;

    // Gentle planet axial rotations & orbiting moon
    sapphire.body.rotation.y += delta * 0.032;
    if (sapphire.moonPivot) sapphire.moonPivot.rotation.y += delta * 0.16;
    amethyst.body.rotation.y -= delta * 0.024;
    emerald.body.rotation.y += delta * 0.038;
    aurelia.body.rotation.y += delta * 0.028;

    // Distant spacecraft slow graceful elliptical orbits behind the board
    const a1 = elapsed * 0.095 + 0.4;
    const x1 = Math.cos(a1) * 44;
    const z1 = -44 + Math.sin(a1) * 16;
    const y1 = 1.8 + Math.sin(a1 * 2) * 2.2;
    _vecA.set(Math.cos(a1 + 0.05) * 44, 1.8 + Math.sin((a1 + 0.05) * 2) * 2.2, -44 + Math.sin(a1 + 0.05) * 16);
    ship1.position.set(x1, y1, z1);
    ship1.rotation.y = -Math.atan2(_vecA.z - z1, _vecA.x - x1);

    if (quality === 'high') {
      const a2 = -elapsed * 0.07 + 2.6;
      const x2 = Math.cos(a2) * 38;
      const z2 = -34 + Math.sin(a2) * 10;
      const y2 = -7.2 + Math.cos(a2 * 2) * 1.4;
      _vecA.set(Math.cos(a2 - 0.05) * 38, -7.2 + Math.cos((a2 - 0.05) * 2) * 1.4, -34 + Math.sin(a2 - 0.05) * 10);
      ship2.position.set(x2, y2, z2);
      ship2.rotation.y = -Math.atan2(_vecA.z - z2, _vecA.x - x2);
    }

    // Faint golden economic celestial coins drift & turn smoothly
    for (const c of coinMeshes) {
      if (!c.mesh.visible) continue;
      c.mesh.position.y = c.baseY + Math.sin(elapsed * 0.65 + c.phase) * 0.6;
      c.mesh.rotation.y += delta * c.speed;
    }

    // Majestic gentle floating motion on the illuminated 3D THIS IS BUSINESS logo
    logoGroup.position.y = logoBasePos.y + Math.sin(elapsed * 0.72) * 0.42;
    logoGroup.rotation.y = Math.sin(elapsed * 0.34) * 0.04;
    logoHaloMat.opacity = (currentTheme === 'light' ? 0.6 : 0.74) + Math.sin(elapsed * 1.15) * 0.09;

    // Subtle levitation glow pulse beneath the floating board
    underGlowMat.opacity = (currentTheme === 'light' ? 0.56 : 0.76) + Math.sin(elapsed * 1.08) * 0.1;
    goldHoverRing.rotation.z = elapsed * 0.08;
    haloRingMat.opacity = 0.28 + Math.sin(elapsed * 1.6) * 0.08;

    // Slow orbital particles encircling the board perimeter
    const posAttr = orbitGeo.getAttribute('position') as THREE.BufferAttribute;
    const activeCount = quality === 'high' ? orbitCountHigh : 24;
    for (let i = 0; i < activeCount; i++) {
      orbitAngles[i] += delta * (0.045 + (i % 4) * 0.014);
      const a = orbitAngles[i];
      posAttr.setXYZ(
        i,
        Math.cos(a) * orbitRadX[i],
        orbitBaseY[i] + Math.sin(elapsed * 0.9 + orbitPhases[i]) * 0.22,
        Math.sin(a) * orbitRadZ[i]
      );
    }
    posAttr.needsUpdate = true;
  };

  const dispose = () => {
    const cleanGroup = (g: THREE.Group) => {
      g.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const m = (obj as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
        else if (m) m.dispose();
      });
    };
    cleanGroup(group);
    cleanGroup(boardFloatFxGroup);
    disposables.forEach((d) => d.dispose());
  };

  return { group, boardFloatFxGroup, update, setTheme, setQuality, dispose };
}
