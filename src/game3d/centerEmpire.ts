/**
 * Composite 3D Global Business Empire centerpiece mounted inside the
 * 48-space THIS IS BUSINESS board courtyard.
 *
 * Includes:
 *  - Rotating illuminated Earth globe on a tiered brushed-gold pedestal
 *  - Orbiting satellite & tilted satin metallic rings
 *  - West & East Financial District skyscraper clusters (multi-part towers)
 *  - 3 composite luxury sports cars parked on the inner boulevard
 *  - 3D rising financial bar chart + ascending gold growth arrow + rocket
 *  - Raised forward-facing "THIS IS BUSINESS" gold-framed title plaque
 *  - Soft floating golden/cyan ambient particle field
 */
import * as THREE from 'three';
import type { AppTheme } from '../components/ui.tsx';
import {
  createGlobeTextures,
  createSoftParticleTexture,
  createTitleBannerTexture,
  createWindowFacadeTexture,
} from './proceduralTextures.ts';

export interface CenterEmpireHandle {
  group: THREE.Group;
  update: (elapsed: number, delta: number, reducedMotion: boolean) => void;
  setTheme: (theme: AppTheme) => void;
  dispose: () => void;
}

function buildSkyscraper(
  width: number,
  depth: number,
  height: number,
  facadeMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  glassMat: THREE.MeshStandardMaterial,
  beaconColor: number,
  castShadow: boolean
): THREE.Group {
  const tower = new THREE.Group();

  // Podium base
  const podiumH = 0.28;
  const podium = new THREE.Mesh(
    new THREE.BoxGeometry(width * 1.24, podiumH, depth * 1.24),
    trimMat
  );
  podium.position.y = podiumH / 2;
  podium.castShadow = castShadow;
  podium.receiveShadow = true;
  tower.add(podium);

  // Main glass curtain-wall shaft
  const mainH = height * 0.68;
  const mainShaft = new THREE.Mesh(
    new THREE.BoxGeometry(width, mainH, depth),
    facadeMat
  );
  mainShaft.position.y = podiumH + mainH / 2;
  mainShaft.castShadow = castShadow;
  mainShaft.receiveShadow = true;
  tower.add(mainShaft);

  // Gold horizontal cornice collar
  const collar = new THREE.Mesh(
    new THREE.BoxGeometry(width * 1.07, 0.08, depth * 1.07),
    trimMat
  );
  collar.position.y = podiumH + mainH + 0.02;
  tower.add(collar);

  // Setback upper tier
  const topH = height * 0.24;
  const topShaft = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.72, topH, depth * 0.72),
    glassMat
  );
  topShaft.position.y = podiumH + mainH + topH / 2;
  topShaft.castShadow = castShadow;
  tower.add(topShaft);

  // Crown rim
  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.78, 0.06, depth * 0.78),
    trimMat
  );
  crown.position.y = podiumH + mainH + topH + 0.02;
  tower.add(crown);

  // Rooftop spire + glowing aviation beacon
  const spireH = height * 0.22;
  const spire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.048, spireH, 8),
    trimMat
  );
  spire.position.y = podiumH + mainH + topH + spireH / 2;
  tower.add(spire);

  const beaconMat = new THREE.MeshBasicMaterial({ color: beaconColor });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), beaconMat);
  beacon.position.y = podiumH + mainH + topH + spireH + 0.04;
  tower.add(beacon);

  return tower;
}

function buildLuxuryCar(bodyColor: number, goldMat: THREE.MeshStandardMaterial): THREE.Group {
  const car = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    metalness: 0.78,
    roughness: 0.22,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x0b1526,
    metalness: 0.9,
    roughness: 0.1,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85, metalness: 0.1 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });

  // Lower chassis
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 0.56), bodyMat);
  chassis.position.y = 0.2;
  car.add(chassis);

  // Hood slope / upper trim
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.5), bodyMat);
  upper.position.set(0.04, 0.31, 0);
  car.add(upper);

  // Sculpted cockpit cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.18, 0.44), cabinMat);
  cabin.position.set(-0.08, 0.4, 0);
  car.add(cabin);

  // Rear wing
  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.54), goldMat);
  wing.position.set(-0.52, 0.36, 0);
  car.add(wing);

  // 4 wheels with gold rims
  const wheelGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.09, 12);
  const rimGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.105, 8);
  const wheelOffsets: Array<[number, number]> = [
    [0.34, 0.27],
    [0.34, -0.27],
    [-0.34, 0.27],
    [-0.34, -0.27],
  ];
  for (const [wx, wz] of wheelOffsets) {
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(wx, 0.12, wz);
    car.add(wheel);
    const rim = new THREE.Mesh(rimGeo, goldMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.set(wx, 0.12, wz);
    car.add(rim);
  }

  // Headlights & taillights
  for (const hz of [-0.17, 0.17]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.12), headMat);
    hl.position.set(0.57, 0.23, hz);
    car.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.14), tailMat);
    tl.position.set(-0.57, 0.23, hz);
    car.add(tl);
  }

  return car;
}

export function createCenterEmpire(
  anisotropy: number,
  initialTheme: AppTheme,
  castShadow: boolean
): CenterEmpireHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xe6c068,
    metalness: 0.9,
    roughness: 0.24,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x0f2144,
    metalness: 0.65,
    roughness: 0.32,
  });
  const glassTowerMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    metalness: 0.5,
    roughness: 0.18,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.55,
  });
  const facadeTex = createWindowFacadeTexture();
  facadeTex.anisotropy = anisotropy;
  const facadeMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    emissiveMap: facadeTex,
    emissive: new THREE.Color(0x93c5fd),
    emissiveIntensity: 0.72,
    metalness: 0.55,
    roughness: 0.28,
  });
  disposables.push(goldMat, darkMetalMat, glassTowerMat, facadeTex, facadeMat);

  // ── 1. Tiered Central Pedestal & Rotating Illuminated Earth Globe ──────────
  const globeHub = new THREE.Group();
  globeHub.position.set(0, 0, -0.8);
  group.add(globeHub);

  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(3.55, 3.85, 0.26, 40), darkMetalMat);
  baseRing.position.y = 0.13;
  baseRing.receiveShadow = true;
  globeHub.add(baseRing);

  const goldTrim1 = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.08, 12, 48), goldMat);
  goldTrim1.rotation.x = Math.PI / 2;
  goldTrim1.position.y = 0.26;
  globeHub.add(goldTrim1);

  const innerTier = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.75, 0.38, 36), darkMetalMat);
  innerTier.position.y = 0.45;
  globeHub.add(innerTier);

  const pedestalStem = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.05, 1.35, 24), goldMat);
  pedestalStem.position.y = 1.25;
  pedestalStem.castShadow = castShadow;
  globeHub.add(pedestalStem);

  const cradle = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.075, 12, 36), goldMat);
  cradle.position.y = 3.15;
  cradle.rotation.y = Math.PI / 4;
  globeHub.add(cradle);

  const { map: globeMap, emissiveMap: globeEm } = createGlobeTextures();
  globeMap.anisotropy = anisotropy;
  disposables.push(globeMap, globeEm);

  const globeMat = new THREE.MeshStandardMaterial({
    map: globeMap,
    emissiveMap: globeEm,
    emissive: new THREE.Color(0xfff0b5),
    emissiveIntensity: 1.05,
    metalness: 0.22,
    roughness: 0.38,
  });
  const globeMesh = new THREE.Mesh(new THREE.SphereGeometry(2.1, 36, 28), globeMat);
  globeMesh.position.y = 3.85;
  globeMesh.castShadow = castShadow;
  globeHub.add(globeMesh);

  // Subtle glowing atmospheric shell
  const atmoMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const atmoShell = new THREE.Mesh(new THREE.SphereGeometry(2.36, 28, 22), atmoMat);
  atmoShell.position.y = 3.85;
  globeHub.add(atmoShell);

  // Orbital rings + tiny satellite
  const orbitRing1 = new THREE.Group();
  orbitRing1.position.y = 3.85;
  orbitRing1.rotation.set(0.32, 0, -0.25);
  const ring1Mesh = new THREE.Mesh(new THREE.TorusGeometry(2.92, 0.032, 10, 64), goldMat);
  ring1Mesh.rotation.x = Math.PI / 2;
  orbitRing1.add(ring1Mesh);

  const sat = new THREE.Group();
  sat.position.set(2.92, 0, 0);
  const satCore = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.24), goldMat);
  sat.add(satCore);
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, metalness: 0.8, roughness: 0.2, emissive: 0x1d4ed8, emissiveIntensity: 0.5 });
  const panelL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.04, 0.18), panelMat);
  panelL.position.x = -0.44;
  const panelR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.04, 0.18), panelMat);
  panelR.position.x = 0.44;
  sat.add(panelL, panelR);
  orbitRing1.add(sat);
  globeHub.add(orbitRing1);

  const orbitRing2 = new THREE.Group();
  orbitRing2.position.y = 3.85;
  orbitRing2.rotation.set(-0.42, 0.6, 0.35);
  const ring2Mat = new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.55 });
  const ring2Mesh = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.022, 8, 64), ring2Mat);
  ring2Mesh.rotation.x = Math.PI / 2;
  orbitRing2.add(ring2Mesh);
  globeHub.add(orbitRing2);
  disposables.push(globeMat, atmoMat, panelMat, ring2Mat);

  // ── 2. West & East Skyscraper Districts ────────────────────────────────────
  const westCluster: Array<[number, number, number, number, number, number]> = [
    [-7.8, -3.8, 1.35, 1.35, 4.9, 0x38bdf8],
    [-6.2, -5.2, 1.05, 1.05, 3.6, 0xfde047],
    [-9.2, -1.8, 1.25, 1.15, 4.2, 0x34d399],
    [-7.2, -1.0, 1.1, 1.1, 3.1, 0xfb7185],
    [-8.6, 1.2, 1.2, 1.2, 3.7, 0x60a5fa],
    [-6.3, 1.8, 0.95, 0.95, 2.5, 0xfbbf24],
  ];
  for (const [x, z, w, d, h, beacon] of westCluster) {
    const t = buildSkyscraper(w, d, h, facadeMat, goldMat, glassTowerMat, beacon, castShadow);
    t.position.set(x, 0, z);
    group.add(t);
  }

  const eastCluster: Array<[number, number, number, number, number, number]> = [
    [7.8, -3.8, 1.4, 1.3, 5.2, 0xfde047],
    [6.1, -5.2, 1.1, 1.05, 3.8, 0x38bdf8],
    [9.2, -1.7, 1.2, 1.15, 4.0, 0x60a5fa],
    [7.2, -0.8, 1.05, 1.05, 2.9, 0x34d399],
    [8.8, 1.3, 1.15, 1.15, 3.5, 0xfb7185],
  ];
  for (const [x, z, w, d, h, beacon] of eastCluster) {
    const t = buildSkyscraper(w, d, h, facadeMat, goldMat, glassTowerMat, beacon, castShadow);
    t.position.set(x, 0, z);
    group.add(t);
  }

  // ── 3. Rising 3D Financial Bar Chart + Upward Gold Growth Arrow ────────────
  const chartGroup = new THREE.Group();
  chartGroup.position.set(5.4, 0, 4.2);
  const barHeights = [0.9, 1.55, 2.25, 3.05, 3.95];
  const barColors = [0x0ea5e9, 0x10b981, 0x22c55e, 0xeab308, 0xf59e0b];
  barHeights.forEach((h, idx) => {
    const mat = new THREE.MeshStandardMaterial({
      color: barColors[idx],
      emissive: barColors[idx],
      emissiveIntensity: 0.35,
      metalness: 0.45,
      roughness: 0.25,
    });
    disposables.push(mat);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.55, h, 0.55), mat);
    bar.position.set(idx * 0.78 - 1.56, h / 2, 0);
    bar.castShadow = castShadow;
    chartGroup.add(bar);
  });

  // Upward diagonal growth arrow
  const arrowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.85, 1.25, 0.4),
    new THREE.Vector3(-0.35, 2.35, 0.4),
    new THREE.Vector3(1.1, 3.65, 0.4),
    new THREE.Vector3(1.9, 4.55, 0.4),
  ]);
  const arrowTube = new THREE.Mesh(new THREE.TubeGeometry(arrowCurve, 20, 0.11, 8, false), goldMat);
  chartGroup.add(arrowTube);
  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.65, 12), goldMat);
  arrowHead.position.set(2.05, 4.78, 0.4);
  arrowHead.rotation.z = -0.72;
  chartGroup.add(arrowHead);
  group.add(chartGroup);

  // ── 4. Miniature Ascending Rocket near West-Rear ───────────────────────────
  const rocketGroup = new THREE.Group();
  rocketGroup.position.set(-4.7, 3.2, -5.0);
  rocketGroup.rotation.z = -0.26;
  const rBodyMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.5, roughness: 0.28 });
  const rAccentMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.4, roughness: 0.35 });
  const rBody = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 1.15, 14), rBodyMat);
  const rNose = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 14), rAccentMat);
  rNose.position.y = 0.82;
  rocketGroup.add(rBody, rNose);
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.28), rAccentMat);
    const ang = (i / 3) * Math.PI * 2;
    fin.position.set(Math.sin(ang) * 0.26, -0.45, Math.cos(ang) * 0.26);
    fin.rotation.y = ang;
    rocketGroup.add(fin);
  }
  const rFlameMat = new THREE.MeshBasicMaterial({ color: 0xfb923c });
  const rFlame = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.52, 10), rFlameMat);
  rFlame.rotation.x = Math.PI;
  rFlame.position.y = -0.8;
  rocketGroup.add(rFlame);
  group.add(rocketGroup);
  disposables.push(rBodyMat, rAccentMat, rFlameMat);

  // ── 5. Three Composite Luxury Cars Parked on Boulevard ───────────────────────
  const car1 = buildLuxuryCar(0xe11d48, goldMat);
  car1.position.set(-4.9, 0, 4.4);
  car1.rotation.y = 0.38;
  const car2 = buildLuxuryCar(0x2563eb, goldMat);
  car2.position.set(-3.3, 0, 6.2);
  car2.rotation.y = 0.08;
  const car3 = buildLuxuryCar(0xeab308, goldMat);
  car3.position.set(2.4, 0, 6.4);
  car3.rotation.y = -0.18;
  group.add(car1, car2, car3);

  // ── 6. Forward-Facing Gold-Framed "THIS IS BUSINESS" 3D Title Plaque ───────
  const bannerTex = createTitleBannerTexture(anisotropy);
  const bannerFrame = new THREE.Group();
  bannerFrame.position.set(0, 1.35, 4.15);
  bannerFrame.rotation.x = -0.34;

  const plaqueBack = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.65, 0.22), goldMat);
  plaqueBack.castShadow = castShadow;
  bannerFrame.add(plaqueBack);

  const plaqueFaceMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissiveMap: bannerTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.45,
    metalness: 0.2,
    roughness: 0.3,
  });
  const plaqueFace = new THREE.Mesh(new THREE.PlaneGeometry(6.95, 1.48), plaqueFaceMat);
  plaqueFace.position.z = 0.12;
  bannerFrame.add(plaqueFace);

  // Support struts grounding plaque cleanly into plaza
  for (const sx of [-2.4, 2.4]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 1.5, 10), goldMat);
    strut.position.set(sx, -0.95, -0.1);
    strut.rotation.x = 0.34;
    bannerFrame.add(strut);
  }
  group.add(bannerFrame);
  disposables.push(bannerTex, plaqueFaceMat);

  // ── 7. Soft Floating Golden / Cyan Ambient Particles ───────────────────────
  const particleCount = 68;
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);
  const baseY = new Float32Array(particleCount);
  const speeds = new Float32Array(particleCount);
  const palette = [new THREE.Color(0xfde047), new THREE.Color(0x60a5fa), new THREE.Color(0x34d399)];

  for (let i = 0; i < particleCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = 2.0 + Math.random() * 8.6;
    positions[i * 3] = Math.cos(angle) * rad;
    const y = 0.8 + Math.random() * 6.5;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(angle) * rad;
    baseY[i] = y;
    speeds[i] = 0.4 + Math.random() * 0.9;
    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const pTex = createSoftParticleTexture();
  const pMat = new THREE.PointsMaterial({
    size: 0.42,
    map: pTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const particles = new THREE.Points(pGeo, pMat);
  group.add(particles);
  disposables.push(pGeo, pTex, pMat);

  const setTheme = (theme: AppTheme) => {
    if (theme === 'light') {
      darkMetalMat.color.setHex(0x1e3a8a);
      facadeMat.emissiveIntensity = 0.35;
      pMat.opacity = 0.42;
      atmoMat.opacity = 0.1;
    } else {
      darkMetalMat.color.setHex(0x0f2144);
      facadeMat.emissiveIntensity = 0.75;
      pMat.opacity = 0.75;
      atmoMat.opacity = 0.15;
    }
  };
  setTheme(initialTheme);

  const update = (elapsed: number, delta: number, reducedMotion: boolean) => {
    if (reducedMotion) return;
    globeMesh.rotation.y += delta * 0.28;
    orbitRing1.rotation.y += delta * 0.65;
    orbitRing2.rotation.y -= delta * 0.42;
    rocketGroup.position.y = 3.2 + Math.sin(elapsed * 1.4) * 0.35;
    rFlame.scale.y = 0.85 + Math.sin(elapsed * 18) * 0.22;

    const attr = pGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < particleCount; i++) {
      attr.setY(i, baseY[i] + Math.sin(elapsed * speeds[i] + i) * 0.55);
    }
    attr.needsUpdate = true;
  };

  const dispose = () => {
    group.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) {
        (obj as THREE.Mesh).geometry.dispose();
      }
      const m = (obj as THREE.Mesh).material;
      if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
      else if (m) m.dispose();
    });
    disposables.forEach((d) => d.dispose());
  };

  return { group, update, setTheme, dispose };
}
