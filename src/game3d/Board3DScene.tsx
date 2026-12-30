/**
 * Real-time interactive Three.js 48-Space THIS IS BUSINESS 3D Board.
 *
 * Key engineering guarantees:
 *  - Isolated WebGL canvas mounted once via ref (zero React re-renders recreating context)
 *  - Software-WebGL auto-detection (caps DPR to 1, disables AA/shadows, afterDraw pacing)
 *  - Studio RoomEnvironment via PMREMGenerator with glare-free balanced PBR exposure
 *  - Raised, embossed 3D authentic logo medallions on ALL 37 company tiles
 *  - Event-driven Dynamic Logo Spotlight (enlarge + lift + colored glow + dim neighbors + smooth camera focus/restore)
 *  - Silky damped OrbitControls with horizontal board-plane panning, clamped bounds, smooth zoom buttons, & touch gestures
 *  - Smooth clockwise token hop arcs with tactile landing bounce/settle
 *  - Zero per-frame GC allocations & zero backdrop-filter over active WebGL canvas
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AUTHORITATIVE_BOARD_SPACES } from '../shared/catalog.ts';
import type { GameRecord, Player } from '../shared/types.ts';
import type { AppTheme } from '../components/ui.tsx';
import {
  BOARD_DIMENSIONS,
  DEFAULT_CAMERA_POSE,
  getCameraFocusForSpace,
  getClockwisePath,
  getSpaceTransform3D,
  getTokenOffset3D,
} from './boardMath.ts';
import { createCenterEmpire } from './centerEmpire.ts';
import {
  buildAllTileTextures,
  createBrushedGoldRoughness,
  createCenterPlazaTexture,
  createDieFaceTexture,
  createLogoMedallionTexture,
  createTokenCapTexture,
  getSpaceAccent,
  refreshLogoMedallionTexture,
  refreshTileTexture,
} from './proceduralTextures.ts';
import { getCompanyAsset, onBoardAssetsReady, preloadBoardAssets } from './assetRegistry.ts';
import { createSpaceUniverse, type SpaceQualityMode } from './spaceUniverse.ts';
import { soundEngine } from './soundEngine.ts';

// Reusable module-scope math helpers (zero GC inside animation loop)
const _v3A = new THREE.Vector3();
const _v3B = new THREE.Vector3();
const _cWhite = new THREE.Color(1, 1, 1);
const _cDim = new THREE.Color(0.46, 0.5, 0.58);
const _cBright = new THREE.Color(1.08, 1.06, 1.02);

export interface Board3DHandle {
  resetCamera: () => void;
  focusSpace: (spaceNumber: number) => void;
  focusActivePlayer: () => void;
  zoomStep: (factor: number) => void;
  triggerDiceTumble: (die1: number, die2: number, durationMs?: number) => void;
  animateTokenMove: (
    playerId: string,
    fromSpace: number,
    toSpace: number,
    onStep?: (space: number) => void,
    onComplete?: () => void
  ) => void;
}

export interface Board3DSceneProps {
  game: GameRecord;
  theme: AppTheme;
  reducedMotion: boolean;
  spaceQuality?: SpaceQualityMode;
  selectedSpace: number;
  /** Non-null strictly during an actual game landing event spotlight. */
  spotlightSpace: number | null;
  activePlayerId: string | null;
  onSelectSpace: (spaceNumber: number) => void;
}

/** Map die face value (1..6) to BoxGeometry face rotation bringing +Z/+Y face up cleanly toward camera. */
function getDieTargetEuler(value: number): THREE.Euler {
  switch (Math.min(6, Math.max(1, Math.trunc(value)))) {
    case 1: return new THREE.Euler(0, 0, 0);
    case 6: return new THREE.Euler(Math.PI, 0, 0);
    case 2: return new THREE.Euler(-Math.PI / 2, 0, 0);
    case 5: return new THREE.Euler(Math.PI / 2, 0, 0);
    case 3: return new THREE.Euler(0, 0, Math.PI / 2);
    case 4: return new THREE.Euler(0, 0, -Math.PI / 2);
    default: return new THREE.Euler(0, 0, 0);
  }
}

function buildPlayerTokenGroup(player: Player): {
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  capTex: THREE.CanvasTexture;
} {
  const group = new THREE.Group();
  const baseColor = new THREE.Color(player.color || '#2563eb');

  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.44, 0.09),
    new THREE.Vector2(0.34, 0.2),
    new THREE.Vector2(0.28, 0.42),
    new THREE.Vector2(0.35, 0.56),
    new THREE.Vector2(0.37, 0.72),
    new THREE.Vector2(0.0, 0.72),
  ];
  const latheGeo = new THREE.LatheGeometry(pts, 24);
  const enamelMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    metalness: 0.48,
    roughness: 0.22,
    emissive: baseColor,
    emissiveIntensity: 0.22,
  });
  const body = new THREE.Mesh(latheGeo, enamelMat);
  group.add(body);

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xfbbf24,
    emissiveIntensity: 0.28,
    metalness: 0.88,
    roughness: 0.2,
  });
  const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.048, 10, 28), ringMat);
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.05;
  group.add(footRing);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.036, 8, 22), ringMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.46;
  group.add(collar);

  const capTex = createTokenCapTexture(player.avatarInitials || player.name.slice(0, 2), player.color || '#2563eb');
  const capMat = new THREE.MeshStandardMaterial({
    map: capTex,
    roughness: 0.25,
    metalness: 0.3,
  });
  const cap = new THREE.Mesh(new THREE.CircleGeometry(0.35, 24), capMat);
  cap.rotation.x = -Math.PI / 2;
  cap.position.y = 0.73;
  group.add(cap);

  return { group, ringMat, capTex };
}

function buildDieMesh(goldAccent: boolean): { mesh: THREE.Mesh; textures: THREE.CanvasTexture[] } {
  const faceValues = [3, 4, 1, 6, 2, 5];
  const textures = faceValues.map((v) => createDieFaceTexture(v, goldAccent));
  const materials = textures.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        metalness: goldAccent ? 0.35 : 0.14,
        roughness: 0.28,
      })
  );
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.12, 1.12), materials);
  return { mesh, textures };
}

interface HopAnimation {
  playerId: string;
  path: number[];
  stepIndex: number;
  stepStartTime: number;
  stepDurationSec: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  onStep?: (space: number) => void;
  onComplete?: () => void;
}

interface SceneRefs {
  setTheme: (theme: AppTheme) => void;
  setQuality: (quality: SpaceQualityMode) => void;
  syncGame: (game: GameRecord, activePlayerId: string | null, selectedSpace: number) => void;
  setSpotlight: (spaceNumber: number | null) => void;
  flyTo: (pos: [number, number, number], target: [number, number, number]) => void;
  zoomStep: (factor: number) => void;
  triggerDiceTumble: (d1: number, d2: number, durationMs: number) => void;
  startMove: (
    playerId: string,
    fromSpace: number,
    toSpace: number,
    onStep?: (space: number) => void,
    onComplete?: () => void
  ) => void;
}

export const Board3DScene = forwardRef<Board3DHandle, Board3DSceneProps>(function Board3DScene(
  { game, theme, reducedMotion, spaceQuality = 'high', selectedSpace, spotlightSpace, activePlayerId, onSelectSpace },
  ref
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  const sceneApiRef = useRef<SceneRefs | null>(null);
  const onSelectSpaceRef = useRef(onSelectSpace);
  const reducedMotionRef = useRef(reducedMotion);
  const spaceQualityRef = useRef<SpaceQualityMode>(spaceQuality);
  const gameRef = useRef(game);
  const activePlayerIdRef = useRef(activePlayerId);
  const selectedSpaceRef = useRef(selectedSpace);
  const spotlightSpaceRef = useRef<number | null>(spotlightSpace);

  useEffect(() => {
    onSelectSpaceRef.current = onSelectSpace;
  }, [onSelectSpace]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    spaceQualityRef.current = spaceQuality;
    sceneApiRef.current?.setQuality(spaceQuality);
  }, [spaceQuality]);

  useEffect(() => {
    gameRef.current = game;
    activePlayerIdRef.current = activePlayerId;
    selectedSpaceRef.current = selectedSpace;
    sceneApiRef.current?.syncGame(game, activePlayerId, selectedSpace);
  }, [game, activePlayerId, selectedSpace]);

  useEffect(() => {
    spotlightSpaceRef.current = spotlightSpace;
    sceneApiRef.current?.setSpotlight(spotlightSpace);
  }, [spotlightSpace]);

  useEffect(() => {
    sceneApiRef.current?.setTheme(theme);
  }, [theme]);

  useImperativeHandle(ref, () => ({
    resetCamera: () => {
      sceneApiRef.current?.flyTo(DEFAULT_CAMERA_POSE.pos, DEFAULT_CAMERA_POSE.target);
    },
    focusSpace: (spaceNumber: number) => {
      const pose = getCameraFocusForSpace(spaceNumber);
      sceneApiRef.current?.flyTo(pose.pos, pose.target);
    },
    focusActivePlayer: () => {
      const g = gameRef.current;
      const ap = g.players.find((p) => p.id === activePlayerIdRef.current && p.status === 'ACTIVE');
      if (ap) {
        const pose = getCameraFocusForSpace(ap.position);
        sceneApiRef.current?.flyTo(pose.pos, pose.target);
      } else {
        sceneApiRef.current?.flyTo(DEFAULT_CAMERA_POSE.pos, DEFAULT_CAMERA_POSE.target);
      }
    },
    zoomStep: (factor: number) => {
      sceneApiRef.current?.zoomStep(factor);
    },
    triggerDiceTumble: (d1: number, d2: number, durationMs = 760) => {
      sceneApiRef.current?.triggerDiceTumble(d1, d2, durationMs);
    },
    animateTokenMove: (playerId, fromSpace, toSpace, onStep, onComplete) => {
      sceneApiRef.current?.startMove(playerId, fromSpace, toSpace, onStep, onComplete);
    },
  }));

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl =
        probeCanvas.getContext('webgl2') ||
        probeCanvas.getContext('webgl') ||
        probeCanvas.getContext('experimental-webgl');
      if (!probeGl) {
        setWebglError(true);
        return;
      }
      const glProbe = probeGl as WebGLRenderingContext;
      const dbg = glProbe.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg
        ? String(glProbe.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
        : String(glProbe.getParameter(glProbe.RENDERER) || '');
      const isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen|subzero/i.test(rendererStr);

      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(container.clientWidth || 800, container.clientHeight || 560);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      // Balanced exposure keeps colors vivid & rich without harsh white glare
      renderer.toneMappingExposure = 1.0;
      renderer.shadowMap.enabled = !isSoftwareGl;
      if (!isSoftwareGl) {
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      }

      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.touchAction = 'none';

      const onContextLost = (e: Event) => {
        e.preventDefault();
        setWebglError(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost);

      const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());

      // Scene, Camera & Studio Environment
      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const envRT = pmrem.fromScene(roomEnv, 0.045);
      scene.environment = envRT.texture;
      roomEnv.dispose();
      pmrem.dispose();

      const camera = new THREE.PerspectiveCamera(
        40,
        (container.clientWidth || 800) / Math.max(1, container.clientHeight || 560),
        0.5,
        520
      );
      camera.position.set(...DEFAULT_CAMERA_POSE.pos);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.target.set(...DEFAULT_CAMERA_POSE.target);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.055;
      controls.enablePan = true;
      controls.screenSpacePanning = false; // horizontal pan along board plane
      controls.panSpeed = 0.85;
      controls.rotateSpeed = 0.72;
      controls.zoomSpeed = 0.85;
      controls.minDistance = 6.2;
      controls.maxDistance = 58;
      controls.maxPolarAngle = Math.PI / 2 - 0.1;
      controls.minPolarAngle = 0.18;
      controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
      controls.update();

      // Balanced studio 3-point warm/cool lighting rig (vivid colors, zero glare)
      const hemi = new THREE.HemisphereLight(0xc2dcff, 0x162244, 0.82);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.38);
      keyLight.position.set(18, 30, 16);
      keyLight.castShadow = !isSoftwareGl;
      if (!isSoftwareGl) {
        keyLight.shadow.mapSize.set(2048, 2048);
        keyLight.shadow.camera.near = 5;
        keyLight.shadow.camera.far = 75;
        const d = 22;
        keyLight.shadow.camera.left = -d;
        keyLight.shadow.camera.right = d;
        keyLight.shadow.camera.top = d;
        keyLight.shadow.camera.bottom = -d;
        keyLight.shadow.bias = -0.0005;
        keyLight.shadow.normalBias = 0.02;
      }
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.78);
      rimLight.position.set(-22, 16, -20);
      scene.add(rimLight);

      const warmAccent = new THREE.DirectionalLight(0xfbbf24, 0.28);
      warmAccent.position.set(20, 10, -22);
      scene.add(warmAccent);

      const centerGlow = new THREE.PointLight(0x38bdf8, 11, 24, 1.5);
      centerGlow.position.set(0, 5.2, -0.5);
      scene.add(centerGlow);

      // ── Floating Board Root (all board parts move together in lockstep) ────
      const boardRoot = new THREE.Group();
      scene.add(boardRoot);

      // Dedicated spotlight light hovering above whichever space is actively spotlighted
      const spotPoint = new THREE.PointLight(0xfde047, 0, 12, 1.6);
      spotPoint.position.set(0, 4, 0);
      boardRoot.add(spotPoint);

      // ── Outer Space Universe Galaxy Background & Floating Board Glow ───────
      const boardW = BOARD_DIMENSIONS.outerHalfX * 2;
      const boardD = BOARD_DIMENSIONS.outerHalfZ * 2;
      const effectiveInitialQuality: SpaceQualityMode = isSoftwareGl
        ? 'simplified'
        : spaceQualityRef.current;

      const spaceUniverse = createSpaceUniverse({
        anisotropy: maxAniso,
        pixelRatio: renderer.getPixelRatio(),
        boardW,
        boardD,
        initialTheme: theme,
        initialQuality: effectiveInitialQuality,
      });
      scene.add(spaceUniverse.group);
      boardRoot.add(spaceUniverse.boardFloatFxGroup);

      // ── Board Plinth & Metallic Gold Bezel ─────────────────────────────────
      const goldRoughTex = createBrushedGoldRoughness();
      const goldFrameMat = new THREE.MeshStandardMaterial({
        color: 0xe6c068,
        metalness: 0.92,
        roughness: 0.22,
        roughnessMap: goldRoughTex,
        envMapIntensity: 1.2,
      });
      const plinthMat = new THREE.MeshStandardMaterial({
        color: 0x061433,
        metalness: 0.55,
        roughness: 0.32,
      });

      const plinth = new THREE.Mesh(new THREE.BoxGeometry(boardW, 1.15, boardD), plinthMat);
      plinth.position.y = -0.575;
      plinth.receiveShadow = true;
      boardRoot.add(plinth);

      // Subtle glowing outer neon channel around floating board rim
      const neonChannelMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.58,
      });
      const addTrimBar = (w: number, d: number, x: number, z: number, y = 0.1, mat: THREE.Material = goldFrameMat, h = 0.28) => {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        bar.position.set(x, y, z);
        boardRoot.add(bar);
      };
      // Outer metallic gold molding
      addTrimBar(boardW + 0.16, 0.28, 0, -boardD / 2);
      addTrimBar(boardW + 0.16, 0.28, 0, boardD / 2);
      addTrimBar(0.28, boardD + 0.16, -boardW / 2, 0);
      addTrimBar(0.28, boardD + 0.16, boardW / 2, 0);
      // Thin glowing electric-cyan outer edge strip
      addTrimBar(boardW + 0.36, 0.1, 0, -boardD / 2 - 0.17, -0.02, neonChannelMat, 0.12);
      addTrimBar(boardW + 0.36, 0.1, 0, boardD / 2 + 0.17, -0.02, neonChannelMat, 0.12);
      addTrimBar(0.1, boardD + 0.36, -boardW / 2 - 0.17, 0, -0.02, neonChannelMat, 0.12);
      addTrimBar(0.1, boardD + 0.36, boardW / 2 + 0.17, 0, -0.02, neonChannelMat, 0.12);

      // Inner courtyard bezel border
      const innerW = BOARD_DIMENSIONS.innerHalfX * 2;
      const innerD = BOARD_DIMENSIONS.innerHalfZ * 2;
      addTrimBar(innerW + 0.3, 0.2, 0, -innerD / 2);
      addTrimBar(innerW + 0.3, 0.2, 0, innerD / 2);
      addTrimBar(0.2, innerD + 0.3, -innerW / 2, 0);
      addTrimBar(0.2, innerD + 0.3, innerW / 2, 0);

      // Corner gold medallions
      for (const cx of [-boardW / 2, boardW / 2]) {
        for (const cz of [-boardD / 2, boardD / 2]) {
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.44, 18), goldFrameMat);
          cap.position.set(cx, 0.16, cz);
          boardRoot.add(cap);
        }
      }

      // Center courtyard enameled plaza surface
      let plazaTex = createCenterPlazaTexture(maxAniso, theme);
      const plazaMat = new THREE.MeshStandardMaterial({
        map: plazaTex,
        metalness: 0.18,
        roughness: 0.42,
        envMapIntensity: 0.55,
      });
      const plazaMesh = new THREE.Mesh(new THREE.PlaneGeometry(innerW, innerD), plazaMat);
      plazaMesh.rotation.x = -Math.PI / 2;
      plazaMesh.position.y = 0.02;
      plazaMesh.receiveShadow = true;
      boardRoot.add(plazaMesh);

      // ── Center 3D Global Business Empire ───────────────────────────────────
      const empire = createCenterEmpire(maxAniso, theme, !isSoftwareGl);
      empire.group.position.y = 0.02;
      boardRoot.add(empire.group);

      // ── 48 Rich 3D Tiles + Raised Logo Medallions + Spotlight Rings ────────
      interface TileEntry {
        spaceNumber: number;
        isProperty: boolean;
        baseAccentHex: number;
        baseEmissive: number;
        topMat: THREE.MeshStandardMaterial;
        topTex: THREE.CanvasTexture;
        rimMat: THREE.MeshStandardMaterial;
        glowRingMat: THREE.MeshBasicMaterial;
        glowRing: THREE.Mesh;
        ownerRingMat: THREE.MeshStandardMaterial;
        ownerRing: THREE.Mesh;
        medallionGroup: THREE.Group | null;
        medallionTex: THREE.CanvasTexture | null;
        medallionHaloMat: THREE.MeshBasicMaterial | null;
        medallionBaseY: number;
        upgradeGroup: THREE.Group;
        hitbox: THREE.Mesh;
      }

      const tiles = new Map<number, TileEntry>();
      const hitboxes: THREE.Mesh[] = [];
      let tileTextures = buildAllTileTextures(maxAniso, theme, false);
      const flashDecay = new Map<number, number>();

      for (const space of AUTHORITATIVE_BOARD_SPACES) {
        const tf = getSpaceTransform3D(space.spaceNumber);
        const accent = getSpaceAccent(space);
        const accentColor = new THREE.Color(accent.glow);
        const baseEmissive = space.type === 'PROPERTY' ? 0.14 : 0.28;

        const baseMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(accent.barDark),
          metalness: 0.45,
          roughness: 0.34,
          emissive: new THREE.Color(accent.bar),
          emissiveIntensity: baseEmissive,
        });
        const topTex = tileTextures[space.spaceNumber];
        const topMat = new THREE.MeshStandardMaterial({
          map: topTex,
          // Slightly rougher matte-satin face eliminates harsh white specular washout
          metalness: 0.06,
          roughness: 0.42,
          envMapIntensity: 0.42,
        });

        const tileMesh = new THREE.Mesh(
          new THREE.BoxGeometry(tf.width, BOARD_DIMENSIONS.tileHeight, tf.depth),
          [baseMat, baseMat, topMat, baseMat, baseMat, baseMat]
        );
        tileMesh.position.set(tf.x, BOARD_DIMENSIONS.tileHeight / 2, tf.z);
        tileMesh.castShadow = !isSoftwareGl;
        tileMesh.receiveShadow = true;
        boardRoot.add(tileMesh);

        // Selection / hover / hop / spotlight glowing border frame
        const glowRingMat = new THREE.MeshBasicMaterial({
          color: accentColor.getHex(),
          transparent: true,
          opacity: 0,
        });
        const glowRing = new THREE.Mesh(
          new THREE.BoxGeometry(tf.width + 0.14, 0.09, tf.depth + 0.14),
          glowRingMat
        );
        glowRing.position.set(tf.x, BOARD_DIMENSIONS.tileHeight - 0.015, tf.z);
        boardRoot.add(glowRing);

        // Ownership color collar ring
        const ownerRingMat = new THREE.MeshStandardMaterial({
          color: 0x3b82f6,
          emissive: 0x3b82f6,
          emissiveIntensity: 0.65,
          metalness: 0.65,
          roughness: 0.25,
        });
        const ownerRing = new THREE.Mesh(
          new THREE.BoxGeometry(tf.width + 0.07, 0.08, tf.depth + 0.07),
          ownerRingMat
        );
        ownerRing.position.set(tf.x, BOARD_DIMENSIONS.tileHeight - 0.1, tf.z);
        ownerRing.visible = false;
        boardRoot.add(ownerRing);

        // Raised / Embossed 3D Authentic Logo Medallion for every company tile
        let medallionGroup: THREE.Group | null = null;
        let medallionTex: THREE.CanvasTexture | null = null;
        let medallionHaloMat: THREE.MeshBasicMaterial | null = null;
        const medallionBaseY = BOARD_DIMENSIONS.tileTopY + 0.028;

        if (space.type === 'PROPERTY') {
          const medW = tf.width * 0.86;
          const medD = tf.depth * 0.31;
          const medZOffset = -tf.depth * 0.112; // aligns precisely over canvas tray (y = 58..140 of 256)

          medallionGroup = new THREE.Group();
          medallionGroup.position.set(tf.x, medallionBaseY, tf.z + medZOffset);

          medallionTex = createLogoMedallionTexture(space, maxAniso);
          const medTopMat = new THREE.MeshStandardMaterial({
            map: medallionTex,
            metalness: 0.05,
            roughness: 0.34,
            envMapIntensity: 0.38,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          });
          const medRimMat = new THREE.MeshStandardMaterial({
            color: getCompanyAsset(space.name)?.plateTone === 'obsidian' ? accentColor.getHex() : 0xe6c068,
            metalness: 0.86,
            roughness: 0.24,
            emissive: accentColor,
            emissiveIntensity: 0.18,
          });

          const medSlab = new THREE.Mesh(
            new THREE.BoxGeometry(medW, 0.052, medD),
            [medRimMat, medRimMat, medTopMat, medRimMat, medRimMat, medRimMat]
          );
          medSlab.castShadow = !isSoftwareGl;
          medallionGroup.add(medSlab);

          // Illuminated colored halo backing ring (flares beautifully on landing spotlight!)
          medallionHaloMat = new THREE.MeshBasicMaterial({
            color: accentColor,
            transparent: true,
            opacity: 0.22,
          });
          const medHalo = new THREE.Mesh(
            new THREE.BoxGeometry(medW + 0.1, 0.022, medD + 0.1),
            medallionHaloMat
          );
          medHalo.position.y = -0.02;
          medallionGroup.add(medHalo);

          boardRoot.add(medallionGroup);
        }

        // 3D Upgrade expansion bars placed cleanly at the inward edge
        const upgradeGroup = new THREE.Group();
        upgradeGroup.position.set(
          tf.x + tf.inwardX * (tf.isCorner ? 0.82 : 0.78),
          BOARD_DIMENSIONS.tileHeight,
          tf.z + tf.inwardZ * (tf.isCorner ? 0.82 : 0.78)
        );
        boardRoot.add(upgradeGroup);

        // Invisible raycast hitbox on layer 1
        const hitbox = new THREE.Mesh(
          new THREE.BoxGeometry(tf.width, BOARD_DIMENSIONS.tileHeight + 0.18, tf.depth),
          new THREE.MeshBasicMaterial({ visible: false })
        );
        hitbox.position.set(tf.x, BOARD_DIMENSIONS.tileHeight / 2, tf.z);
        hitbox.layers.set(1);
        hitbox.userData.spaceNumber = space.spaceNumber;
        boardRoot.add(hitbox);
        hitboxes.push(hitbox);

        tiles.set(space.spaceNumber, {
          spaceNumber: space.spaceNumber,
          isProperty: space.type === 'PROPERTY',
          baseAccentHex: accentColor.getHex(),
          baseEmissive,
          topMat,
          topTex,
          rimMat: baseMat,
          glowRingMat,
          glowRing,
          ownerRingMat,
          ownerRing,
          medallionGroup,
          medallionTex,
          medallionHaloMat,
          medallionBaseY,
          upgradeGroup,
          hitbox,
        });
      }

      // ── 3D Physical Dice Pair Floating Above Front Plaza ───────────────────
      const die1Obj = buildDieMesh(false);
      const die2Obj = buildDieMesh(true);
      die1Obj.mesh.position.set(-0.95, 2.55, 6.2);
      die2Obj.mesh.position.set(0.95, 2.55, 6.2);
      die1Obj.mesh.visible = false;
      die2Obj.mesh.visible = false;
      boardRoot.add(die1Obj.mesh, die2Obj.mesh);

      let diceState: {
        active: boolean;
        startTime: number;
        durationSec: number;
        endTime: number;
        target1: THREE.Euler;
        target2: THREE.Euler;
      } | null = null;

      // ── Player Tokens Management (with tactile landing bounce!) ────────────
      interface TokenEntry {
        playerId: string;
        group: THREE.Group;
        ringMat: THREE.MeshStandardMaterial;
        capTex: THREE.CanvasTexture;
        color: string;
        initials: string;
        currentSpace: number;
        baseScale: number;
        settleTime: number; // elapsed seconds remaining for bounce/squash settle
      }
      const tokens = new Map<string, TokenEntry>();
      let activeHop: HopAnimation | null = null;

      const getSlotWorldPos = (spaceNum: number, slotIdx: number, total: number, out: THREE.Vector3): THREE.Vector3 => {
        const tf = getSpaceTransform3D(spaceNum);
        const spaceMeta = AUTHORITATIVE_BOARD_SPACES[spaceNum - 1];
        const { dx, dz } = getTokenOffset3D(slotIdx, total);
        // On company tiles, nudge single/standing tokens gently toward lower-corner bezel so raised logos stay unobstructed
        const nudgeZ = spaceMeta?.type === 'PROPERTY' && total <= 2 ? 0.52 : 0;
        const nudgeX = spaceMeta?.type === 'PROPERTY' && total === 1 ? 0.54 : 0;
        return out.set(
          tf.x + dx + nudgeX,
          BOARD_DIMENSIONS.tileTopY + 0.02,
          tf.z + dz + nudgeZ
        );
      };

      const layoutStaticTokens = () => {
        const g = gameRef.current;
        const active = g.players.filter((p) => p.status === 'ACTIVE');
        const bySpace = new Map<number, Player[]>();
        for (const p of active) {
          if (activeHop && activeHop.playerId === p.id) continue;
          const pos = tokens.get(p.id)?.currentSpace ?? p.position;
          const arr = bySpace.get(pos) ?? [];
          arr.push(p);
          bySpace.set(pos, arr);
        }
        for (const [spaceNum, list] of bySpace.entries()) {
          list.forEach((p, idx) => {
            const entry = tokens.get(p.id);
            if (!entry) return;
            getSlotWorldPos(spaceNum, idx, list.length, entry.group.position);
          });
        }
      };

      // Preload all 37 authentic logos & 9 official flags, then repaint tiles + raised medallions in-place
      let activeThemeForTiles: AppTheme = theme;
      const repaintAllAuthenticTiles = () => {
        for (const space of AUTHORITATIVE_BOARD_SPACES) {
          const entry = tiles.get(space.spaceNumber);
          if (entry) {
            refreshTileTexture(entry.topTex, space, activeThemeForTiles, false);
            if (entry.medallionTex) {
              refreshLogoMedallionTexture(entry.medallionTex, space);
            }
          }
        }
      };
      void preloadBoardAssets();
      const unsubAssets = onBoardAssetsReady(repaintAllAuthenticTiles);

      const applyThemeToScene = (nextTheme: AppTheme) => {
        activeThemeForTiles = nextTheme;
        scene.fog = null;
        if (nextTheme === 'light') {
          scene.background = new THREE.Color(0x0b1c42);
          plinthMat.color.setHex(0x1e3a8a);
          hemi.color.setHex(0xe0edff);
          hemi.groundColor.setHex(0x2d4a8e);
          hemi.intensity = 0.9;
          renderer.toneMappingExposure = 1.02;
        } else {
          scene.background = new THREE.Color(0x020617);
          plinthMat.color.setHex(0x061433);
          hemi.color.setHex(0xc2dcff);
          hemi.groundColor.setHex(0x162244);
          hemi.intensity = 0.84;
          renderer.toneMappingExposure = 1.0;
        }
        empire.setTheme(nextTheme);
        spaceUniverse.setTheme(nextTheme);

        const nextPlaza = createCenterPlazaTexture(maxAniso, nextTheme);
        plazaMat.map = nextPlaza;
        plazaMat.needsUpdate = true;
        plazaTex.dispose();
        plazaTex = nextPlaza;

        const nextTiles = buildAllTileTextures(maxAniso, nextTheme, false);
        for (const [num, entry] of tiles.entries()) {
          entry.topMat.map = nextTiles[num];
          entry.topMat.needsUpdate = true;
          entry.topTex.dispose();
          entry.topTex = nextTiles[num];
        }
        tileTextures = nextTiles;
      };

      // Initial outer-space theme background (fog disabled so distant galaxy & logo stay crisp)
      scene.fog = null;
      if (theme === 'light') {
        scene.background = new THREE.Color(0x0b1c42);
        plinthMat.color.setHex(0x1e3a8a);
        hemi.intensity = 0.9;
        renderer.toneMappingExposure = 1.02;
      } else {
        scene.background = new THREE.Color(0x020617);
      }

      // Sync game state (tokens, ownership rings, upgrade mini-towers)
      const syncGame = (g: GameRecord, actPlayerId: string | null, selSpace: number) => {
        const activeList = g.players.filter((p) => p.status === 'ACTIVE');
        const activeIds = new Set(activeList.map((p) => p.id));

        for (const [id, entry] of tokens.entries()) {
          if (!activeIds.has(id)) {
            boardRoot.remove(entry.group);
            entry.group.traverse((o) => {
              if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
              const mat = (o as THREE.Mesh).material;
              if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
              else if (mat) mat.dispose();
            });
            entry.capTex.dispose();
            tokens.delete(id);
          }
        }

        for (const p of activeList) {
          let entry = tokens.get(p.id);
          if (entry && (entry.color !== p.color || entry.initials !== p.avatarInitials)) {
            boardRoot.remove(entry.group);
            entry.capTex.dispose();
            tokens.delete(p.id);
            entry = undefined;
          }
          if (!entry) {
            const built = buildPlayerTokenGroup(p);
            entry = {
              playerId: p.id,
              group: built.group,
              ringMat: built.ringMat,
              capTex: built.capTex,
              color: p.color,
              initials: p.avatarInitials,
              currentSpace: p.position,
              baseScale: 1.0,
              settleTime: 0,
            };
            boardRoot.add(entry.group);
            tokens.set(p.id, entry);
          }
          if (!activeHop || activeHop.playerId !== p.id) {
            entry.currentSpace = p.position;
          }
          const isActive = p.id === actPlayerId;
          entry.ringMat.emissiveIntensity = isActive ? 1.15 : 0.2;
          entry.baseScale = isActive ? 1.08 : 0.94;
          if (entry.settleTime <= 0) {
            entry.group.scale.setScalar(entry.baseScale);
          }
        }

        layoutStaticTokens();

        for (const prop of g.properties) {
          const tile = tiles.get(prop.spaceNumber);
          if (!tile) continue;
          const owner = prop.ownerPlayerId ? g.players.find((pl) => pl.id === prop.ownerPlayerId) : null;
          if (owner) {
            tile.ownerRing.visible = true;
            tile.ownerRingMat.color.set(owner.color);
            tile.ownerRingMat.emissive.set(owner.color);
          } else {
            tile.ownerRing.visible = false;
          }

          if (tile.upgradeGroup.children.length !== prop.upgradeLevel) {
            while (tile.upgradeGroup.children.length > 0) {
              const child = tile.upgradeGroup.children.pop()!;
              if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
              const m = (child as THREE.Mesh).material;
              if (m && !Array.isArray(m)) m.dispose();
            }
            const lvl = Math.min(5, Math.max(0, prop.upgradeLevel));
            for (let i = 0; i < lvl; i++) {
              const isMax = lvl === 5;
              const barMat = new THREE.MeshStandardMaterial({
                color: isMax ? 0xfacc15 : 0x34d399,
                emissive: isMax ? 0xca8a04 : 0x059669,
                emissiveIntensity: 0.45,
                metalness: 0.55,
                roughness: 0.22,
              });
              const h = 0.2 + i * 0.08;
              const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.15, h, 0.15), barMat);
              pillar.position.set((i - (lvl - 1) / 2) * 0.2, h / 2, 0);
              tile.upgradeGroup.add(pillar);
            }
          }
        }

        selectedSpaceRef.current = selSpace;
      };

      syncGame(gameRef.current, activePlayerIdRef.current, selectedSpaceRef.current);

      // ── Smooth Camera Flights, Damped Zoom & Spotlight Memory ──────────────
      let camGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
      let zoomGoalDist: number | null = null;
      let preSpotlightPose: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
      let lastSpotlightSpace: number | null = null;

      const cancelCamGoal = () => {
        camGoal = null;
        zoomGoalDist = null;
      };
      controls.addEventListener('start', cancelCamGoal);

      const flyTo = (pos: [number, number, number], target: [number, number, number]) => {
        zoomGoalDist = null;
        if (reducedMotionRef.current) {
          camera.position.set(...pos);
          controls.target.set(...target);
          controls.update();
          camGoal = null;
          return;
        }
        camGoal = {
          pos: new THREE.Vector3(...pos),
          target: new THREE.Vector3(...target),
        };
      };

      const setSpotlight = (spaceNum: number | null) => {
        if (spaceNum === lastSpotlightSpace) return;
        if (spaceNum !== null && lastSpotlightSpace === null) {
          // Save current camera view so closing the landing panel smoothly restores it!
          preSpotlightPose = {
            pos: camera.position.clone(),
            target: controls.target.clone(),
          };
          const pose = getCameraFocusForSpace(spaceNum);
          // Tighter spotlight framing keeping full tile logo, name, flag & price clearly inside viewport
          flyTo(pose.pos, pose.target);
        } else if (spaceNum !== null) {
          const pose = getCameraFocusForSpace(spaceNum);
          flyTo(pose.pos, pose.target);
        } else if (spaceNum === null && lastSpotlightSpace !== null) {
          if (preSpotlightPose) {
            flyTo(
              [preSpotlightPose.pos.x, preSpotlightPose.pos.y, preSpotlightPose.pos.z],
              [preSpotlightPose.target.x, preSpotlightPose.target.y, preSpotlightPose.target.z]
            );
            preSpotlightPose = null;
          }
        }
        lastSpotlightSpace = spaceNum;
      };

      const zoomStep = (factor: number) => {
        camGoal = null;
        const curLen = _v3A.copy(camera.position).sub(controls.target).length();
        const base = zoomGoalDist ?? curLen;
        zoomGoalDist = THREE.MathUtils.clamp(base * factor, controls.minDistance, controls.maxDistance);
        if (reducedMotionRef.current) {
          _v3A.copy(camera.position).sub(controls.target).setLength(zoomGoalDist);
          camera.position.copy(controls.target).add(_v3A);
          zoomGoalDist = null;
          controls.update();
        }
      };

      const clock = new THREE.Clock();

      const triggerDiceTumble = (d1: number, d2: number, durationMs: number) => {
        const now = clock.getElapsedTime();
        die1Obj.mesh.visible = true;
        die2Obj.mesh.visible = true;
        diceState = {
          active: true,
          startTime: now,
          durationSec: durationMs / 1000,
          endTime: now + durationMs / 1000 + 2.2,
          target1: getDieTargetEuler(d1),
          target2: getDieTargetEuler(d2),
        };
      };

      const startMove = (
        playerId: string,
        fromSpace: number,
        toSpace: number,
        onStep?: (space: number) => void,
        onComplete?: () => void
      ) => {
        const path = getClockwisePath(fromSpace, toSpace);
        const entry = tokens.get(playerId);
        if (!entry || path.length === 0 || reducedMotionRef.current) {
          if (entry) {
            entry.currentSpace = toSpace;
            layoutStaticTokens();
          }
          flashDecay.set(toSpace, 1);
          onComplete?.();
          return;
        }

        const firstTf = getSpaceTransform3D(path[0]);
        activeHop = {
          playerId,
          path,
          stepIndex: 0,
          stepStartTime: clock.getElapsedTime(),
          stepDurationSec: path.length > 8 ? 0.14 : 0.185,
          fromPos: entry.group.position.clone(),
          toPos: new THREE.Vector3(firstTf.x, BOARD_DIMENSIONS.tileTopY + 0.02, firstTf.z),
          onStep,
          onComplete,
        };
      };

      sceneApiRef.current = {
        setTheme: applyThemeToScene,
        setQuality: (q) => spaceUniverse.setQuality(isSoftwareGl ? 'simplified' : q),
        syncGame,
        setSpotlight,
        flyTo,
        zoomStep,
        triggerDiceTumble,
        startMove,
      };

      // ── Raycasting Hover & Click Selection (Layer 1 only) ──────────────────
      const raycaster = new THREE.Raycaster();
      raycaster.layers.set(1);
      const pointer = new THREE.Vector2();
      let hoveredSpace: number | null = null;
      let pointerDownXY: { x: number; y: number } | null = null;
      let lastHoverCheck = 0;

      const updatePointer = (ev: PointerEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      };

      const onPointerMove = (ev: PointerEvent) => {
        const now = performance.now();
        if (now - lastHoverCheck < 45) return;
        lastHoverCheck = now;
        updatePointer(ev);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(hitboxes, false);
        if (hits.length > 0) {
          hoveredSpace = Number(hits[0].object.userData.spaceNumber);
          renderer.domElement.style.cursor = 'pointer';
        } else {
          hoveredSpace = null;
          renderer.domElement.style.cursor = 'grab';
        }
      };

      const onPointerDown = (ev: PointerEvent) => {
        pointerDownXY = { x: ev.clientX, y: ev.clientY };
        soundEngine.unlock();
      };

      const onPointerUp = (ev: PointerEvent) => {
        if (!pointerDownXY) return;
        const dist = Math.hypot(ev.clientX - pointerDownXY.x, ev.clientY - pointerDownXY.y);
        pointerDownXY = null;
        if (dist > 6) return;
        updatePointer(ev);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(hitboxes, false);
        if (hits.length > 0) {
          const sp = Number(hits[0].object.userData.spaceNumber);
          soundEngine.playSelect();
          flashDecay.set(sp, 0.85);
          onSelectSpaceRef.current(sp);
        }
      };

      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);

      const ro = new ResizeObserver(() => {
        if (!container) return;
        const w = container.clientWidth || 800;
        const h = container.clientHeight || 560;
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      ro.observe(container);

      // ── Render Loop (GPU rAF vs Software WebGL afterDraw fence) ───────────
      let disposed = false;
      let rafId = 0;
      let timerId: number | null = null;
      let prevTime = clock.getElapsedTime();

      const afterDraw = (cb: () => void) => {
        const gl2 = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl2.fenceSync === 'function') {
          const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl2.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl2.deleteSync(sync);
              return;
            }
            const status = sync ? gl2.getSyncParameter(sync, gl2.SYNC_STATUS) : gl2.SIGNALED;
            if (status === gl2.SIGNALED) {
              if (sync) gl2.deleteSync(sync);
              timerId = window.setTimeout(() => {
                if (!disposed) cb();
              }, 80);
            } else {
              timerId = window.setTimeout(poll, 16);
            }
          };
          timerId = window.setTimeout(poll, 16);
        } else {
          timerId = window.setTimeout(() => {
            if (!disposed) cb();
          }, 90);
        }
      };

      const renderFrame = () => {
        if (disposed) return;

        // Skip rendering while tab is hidden to conserve battery & GPU
        if (document.hidden) {
          timerId = window.setTimeout(renderFrame, 250);
          return;
        }

        const elapsed = clock.getElapsedTime();
        const delta = Math.min(0.06, Math.max(0.001, elapsed - prevTime));
        prevTime = elapsed;

        // Subtle floating weightless motion on the entire board (hitboxes & tokens move in exact lockstep)
        if (reducedMotionRef.current) {
          boardRoot.position.y = THREE.MathUtils.damp(boardRoot.position.y, 0, 8, delta);
        } else {
          boardRoot.position.y = Math.sin(elapsed * 1.08) * 0.14;
          neonChannelMat.opacity = 0.48 + Math.sin(elapsed * 1.55) * 0.14;
        }

        // Animated 3D outer-space galaxy universe background
        spaceUniverse.update(elapsed, delta, reducedMotionRef.current, camera.position);

        // Center empire animation
        empire.update(elapsed, delta, reducedMotionRef.current);

        // Smooth camera flight
        if (camGoal) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, camGoal.pos.x, 4.6, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, camGoal.pos.y, 4.6, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, camGoal.pos.z, 4.6, delta);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, camGoal.target.x, 5.2, delta);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, camGoal.target.y, 5.2, delta);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, camGoal.target.z, 5.2, delta);
          if (
            camera.position.distanceTo(camGoal.pos) < 0.08 &&
            controls.target.distanceTo(camGoal.target) < 0.08
          ) {
            camGoal = null;
          }
        }

        // Smooth damped zoom button interpolation
        if (zoomGoalDist !== null) {
          _v3A.copy(camera.position).sub(controls.target);
          const curDist = _v3A.length();
          const nextDist = THREE.MathUtils.damp(curDist, zoomGoalDist, 7.5, delta);
          _v3A.setLength(nextDist);
          camera.position.copy(controls.target).add(_v3A);
          if (Math.abs(nextDist - zoomGoalDist) < 0.05) {
            zoomGoalDist = null;
          }
        }

        // Clamp horizontal pan target gently inside board perimeter so board never gets lost
        controls.target.x = THREE.MathUtils.clamp(controls.target.x, -17.5, 17.5);
        controls.target.z = THREE.MathUtils.clamp(controls.target.z, -15.5, 15.5);
        controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.0, 3.8);
        controls.update();

        // Active clockwise token hop animation + landing settle bounce
        if (activeHop) {
          const entry = tokens.get(activeHop.playerId);
          if (!entry) {
            activeHop = null;
          } else {
            const p = (elapsed - activeHop.stepStartTime) / activeHop.stepDurationSec;
            const t = Math.min(1, Math.max(0, p));
            entry.group.position.lerpVectors(activeHop.fromPos, activeHop.toPos, t);
            entry.group.position.y = BOARD_DIMENSIONS.tileTopY + 0.02 + Math.sin(t * Math.PI) * 1.18;

            if (t >= 1) {
              const reached = activeHop.path[activeHop.stepIndex];
              entry.currentSpace = reached;
              flashDecay.set(reached, 1.0);
              soundEngine.playStepHop(activeHop.stepIndex);
              activeHop.onStep?.(reached);

              if (activeHop.stepIndex >= activeHop.path.length - 1) {
                const done = activeHop.onComplete;
                activeHop = null;
                entry.settleTime = 0.45;
                layoutStaticTokens();
                done?.();
              } else {
                activeHop.stepIndex += 1;
                activeHop.stepStartTime = elapsed;
                const nextSpace = activeHop.path[activeHop.stepIndex];
                const nextTf = getSpaceTransform3D(nextSpace);
                activeHop.fromPos.copy(entry.group.position);
                activeHop.fromPos.y = BOARD_DIMENSIONS.tileTopY + 0.02;
                activeHop.toPos.set(nextTf.x, BOARD_DIMENSIONS.tileTopY + 0.02, nextTf.z);
              }
            }
          }
        }

        // Tactile landing squash-and-stretch settle bounce on recently landed tokens
        for (const entry of tokens.values()) {
          if (entry.settleTime > 0) {
            entry.settleTime = Math.max(0, entry.settleTime - delta);
            const prog = 1 - entry.settleTime / 0.45;
            const bounce = Math.sin(prog * Math.PI * 3) * (1 - prog);
            const sY = entry.baseScale * (1 + bounce * 0.28);
            const sXZ = entry.baseScale * (1 - bounce * 0.14);
            entry.group.scale.set(sXZ, sY, sXZ);
            if (entry.settleTime === 0) {
              entry.group.scale.setScalar(entry.baseScale);
            }
          }
        }

        // Physical 3D Dice tumble above front courtyard
        if (diceState && diceState.active) {
          const t = elapsed - diceState.startTime;
          if (t < diceState.durationSec) {
            const arc = Math.sin((t / diceState.durationSec) * Math.PI);
            die1Obj.mesh.position.set(-0.95 - arc * 0.65, 2.55 + arc * 3.1, 6.2 + arc * 0.8);
            die2Obj.mesh.position.set(0.95 + arc * 0.65, 2.55 + arc * 2.8, 6.2 + arc * 0.5);
            die1Obj.mesh.rotation.set(t * 14, t * 11, t * 9);
            die2Obj.mesh.rotation.set(t * 12 + 1, t * 15, t * 8);
          } else if (elapsed < diceState.endTime) {
            _v3A.set(-0.95, 2.35, 6.2);
            _v3B.set(0.95, 2.35, 6.2);
            die1Obj.mesh.position.lerp(_v3A, 0.2);
            die2Obj.mesh.position.lerp(_v3B, 0.2);
            die1Obj.mesh.rotation.set(diceState.target1.x, diceState.target1.y, diceState.target1.z);
            die2Obj.mesh.rotation.set(diceState.target2.x, diceState.target2.y, diceState.target2.z);
          } else {
            diceState.active = false;
            die1Obj.mesh.visible = false;
            die2Obj.mesh.visible = false;
          }
        }

        // ── Dynamic Logo Spotlight, Tile Dimming & Accent Edge Glow ──────────
        const sel = selectedSpaceRef.current;
        const spot = spotlightSpaceRef.current;
        const spotActive = spot !== null;

        if (spotActive && spot !== null) {
          const tf = getSpaceTransform3D(spot);
          const spotEntry = tiles.get(spot);
          spotPoint.position.set(tf.x, 3.2, tf.z);
          spotPoint.color.setHex(spotEntry?.baseAccentHex ?? 0xfde047);
          spotPoint.intensity = THREE.MathUtils.damp(spotPoint.intensity, 18, 6, delta);
        } else {
          spotPoint.intensity = THREE.MathUtils.damp(spotPoint.intensity, 0, 7, delta);
        }

        for (const [num, entry] of tiles.entries()) {
          const flash = flashDecay.get(num) ?? 0;
          if (flash > 0) {
            const nextF = Math.max(0, flash - delta * 2.0);
            if (nextF <= 0.01) flashDecay.delete(num);
            else flashDecay.set(num, nextF);
          }

          const isSpot = num === spot;
          const isSel = num === sel;
          const isHover = num === hoveredSpace;

          // Subtle dimming of surrounding tiles during active landing spotlight
          const targetTint = spotActive ? (isSpot ? _cBright : _cDim) : _cWhite;
          entry.topMat.color.lerp(targetTint, Math.min(1, delta * 7.5));

          const targetRimEmissive = isSpot
            ? 0.95
            : spotActive
            ? entry.baseEmissive * 0.45
            : isSel
            ? entry.baseEmissive + 0.35
            : entry.baseEmissive;
          entry.rimMat.emissiveIntensity = THREE.MathUtils.damp(
            entry.rimMat.emissiveIntensity,
            targetRimEmissive,
            7,
            delta
          );

          // Animate raised 3D company logo medallion (enlarge + lift + glow halo on landing spotlight!)
          if (entry.medallionGroup && entry.medallionHaloMat) {
            const targetScale = isSpot ? 1.42 : isHover || isSel ? 1.07 : 1.0;
            const hoverBob = isSpot && !reducedMotionRef.current ? Math.sin(elapsed * 3.8) * 0.045 : 0;
            const targetY = isSpot
              ? entry.medallionBaseY + 0.28 + hoverBob
              : isHover || isSel
              ? entry.medallionBaseY + 0.05
              : entry.medallionBaseY;
            const nextScale = THREE.MathUtils.damp(entry.medallionGroup.scale.x, targetScale, 7.5, delta);
            entry.medallionGroup.scale.setScalar(nextScale);
            entry.medallionGroup.position.y = THREE.MathUtils.damp(
              entry.medallionGroup.position.y,
              targetY,
              7.5,
              delta
            );
            const targetHaloOpacity = isSpot
              ? 0.88
              : isSel
              ? 0.52
              : isHover
              ? 0.42
              : spotActive
              ? 0.08
              : 0.2;
            entry.medallionHaloMat.opacity = THREE.MathUtils.damp(
              entry.medallionHaloMat.opacity,
              targetHaloOpacity,
              7,
              delta
            );
          }

          // Selection / hover / hop / spotlight perimeter border
          if (isSpot) {
            entry.glowRingMat.color.setHex(entry.baseAccentHex);
            entry.glowRingMat.opacity = reducedMotionRef.current ? 0.95 : 0.82 + Math.sin(elapsed * 5) * 0.16;
          } else if (isSel) {
            entry.glowRingMat.color.setHex(0xfde047);
            entry.glowRingMat.opacity = reducedMotionRef.current ? 0.85 : 0.65 + Math.sin(elapsed * 3.6) * 0.16;
          } else if (flash > 0) {
            entry.glowRingMat.color.setHex(0x38bdf8);
            entry.glowRingMat.opacity = flash * 0.92;
          } else if (isHover) {
            entry.glowRingMat.color.setHex(entry.baseAccentHex);
            entry.glowRingMat.opacity = 0.62;
          } else {
            entry.glowRingMat.opacity = 0;
          }
        }

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(renderFrame);
        } else {
          rafId = requestAnimationFrame(renderFrame);
        }
      };

      renderFrame();

      return () => {
        disposed = true;
        unsubAssets();
        if (rafId) cancelAnimationFrame(rafId);
        if (timerId !== null) window.clearTimeout(timerId);
        ro.disconnect();
        controls.removeEventListener('start', cancelCamGoal);
        controls.dispose();
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

        spaceUniverse.dispose();
        empire.dispose();
        goldRoughTex.dispose();
        plazaTex.dispose();
        for (const t of Object.values(tileTextures)) t.dispose();
        tiles.forEach((tile) => tile.medallionTex?.dispose());
        die1Obj.textures.forEach((t) => t.dispose());
        die2Obj.textures.forEach((t) => t.dispose());
        tokens.forEach((tok) => tok.capTex.dispose());
        envRT.dispose();

        scene.traverse((obj) => {
          if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
          const m = (obj as THREE.Mesh).material;
          if (Array.isArray(m)) m.forEach((mat) => mat.dispose());
          else if (m) m.dispose();
        });
        renderer.dispose();
        sceneApiRef.current = null;
      };
    } catch {
      setWebglError(true);
    }
    // Intentionally initialize WebGL once per mount; game/theme/spotlight sync through refs!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (webglError) {
    return (
      <div className="w-full h-full overflow-auto rounded-2xl border border-amber-400/35 bg-[#06122c] p-4 text-slate-100">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <p className="font-display text-sm font-bold text-[#F3D88E]">Interactive 2D Fallback Board</p>
            <p className="text-xs text-slate-300">
              WebGL is unavailable on this browser. Switch to the 2D board toggle above for the full visual layout.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
          {AUTHORITATIVE_BOARD_SPACES.map((space) => {
            const isSel = selectedSpace === space.spaceNumber;
            const occupants = game.players.filter((p) => p.status === 'ACTIVE' && p.position === space.spaceNumber);
            const prop = game.properties.find((pr) => pr.spaceNumber === space.spaceNumber);
            const owner = prop?.ownerPlayerId ? game.players.find((pl) => pl.id === prop.ownerPlayerId) : null;
            return (
              <button
                key={space.spaceNumber}
                type="button"
                onClick={() => onSelectSpace(space.spaceNumber)}
                className={`rounded-xl p-2 text-left border text-xs cursor-pointer transition-colors ${
                  isSel
                    ? 'border-[#F3D88E] bg-blue-900/70'
                    : 'border-blue-300/20 bg-slate-900/75 hover:border-blue-400/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="num text-[10px] font-bold text-amber-300">#{space.spaceNumber}</span>
                  {owner && (
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: owner.color }} />
                  )}
                </div>
                <p className="font-semibold truncate mt-0.5">{space.name}</p>
                {space.purchasePriceM !== undefined && (
                  <p className="num text-[10px] text-amber-200">{space.purchasePriceM}M</p>
                )}
                {occupants.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {occupants.map((o) => (
                      <span
                        key={o.id}
                        className="px-1 rounded text-[9px] font-bold text-white"
                        style={{ backgroundColor: o.color }}
                      >
                        {o.avatarInitials}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="w-full h-full relative" />;
});
