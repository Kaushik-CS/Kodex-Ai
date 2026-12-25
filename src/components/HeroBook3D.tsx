import {useEffect, useRef, useState} from 'react';
import * as THREE from 'three';

interface HeroBook3DProps {
  visible: boolean;
  onEnterApp: () => void;
  onSkipNever: () => void;
  reducedMotion: boolean;
  onOverrideMotion: () => void;
}

const TITLE_LETTERS: Array<{ch: string; isAi?: boolean}> = [
  {ch: 'K'},
  {ch: 'O'},
  {ch: 'D'},
  {ch: 'E'},
  {ch: 'X'},
  {ch: ' '},
  {ch: 'A', isAi: true},
  {ch: 'I', isAi: true},
];

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeTexture(canvas: HTMLCanvasElement, srgb = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeNoiseCanvas(w: number, h: number, amp: number): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d')!;
  const d = g.createImageData(w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * amp;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return c;
}

function makeLogoCanvas(im: HTMLImageElement): HTMLCanvasElement {
  const c = makeCanvas(1024, 1024);
  const g = c.getContext('2d')!;
  g.fillStyle = '#06120c';
  g.fillRect(0, 0, 1024, 1024);
  const w = 760;
  const h = (w * im.height) / (im.width || 1);
  g.drawImage(im, (1024 - w) / 2, (1024 - h) / 2, w, h);
  return c;
}

export default function HeroBook3D({
  visible,
  onEnterApp,
  onSkipNever,
  reducedMotion,
  onOverrideMotion,
}: HeroBook3DProps) {
  const heroRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [opening, setOpening] = useState(false);
  const [glReady, setGlReady] = useState(false);
  const [glFailed, setGlFailed] = useState(false);

  const openFlagRef = useRef(false);
  const visibleRef = useRef(visible);
  const timersRef = useRef<number[]>([]);
  const pointerRef = useRef({cx: 0, cy: 0, px: 0, py: 0});

  visibleRef.current = visible;

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    const root = document.documentElement;
    if (visible) {
      openFlagRef.current = false;
      setOpening(false);
      root.classList.add('cvr');
      root.classList.remove('inapp');
    } else {
      clearTimers();
      root.classList.remove('cvr');
      root.classList.add('inapp');
    }
    return () => clearTimers();
  }, [visible]);

  const handleOpenBook = () => {
    if (openFlagRef.current || !visibleRef.current) return;
    openFlagRef.current = true;
    setOpening(true);
    const t = window.setTimeout(() => {
      document.documentElement.classList.remove('cvr');
      document.documentElement.classList.add('inapp');
      onEnterApp();
    }, 1900);
    timersRef.current.push(t);
  };

  const handleSkip = (never: boolean) => {
    if (!visibleRef.current) return;
    clearTimers();
    openFlagRef.current = true;
    document.documentElement.classList.remove('cvr');
    document.documentElement.classList.add('inapp');
    if (never) {
      onSkipNever();
    } else {
      onEnterApp();
    }
  };

  // Track pointer globally for subtle camera parallax and fallback book tilt
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = pointerRef.current;
      p.px = e.clientX;
      p.py = e.clientY;
      p.cx = (e.clientX / (window.innerWidth || 1)) * 2 - 1;
      p.cy = (e.clientY / (window.innerHeight || 1)) * 2 - 1;
    };
    window.addEventListener('pointermove', onMove, {passive: true});
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Three.js scene lifecycle
  useEffect(() => {
    const hero = heroRef.current;
    const cv = canvasRef.current;
    if (!hero || !cv) return;

    const W = 2.4;
    const H = 3.3;
    const bt = 0.05;
    const PT = 0.42;
    const TOP = bt + PT;
    const NL = 6;
    const SEG = 28;
    const LW = W - 0.16;
    const LH = H - 0.2;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: cv,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setGlFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050706);
    scene.fog = new THREE.FogExp2(0x050706, 0.04);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);

    // Studio environment so leather and silver/gold foil catch crisp reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(30, 30, 30),
        new THREE.MeshBasicMaterial({color: 0x0a0c0b, side: THREE.BackSide}),
      ),
    );
    const addPanel = (
      col: number,
      s: number,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
    ) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(col).multiplyScalar(s),
          side: THREE.DoubleSide,
        }),
      );
      m.position.set(x, y, z);
      m.lookAt(0, 0, 0);
      envScene.add(m);
    };
    addPanel(0xffe6c0, 7, -8, 10, 6, 9, 6);
    addPanel(0xbfe8d8, 0.9, 9, 5, -6, 6, 8);
    addPanel(0xffffff, 1.6, 0, 12, 0, 10, 10);
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    // Lighting — decay 0 on key/rim preserves the exact warm studio contrast in modern Three.js
    const key = new THREE.SpotLight(0xffe7c4, 3.1, 0, 0.55, 0.85, 0);
    key.position.set(-3.5, 7.5, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 5;
    key.target.position.set(0, 0, 0);
    scene.add(key, key.target);

    const rim = new THREE.SpotLight(0x3fd9a3, 1.3, 0, 0.7, 0.9, 0);
    rim.position.set(4.5, 3.2, -5.5);
    rim.target.position.set(0, 0.3, 0);
    scene.add(rim, rim.target);

    const fill = new THREE.DirectionalLight(0xb9d6ff, 0.55);
    fill.position.set(5, 4, 6);
    scene.add(fill);
    scene.add(new THREE.HemisphereLight(0xfff1dd, 0x0b0f0d, 0.45));

    const glowLight = new THREE.PointLight(0x19d69c, 0, 7, 2);
    glowLight.position.set(0, 1.5, 0);
    scene.add(glowLight);

    // Desk wood texture
    const deskCanvas = makeCanvas(1024, 1024);
    const dg = deskCanvas.getContext('2d')!;
    dg.fillStyle = '#17120e';
    dg.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 520; i++) {
      const x = Math.random() * 1024;
      const a = 0.03 + Math.random() * 0.09;
      dg.strokeStyle = `rgba(${Math.random() < 0.5 ? '60,40,26' : '8,6,4'},${a})`;
      dg.lineWidth = 0.6 + Math.random() * 2.4;
      dg.beginPath();
      dg.moveTo(x, 0);
      for (let y = 0; y <= 1024; y += 128) {
        dg.lineTo(x + Math.sin(y * 0.01 + i) * 6, y);
      }
      dg.stroke();
    }
    const deskTex = makeTexture(deskCanvas, true);
    deskTex.wrapS = deskTex.wrapT = THREE.RepeatWrapping;
    deskTex.repeat.set(5, 5);
    const desk = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({
        map: deskTex,
        roughness: 0.72,
        metalness: 0,
        envMapIntensity: 0.15,
      }),
    );
    desk.rotation.x = -Math.PI / 2;
    desk.receiveShadow = true;
    scene.add(desk);

    // Ambient mist particles
    const mistCount = 34;
    const mistPos = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      mistPos[i * 3] = (Math.random() - 0.5) * 2.4;
      mistPos[i * 3 + 1] = 0.4 + Math.random() * 2.2;
      mistPos[i * 3 + 2] = (Math.random() - 0.5) * 2.8;
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
    const mistSprite = makeCanvas(64, 64);
    const mx = mistSprite.getContext('2d')!;
    const mr = mx.createRadialGradient(32, 32, 0, 32, 32, 32);
    mr.addColorStop(0, 'rgba(97,242,81,.55)');
    mr.addColorStop(1, 'rgba(97,242,81,0)');
    mx.fillStyle = mr;
    mx.fillRect(0, 0, 64, 64);
    const mist = new THREE.Points(
      mistGeo,
      new THREE.PointsMaterial({
        size: 0.6,
        map: makeTexture(mistSprite, true),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    scene.add(mist);

    // Paper texture generator
    let seed = 11;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };

    const makePaper = (w: number, h: number, lines: boolean, title: boolean) => {
      const c = makeCanvas(w, h);
      const g = c.getContext('2d')!;
      g.fillStyle = '#06100b';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const r = w * (0.35 + Math.random() * 0.45);
        const q = g.createRadialGradient(x, y, 0, x, y, r);
        q.addColorStop(0, `rgba(97,242,81,${0.1 + Math.random() * 0.1})`);
        q.addColorStop(1, 'rgba(97,242,81,0)');
        g.fillStyle = q;
        g.fillRect(0, 0, w, h);
      }
      for (let j = 0; j < 9000; j++) {
        g.fillStyle = `rgba(120,230,180,${Math.random() * 0.05})`;
        g.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
      }
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, 'rgba(0,0,0,.55)');
      gr.addColorStop(0.12, 'rgba(0,0,0,0)');
      gr.addColorStop(0.9, 'rgba(0,0,0,0)');
      gr.addColorStop(1, 'rgba(0,0,0,.3)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      if (lines) {
        seed = 11;
        g.fillStyle = 'rgba(170,185,178,.34)';
        for (let y2 = h * 0.16; y2 < h * 0.84; y2 += h * 0.019) {
          g.fillRect(w * 0.14, y2, w * (0.22 + rand() * 0.5), 2);
        }
      }
      if (title) {
        g.shadowColor = 'rgba(97,242,81,.9)';
        g.shadowBlur = 22;
        g.fillStyle = 'rgba(240,245,242,.96)';
        g.font = `600 ${w * 0.1}px Georgia,serif`;
        g.textAlign = 'left';
        const s2 = 'KODEX AI';
        const sp = w * 0.02;
        let tw = 0;
        for (let i2 = 0; i2 < s2.length; i2++) {
          tw += g.measureText(s2[i2]).width + sp;
        }
        let x2 = w / 2 - tw / 2 + sp / 2;
        for (let i2 = 0; i2 < s2.length; i2++) {
          g.fillText(s2[i2], x2, h * 0.42);
          x2 += g.measureText(s2[i2]).width + sp;
        }
        g.shadowBlur = 0;
        g.fillStyle = 'rgba(170,185,178,.55)';
        g.fillRect(w * 0.3, h * 0.46, w * 0.4, 2);
        g.font = `500 ${w * 0.034}px Georgia,serif`;
        g.textAlign = 'center';
        g.fillStyle = 'rgba(180,215,200,.75)';
        g.fillText('INTELLIGENT CODE REVIEW', w / 2, h * 0.52);
      }
      return makeTexture(c, true);
    };

    const makeGlow = (w: number, h: number) => {
      const c = makeCanvas(w, h);
      const g = c.getContext('2d')!;
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      seed = 11;
      g.fillStyle = 'rgba(97,242,81,.8)';
      for (let y = h * 0.16; y < h * 0.84; y += h * 0.019) {
        g.fillRect(w * 0.14, y, w * (0.22 + rand() * 0.5), 2);
      }
      return makeTexture(c, true);
    };

    let disposed = false;
    let rafId = 0;
    let ready = false;
    let firstDone = false;
    let openStart = -1;
    let t00 = -1;
    let hov = 0;
    let tilt = 0;
    const look = new THREE.Vector3();

    let bookGroup: THREE.Group | null = null;
    let coverPivot: THREE.Group | null = null;
    const leaves: THREE.Mesh[] = [];

    const setLeaf = (m: THREE.Mesh, a: number, py: number, lg: number) => {
      const pos = m.geometry.attributes.position as THREE.BufferAttribute;
      const base = m.userData.base as Float32Array;
      const L = LW / SEG;
      const lag = (lg || 0.9) * Math.sin(a);
      let cx = 0;
      let cy = 0;
      for (let j = 0; j <= SEG; j++) {
        if (j > 0) {
          const s = (j - 0.5) / SEG;
          const phi = a - lag * s;
          cx += L * Math.cos(phi);
          cy += L * Math.sin(phi);
        }
        for (let r = 0; r < 2; r++) {
          const ix = r * (SEG + 1) + j;
          pos.setXYZ(ix, cx, cy, base[ix * 3 + 2]);
        }
      }
      pos.needsUpdate = true;
      m.geometry.computeVertexNormals();
      m.position.set(0.06, py, 0);
    };

    const updatePageRect = () => {
      const w = hero.clientWidth || window.innerWidth;
      const h = hero.clientHeight || window.innerHeight;
      const c2 = new THREE.PerspectiveCamera(camera.fov, w / h, 0.1, 60);
      c2.position.set(0, 6.5, 3.7);
      c2.lookAt(0, 0, 0.15);
      c2.updateMatrixWorld();
      c2.updateProjectionMatrix();
      const xs: number[] = [];
      const ys: number[] = [];
      [
        [0, -H / 2],
        [W, -H / 2],
        [0, H / 2],
        [W, H / 2],
      ].forEach(([qx, qz]) => {
        const v = new THREE.Vector3(qx, TOP, qz).project(c2);
        xs.push((v.x * 0.5 + 0.5) * w);
        ys.push((-v.y * 0.5 + 0.5) * h);
      });
      const l = Math.min(...xs);
      const r = Math.max(...xs);
      const t = Math.min(...ys);
      const b = Math.max(...ys);
      const k = Math.max((r - l) / w, (b - t) / h) || 0.5;
      const cx = (l + r) / 2;
      const cy = (t + b) / 2;
      const st = document.documentElement.style;
      st.setProperty('--pw-x', `${cx - w / 2}px`);
      st.setProperty('--pw-y', `${cy - h / 2}px`);
      st.setProperty('--pw-s', String(k));
      st.setProperty('--pw-t', `${(t - cy) / k + h / 2}px`);
      st.setProperty('--pw-l', `${(l - cx) / k + w / 2}px`);
      st.setProperty('--pw-r', `${w - ((r - cx) / k + w / 2)}px`);
      st.setProperty('--pw-b', `calc(100% - ${(b - cy) / k + h / 2}px)`);
      st.setProperty('--pw-d', `${6 / k}px`);
      document.documentElement.classList.add('win');
    };

    const resize = () => {
      if (!hero) return;
      const w = hero.clientWidth || window.innerWidth;
      const h = hero.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = camera.aspect < 1 ? 46 : 30;
      camera.updateProjectionMatrix();
      if (ready) updatePageRect();
    };

    const renderFrame = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(renderFrame);
      if (!visibleRef.current) return;

      const t = now / 1000;
      const M = pointerRef.current;
      if (t00 < 0) t00 = t;
      const intro = easeInOutCubic(clamp01((t - t00) / 2.6));
      const op = openFlagRef.current;
      if (op && openStart < 0) openStart = t;
      if (!op && openStart >= 0) openStart = -1;

      const DUR = 3;
      const u = openStart < 0 ? 0 : clamp01((t - openStart) / DUR);
      const c = easeInOutCubic(clamp01(u / 0.5));
      const k = easeInOutCubic(clamp01((u - 0.1) / 0.85));
      const tt = Math.max(0, u - 0.5);

      const near =
        Math.hypot(M.px - window.innerWidth / 2, M.py - window.innerHeight * 0.55) <
        Math.min(window.innerWidth, window.innerHeight) * 0.3;
      hov = lerp(hov, !op && near ? 0.1 : 0, 0.06);
      const settle = u > 0.5 ? Math.exp(-tt * 16) * Math.sin(tt * 70) * 0.045 : 0;
      const ang = c * Math.PI * 0.955 + hov + settle;

      if (coverPivot && bookGroup) {
        coverPivot.rotation.z = ang;
        coverPivot.position.y = lerp(
          TOP + bt / 2,
          bt / 2,
          easeInOutCubic(clamp01(ang / (Math.PI * 0.96))),
        );
        for (let i = 0; i < NL; i++) {
          const pr = easeInOutCubic(clamp01((u - 0.28 - 0.06 * i) / 0.36));
          setLeaf(
            leaves[i],
            pr * Math.PI,
            lerp(TOP + 0.0035 * (NL - i), bt + 0.007 + i * 0.012, pr),
            0.9 + 0.16 * i,
          );
        }
        tilt = lerp(tilt, M.cy * 0.06 * (1 - k), 0.05);
        bookGroup.position.x = lerp(-W / 2, 0, k);
        bookGroup.position.y = 0;
        bookGroup.rotation.x = tilt;
        bookGroup.rotation.y =
          -0.16 * (1 - k) + Math.sin(t * 0.35) * 0.05 * (1 - k) + (1 - intro) * 0.55;
      }

      const dolly = 1 - intro;
      const orb = Math.sin(k * Math.PI);
      camera.position.set(
        lerp(1.1, 0, k) + M.cx * 0.7 + Math.sin(t * 0.3) * 0.28 - orb * 1.1,
        lerp(4.1, 6.5, k) - M.cy * 0.35 + Math.sin(t * 0.22) * 0.1 + dolly * 1.2,
        lerp(6.5, 3.7, k) + dolly * 3.2,
      );
      look.set(0, lerp(0.25, 0, k), lerp(0, 0.15, k));
      camera.lookAt(look);
      key.position.x = -3.5 + Math.sin(t * 0.2) * 0.3;
      glowLight.intensity = lerp(glowLight.intensity, op ? 2.4 * clamp01((u - 0.22) / 0.45) : 0, 0.08);

      const mp = mist.geometry.attributes.position as THREE.BufferAttribute;
      for (let m2 = 0; m2 < mp.count; m2++) {
        let my = mp.getY(m2) + 0.0045;
        if (my > 3) my = 0.4;
        mp.setY(m2, my);
        mp.setX(m2, mp.getX(m2) + Math.sin(t * 0.4 + m2) * 0.0012);
      }
      mp.needsUpdate = true;

      renderer.render(scene, camera);
      if (!firstDone) {
        firstDone = true;
        setGlReady(true);
        document.documentElement.classList.add('gl-on');
      }
    };

    const buildBook = (logoCanvas: HTMLCanvasElement | null) => {
      if (disposed) return;

      const lb = makeTexture(makeNoiseCanvas(256, 256, 44));
      lb.wrapS = lb.wrapT = THREE.RepeatWrapping;
      lb.repeat.set(4, 5);
      const leather = new THREE.MeshStandardMaterial({
        color: 0x050d0a,
        roughness: 0.72,
        metalness: 0.04,
        bumpMap: lb,
        bumpScale: 0.012,
      });

      const sc2 = makeCanvas(4, 128);
      const sg = sc2.getContext('2d')!;
      sg.fillStyle = '#0a1812';
      sg.fillRect(0, 0, 4, 128);
      sg.fillStyle = 'rgba(70,200,140,.3)';
      for (let y = 0; y < 128; y += 2) sg.fillRect(0, y, 4, 1);
      const side = new THREE.MeshStandardMaterial({map: makeTexture(sc2, true), roughness: 0.92});
      const topMat = new THREE.MeshStandardMaterial({
        map: makePaper(640, 880, true, true),
        roughness: 0.5,
        metalness: 0.1,
      });

      // Cover artwork: emblem in metallic foil on dark leather
      const CW = 1024;
      const CH = 1408;
      const c = makeCanvas(CW, CH);
      const g = c.getContext('2d')!;
      const mc = makeCanvas(CW, CH);
      const mg = mc.getContext('2d')!;
      const rc = makeCanvas(CW, CH);
      const rg = rc.getContext('2d')!;

      g.fillStyle = '#06120c';
      g.fillRect(0, 0, CW, CH);
      for (let i = 0; i < 26000; i++) {
        g.fillStyle = `rgba(255,255,255,${Math.random() * 0.012})`;
        g.fillRect(Math.random() * CW, Math.random() * CH, 1.6, 1.6);
      }
      mg.fillStyle = '#000';
      mg.fillRect(0, 0, CW, CH);
      rg.fillStyle = 'rgb(205,205,205)';
      rg.fillRect(0, 0, CW, CH);

      const y0 = (CH - CW) / 2 - 30;
      if (logoCanvas) {
        const s = makeCanvas(CW, CW);
        const sx = s.getContext('2d')!;
        sx.drawImage(logoCanvas, 0, 0, CW, CW);
        const id = sx.getImageData(0, 0, CW, CW);
        const d = id.data;
        const gm = makeCanvas(CW, CW);
        const gx = gm.getContext('2d')!;
        const gi = gx.createImageData(CW, CW);
        for (let p = 0; p < d.length; p += 4) {
          const r = d[p];
          const gg = d[p + 1];
          const b = d[p + 2];
          const gold = r + gg + b > 200 || (gg - r > 35 && gg > 60) ? 255 : 0;
          gi.data[p] = gi.data[p + 1] = gi.data[p + 2] = gold;
          gi.data[p + 3] = 255;
        }
        gx.putImageData(gi, 0, 0);
        const fade = (ctx: CanvasRenderingContext2D) => {
          ctx.globalCompositeOperation = 'destination-in';
          const f = ctx.createRadialGradient(CW / 2, CW / 2, CW * 0.46, CW / 2, CW / 2, CW * 0.72);
          f.addColorStop(0, 'rgba(0,0,0,1)');
          f.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = f;
          ctx.fillRect(0, 0, CW, CW);
          ctx.globalCompositeOperation = 'source-over';
        };
        fade(sx);
        fade(gx);
        g.drawImage(s, 0, y0);
        mg.drawImage(gm, 0, y0);
        rg.globalCompositeOperation = 'difference';
        rg.drawImage(gm, 0, y0);
        rg.globalCompositeOperation = 'source-over';
      }

      const borders: Array<[CanvasRenderingContext2D, string]> = [
        [g, '#9aa5a0'],
        [mg, '#fff'],
      ];
      borders.forEach(([ctx, col]) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 4;
        ctx.strokeRect(46, 46, CW - 92, CH - 92);
        ctx.lineWidth = 1.6;
        ctx.strokeRect(64, 64, CW - 128, CH - 128);
      });
      rg.globalCompositeOperation = 'difference';
      rg.fillStyle = '#fff';
      rg.fillRect(46, 46, CW - 92, 4);
      rg.fillRect(46, CH - 50, CW - 92, 4);
      rg.fillRect(46, 46, 4, CH - 92);
      rg.fillRect(CW - 50, 46, 4, CH - 92);
      rg.globalCompositeOperation = 'source-over';

      const coverTex = makeTexture(c, true);
      const cb = makeTexture(makeNoiseCanvas(512, 704, 40));
      const outer = new THREE.MeshStandardMaterial({
        map: coverTex,
        metalnessMap: makeTexture(mc),
        roughnessMap: makeTexture(rc),
        metalness: 1,
        roughness: 1,
        bumpMap: cb,
        bumpScale: 0.008,
        envMapIntensity: 1.2,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: coverTex,
        emissiveIntensity: 0.55,
      });

      const ec = makeCanvas(512, 704);
      const eg = ec.getContext('2d')!;
      eg.fillStyle = '#0b2a1d';
      eg.fillRect(0, 0, 512, 704);
      eg.strokeStyle = 'rgba(170,185,178,.28)';
      eg.lineWidth = 1.2;
      for (let q = -704; q < 512 + 704; q += 34) {
        eg.beginPath();
        eg.moveTo(q, 0);
        eg.lineTo(q + 704, 704);
        eg.moveTo(q + 704, 0);
        eg.lineTo(q, 704);
        eg.stroke();
      }
      eg.strokeStyle = 'rgba(170,185,178,.7)';
      eg.lineWidth = 3;
      eg.strokeRect(24, 24, 464, 656);
      const inner = new THREE.MeshStandardMaterial({map: makeTexture(ec, true), roughness: 0.7});

      const G = new THREE.Group();
      scene.add(G);
      bookGroup = G;

      const makeMesh = (
        geo: THREE.BufferGeometry,
        mat: THREE.Material | THREE.Material[],
        x: number,
        y: number,
        z: number,
      ) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = m.receiveShadow = true;
        return m;
      };

      G.add(makeMesh(new THREE.BoxGeometry(W, bt, H), leather, W / 2, bt / 2, 0));
      G.add(
        makeMesh(
          new THREE.BoxGeometry(W - 0.14, PT, H - 0.16),
          [side, side, topMat, side, side, side],
          W / 2,
          bt + PT / 2,
          0,
        ),
      );
      const rad = ((2 * bt + PT) / 2) * 0.98;
      const sp = makeMesh(new THREE.CylinderGeometry(rad, rad, H, 28), leather, 0, rad + 0.01, 0);
      sp.rotation.x = Math.PI / 2;
      sp.scale.x = 0.34;
      G.add(sp);

      const cp = new THREE.Group();
      cp.position.set(0, TOP + bt / 2, 0);
      cp.add(
        makeMesh(
          new THREE.BoxGeometry(W, bt, H),
          [leather, leather, outer, inner, leather, leather],
          W / 2,
          0,
          0,
        ),
      );
      G.add(cp);
      coverPivot = cp;

      const lp = makePaper(512, 704, true, false);
      const lmat = new THREE.MeshStandardMaterial({
        map: lp,
        roughness: 0.5,
        metalness: 0.15,
        emissive: new THREE.Color(0x14c98f),
        emissiveMap: makeGlow(512, 704),
        emissiveIntensity: 0.28,
        side: THREE.DoubleSide,
      });

      for (let i = 0; i < NL; i++) {
        const geo = new THREE.PlaneGeometry(LW, LH, SEG, 1);
        geo.rotateX(-Math.PI / 2);
        geo.translate(LW / 2, 0, 0);
        const lm = new THREE.Mesh(geo, lmat);
        lm.castShadow = lm.receiveShadow = true;
        lm.userData.base = Float32Array.from(geo.attributes.position.array);
        G.add(lm);
        leaves.push(lm);
      }

      ready = true;
      resize();
      rafId = requestAnimationFrame(renderFrame);
    };

    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        buildBook(makeLogoCanvas(im));
      } catch {
        setGlFailed(true);
      }
    };
    im.onerror = () => {
      try {
        buildBook(null);
      } catch {
        setGlFailed(true);
      }
    };
    im.src = '/assets/kodex_logo.webp';

    window.addEventListener('resize', resize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.documentElement.classList.remove('gl-on');
      envRT.dispose();
      renderer.dispose();
    };
  }, []);

  // Escape key closes intro when active
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleSkip(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const cls = [''];
  if (!visible) cls.push('out');
  if (opening) cls.push('opening');
  if (glReady && !glFailed) cls.push('gl');

  return (
    <div id="hero" ref={heroRef} className={cls.join(' ').trim()} role="dialog" aria-label="KODEX AI cover">
      {!glFailed && (
        <canvas
          id="gl"
          ref={canvasRef}
          tabIndex={0}
          role="button"
          aria-label="Open the KODEX AI book"
          onClick={handleOpenBook}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenBook();
            }
          }}
        />
      )}

      <div className="itl" aria-hidden="true">
        <div className="itlm" />
        <div className="itlw">
          {TITLE_LETTERS.map((item, i) => (
            <span
              key={i}
              className={item.isAi ? 'ai' : ''}
              style={{'--i': i} as React.CSSProperties}
            >
              {item.ch}
            </span>
          ))}
        </div>
        <div className="itlt">INTELLIGENT CODE REVIEW. SMARTER ENGINEERING.</div>
      </div>

      <div className="skipw">
        <button type="button" className="skipi" onClick={() => handleSkip(false)}>
          Skip intro
        </button>
        <button type="button" className="skipi" onClick={() => handleSkip(true)}>
          Skip and don&apos;t show again
        </button>
      </div>

      {/* CSS 3D fallback book (shown automatically when WebGL is unavailable) */}
      <div className="fw">
        <div
          className="bk"
          tabIndex={0}
          role="button"
          aria-label="Open the book to start"
          onClick={handleOpenBook}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleOpenBook();
            }
          }}
        >
          <div className="cv">
            <div className="inside" />
            <div className="fc front">
              <div className="t">
                KODEX <i>AI</i>
              </div>
              <div className="s m">INTELLIGENT CODE REVIEW</div>
            </div>
          </div>
          <div className="cast" />
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="lv" style={{'--i': idx} as React.CSSProperties} />
          ))}
          <div className="fc back" />
          <div className="sd sp" />
          <div className="sd pgs" />
          <div className="sd tp" />
          <div className="sd bt" />
          <div className="shd" />
        </div>
      </div>

      <div className="hint">
        <b>Intelligent Code Review. Smarter Engineering.</b>
        Click the book to open
        {reducedMotion && (
          <button
            type="button"
            className="lk"
            style={{display: 'block', margin: '10px auto 0'}}
            onClick={onOverrideMotion}
          >
            Reduced motion is on. Play the full animation
          </button>
        )}
      </div>
    </div>
  );
}
