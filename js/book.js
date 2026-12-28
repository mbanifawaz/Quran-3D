// The 3D book. A mushaf opens from the right: odd pages are on the right, even pages on the left,
// and going forward swings the left leaf over to the right.
import * as THREE from '../vendor/three.module.js';
import { ASPECT, wordAt, boxes, covers } from './page-art.js';
import { buildScene, BOARD } from './scene.js';

const PAGES = 604, H = ASPECT, THICK = 0.13;
const COLS = 48, ROWS = 14, MAX_BOXES = 16, MAX_COVERS = 72;
const FLOOR = BOARD;                           // top of the back cover board
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const ease = t => t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
const isRight = n => n % 2 === 1;
const rightOf = n => isRight(n) ? n : n - 1;   // right-hand page of the spread that holds n
// Picture quality while moving, best first: share of the pixels, and the size of the shadow map.
const LEVELS = [[1, 4096], [0.7, 2048], [0.45, 1024], [0.7, 1024, true], [0.45, 1024, true], [0.28, 1024, true], [0.16, 512, true]].map(([pixels, shadow, lite = false]) => ({ pixels, shadow, lite }));
const LITE = LEVELS.findIndex(l => l.lite);
const GLIDE = { x: 1.5, z: 1.3, zoom: 1.2, pitch: 1, yaw: 1, half: 2 };   // how quickly the cinematic camera follows
const SLOW = 32, QUICK = 20;                    // milliseconds for one picture at the start test. A resting graphics card is timed slower than it is

export class Book extends EventTarget {
  /** draw(canvas, pageNumber) → Promise<art>, the boxes of the words of that page. */
  constructor(canvas, { page, draw, theme, turn3d, view3d, closed }) {
    super();
    this.canvas = canvas; this.draw = draw; this.page = page; this.turn3d = turn3d;
    this.arts = new Map(); this.pool = []; this.failed = new Set();
    this.marks = { ayah: null, word: null, cover: null };
    this.view3d = view3d; this.closed = closed; this.orbit = { pitch: 0, yaw: 0 }; this.lean = { pitch: 0, yaw: 0 };
    this.goal = { x: 0, z: 0, zoom: 1, pitch: 0, yaw: 0, half: 1 }; this.view = null;
    this.insets = { top: 0, bottom: 0 };
    this.turn = null; this.dirty = true;
    this.level = this.run = this.moved = 0; this.low = this.fixed = false; this.skip = 4; this.dpr = 1;

    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    this.phone = matchMedia('(pointer: coarse)').matches;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.Fog(0, 5, 12); this.scene.background = new THREE.Color();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.5, 30);
    Object.assign(this, buildScene(this.scene, r, H, this.phone));

    this.scratch = document.createElement('canvas');
    this.scratch.width = this.scratch.height = 1;
    this.edges();
    const flat = [this.leaf(), this.leaf()];
    this.slots = { left: flat[0].front, right: flat[1].back }; flat[0].back.mesh.visible = flat[1].front.mesh.visible = false; this.flat = flat;
    this.leaves = Array.from({ length: this.phone ? 4 : 6 }, () => this.leaf());
    this.setTheme(theme);
    this.settle();

    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('webglcontextrestored', () => {
      // The pages were drawn on one shared canvas, so an old texture would come back with the wrong page: start from plain paper.
      for (const e of [...this.pool]) this.drop(e);
      this.small?.dispose(); this.small = null;
      this.refresh(); this.relight(); this.shadows = true; this.redraw();
    });
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    this.input();
    document.addEventListener('visibilitychange', () => { this.skip = 3; });   // the time spent away is not lag
    this.last = 0; this.awake = performance.now();
    for (const type of ['pointermove', 'pointerdown', 'keydown', 'focus']) addEventListener(type, () => { this.awake = performance.now(); }, { passive: true });
    this.addEventListener('closed', () => { this.awake = performance.now(); });
    r.setAnimationLoop(t => this.frame(t));
  }

  // ---------- geometry ----------
  sheets() { return [this.slots.left, this.slots.right, ...this.leaves.flatMap(l => [l.front, l.back])]; }
  /** One sheet of paper: two faces that share their points. */
  leaf() {
    const pos = new THREE.BufferAttribute(new Float32Array((COLS + 1) * (ROWS + 1) * 3), 3);
    return { pos, front: this.sheet(false, pos), back: this.sheet(true, pos) };
  }
  sheet(back, pos) {
    const g = new THREE.BufferGeometry(), n = (COLS + 1) * (ROWS + 1);
    const uv = new Float32Array(n * 2), idx = [];
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= COLS; i++) {
      const at = j * (COLS + 1) + i, u = i / COLS;
      uv[at * 2] = back ? u : 1 - u; uv[at * 2 + 1] = 1 - j / ROWS;
      if (i < COLS && j < ROWS) {
        const b = at + 1, c = at + COLS + 1, d = c + 1;
        if (back) idx.push(at, c, b, b, c, d); else idx.push(at, b, c, b, d, c);
      }
    }
    g.setAttribute('position', pos);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);   // it moves; never cull it or miss a tap
    const u = {
      uHi: { value: Array.from({ length: MAX_BOXES }, () => new THREE.Vector4()) }, uHiN: { value: 0 },
      uCov: { value: Array.from({ length: MAX_COVERS }, () => new THREE.Vector4()) }, uCovN: { value: 0 },
      uWord: { value: new THREE.Vector4(0, 0, 0, 0) },
      uHiMul: { value: new THREE.Color() }, uHiAdd: { value: new THREE.Color() }, uWoMul: { value: new THREE.Color() }, uWoAdd: { value: new THREE.Color() },
      uPaper: { value: new THREE.Color() }, uTip: { value: new THREE.Vector2(0, 0) },
    };
    const m = new THREE.MeshBasicMaterial({ map: this.blankTexture(), toneMapped: false, fog: false });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float shade; varying float vShade; varying vec2 vP;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvShade = shade; vP = vec2(uv.x, 1.0 - uv.y);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying float vShade; varying vec2 vP;
        uniform vec4 uHi[${MAX_BOXES}]; uniform int uHiN; uniform vec4 uCov[${MAX_COVERS}]; uniform int uCovN; uniform vec4 uWord;
        uniform vec3 uHiMul, uHiAdd, uWoMul, uWoAdd, uPaper; uniform vec2 uTip;
        bool inBox(vec4 b) { return vP.x > b.x && vP.y > b.y && vP.x < b.z && vP.y < b.w; }`)
        .replace('#include <map_fragment>', `#include <map_fragment>
        for (int i = 0; i < ${MAX_COVERS}; i++) { if (i >= uCovN) break; if (inBox(uCov[i])) { diffuseColor.rgb = uPaper; break; } }
        for (int i = 0; i < ${MAX_BOXES}; i++) { if (i >= uHiN) break; if (inBox(uHi[i])) { diffuseColor.rgb = diffuseColor.rgb * uHiMul + uHiAdd; break; } }
        if (inBox(uWord)) diffuseColor.rgb = diffuseColor.rgb * uWoMul + uWoAdd;
        float outX = ${back ? 'vP.x' : '1.0 - vP.x'};
        diffuseColor.rgb *= vShade * (1.0 - uTip.y * (1.0 - smoothstep(uTip.x - 0.12, uTip.x + 0.3, outX)));`);
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.castShadow = !back; m.shadowSide = THREE.DoubleSide;
    this.scene.add(mesh);
    return { mesh, u, back, page: 0 };
  }

  blankTexture() {
    return this.blank ??= (() => {
      const c = document.createElement('canvas'); c.width = c.height = 4;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
  }

  /** Height of the resting page above the lectern, at distance u from the spine. */
  rest(u, thick) { return FLOOR + 0.002 + thick * (1 - Math.exp(-u / this.gutter)); }
  /** Set how much of the book lies on each side, and the cover. open: 0 closed, 1 open. */
  body(read, open = 1) {
    this.thick = { right: 0.006 + THICK * read, left: 0.006 + THICK * (1 - read) };
    this.gutter = mix(0.002, 0.022, smooth(open));
    this.setCover(open, mix(FLOOR + 0.012 + THICK, FLOOR, smooth(open * 1.15)));
    this.buildBlocks();
  }
  readPart(n) { return clamp((rightOf(n) - 1) / PAGES, 0, 1); }

  /** Bend a leaf: t = 0 lies on the left, t = 1 lies on the right. */
  pose(leaf, t, liftL = 0, liftR = liftL) {
    const pos = leaf.pos, sf = leaf.front.mesh.geometry.attributes.shade, sb = leaf.back.mesh.geometry.attributes.shade, { left, right } = this.thick;
    const p = pos.array, f = sf.array, b = sb.array, sin = Math.sin(Math.PI * t), G = this.gutter, flat = t <= 0 || t >= 1, W = COLS + 1;
    const near = this.near ??= new Float64Array(W), ao = this.ao ??= Float64Array.from({ length: W }, (_, i) => 1 - 0.32 * Math.exp(-i / COLS / 0.02));
    for (let i = 0; i < W; i++) near[i] = Math.exp(-i / COLS / G);
    for (let j = 0; j <= ROWS; j++) {
      const z = (j / ROWS - 0.5) * H, row = j * W;
      if (flat && j) {                                         // every row of a flat page is the same
        p.copyWithin(row * 3, 0, W * 3); f.copyWithin(row, 0, W); b.copyWithin(row, 0, W);
        for (let i = 0; i < W; i++) p[(row + i) * 3 + 2] = z;
        continue;
      }
      const tt = clamp(t + 0.09 * sin * (j / ROWS - 0.5), 0, 1), bend = 1.25 * Math.PI * tt * (1 - tt) * 2, lift = mix(liftL, liftR, tt) + FLOOR + 0.002, thick = mix(left, right, tt), slope = mix(left, -right, tt) / G;
      let x = 0, y = 0;
      for (let i = 0; i < W; i++) {
        const at = row + i, a = Math.PI * tt + bend * (0.5 - i / COLS);
        if (i) { x -= Math.cos(a) / COLS; y += Math.sin(a) / COLS; }
        p[at * 3] = x; p[at * 3 + 1] = y + lift + thick * (1 - near[i]); p[at * 3 + 2] = z;
        // Light from the upper left. A flat page is exactly 1, so the paper keeps its colour.
        const n = a + Math.atan(near[i] * slope) * 0.6, lit = (Math.sin(n) * -0.33 + Math.cos(n) * 0.944) / 0.944;
        f[at] = Math.min(1, 0.55 + 0.45 * clamp(lit, 0, 1)) * ao[i]; b[at] = Math.min(1, 0.55 + 0.45 * clamp(-lit, 0, 1)) * ao[i];
      }
    }
    pos.needsUpdate = sf.needsUpdate = sb.needsUpdate = true;
  }

  edges() {
    const e = this.edgeCanvas = document.createElement('canvas'); e.width = 4; e.height = 64;
    this.edgeTex = new THREE.CanvasTexture(e); this.edgeTex.colorSpace = THREE.SRGBColorSpace; this.edgeTex.wrapT = THREE.RepeatWrapping;
    this.blocks = [-1, 1].map(side => {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ map: this.edgeTex, emissive: 0xffffff, emissiveMap: this.edgeTex, emissiveIntensity: 0.55, side: THREE.DoubleSide, roughness: 0.95 }));
      m.frustumCulled = false; m.castShadow = m.receiveShadow = true; this.scene.add(m); return { m, side };
    });
  }
  buildBlocks() {
    for (const b of this.blocks) {
      const { m, side } = b, T = side < 0 ? this.thick.left : this.thick.right, rows = [H / 2 - 0.002, -H / 2 + 0.002], N = 25;
      if (!b.pos) {                                          // two long strips and one at the outer edge
        const idx = [], strip = (base, n) => { for (let i = 0; i < n - 1; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
        strip(0, N); strip(N * 2, N); strip(N * 4, 2);
        b.pos = new THREE.BufferAttribute(new Float32Array((N * 4 + 4) * 3), 3); b.uv = new THREE.BufferAttribute(new Float32Array((N * 4 + 4) * 2), 2);
        m.geometry.setAttribute('position', b.pos); m.geometry.setAttribute('uv', b.uv); m.geometry.setIndex(idx);
      }
      let at = 0;
      const put = (x, y, z) => { b.pos.setXYZ(at, x, y, z); b.uv.setXY(at++, 0, (y - FLOOR) * 60); b.pos.setXYZ(at, x, FLOOR, z); b.uv.setXY(at++, 0, 0); };
      for (const z of rows) for (let i = 0; i < N; i++) { const u = (i / (N - 1)) ** 2 * 0.998; put(side * u, this.rest(u, T) - 0.002, z); }
      const y = this.rest(1, T) - 0.002; put(side * 0.998, y, -H / 2 + 0.002); put(side * 0.998, y, H / 2 - 0.002);
      b.pos.needsUpdate = b.uv.needsUpdate = true; m.geometry.computeVertexNormals();
      m.visible = side < 0 || T > 0.0065;
    }
  }

  // ---------- pages ----------
  setTheme(t) {
    this.theme = t; this.scene.background.set(t.room); this.scene.fog.color.set(t.room); this.renderer.toneMappingExposure = t.light; this.lining.color.set(t.dark ? 0x4a4a44 : 0xffffff);
    const b = this.blankTexture(), c = b.image.getContext('2d'); c.fillStyle = t.paper; c.fillRect(0, 0, 4, 4); b.needsUpdate = true;
    const e = this.edgeCanvas.getContext('2d'); e.fillStyle = t.edge; e.fillRect(0, 0, 4, 64);
    e.fillStyle = 'rgba(0,0,0,.16)'; for (let y = 0; y < 64; y += 8) e.fillRect(0, y, 4, 3); this.edgeTex.needsUpdate = true;
    for (const { u } of this.sheets()) {
      u.uHiMul.value.set(t.hiMul); u.uHiAdd.value.set(t.hiAdd); u.uWoMul.value.set(t.woMul); u.uWoAdd.value.set(t.woAdd); u.uPaper.value.set(t.paper);
    }
    this.redraw();
  }
  /** Draw every page again: new theme, new colours, or a restored graphics context. */
  redraw() {
    this.fitTextures();
    this.epoch = (this.epoch ?? 0) + 1; this.failed.clear();
    for (const e of this.pool) e.stale = true;
    this.pump(); this.invalidate();
  }
  /** Ask again for pages that could not be loaded. */
  retry() { this.failed.clear(); this.pump(); }
  get missing() { return this.visiblePages().some(n => this.failed.has(n)); }
  /** Texture size that suits the screen and the zoom: too large blurs small text, too small blurs zoomed text. */
  fitTextures() {
    if (!this.h) return false;
    const half = this.goal.half; this.goal.half = this.isSingle ? 0.515 : 1.06; const unit = this.unit; this.goal.half = half;
    const need = unit * this.goal.zoom * this.dpr * 1.2;
    const sizes = [768, 1024, 1280, 1536, ...(this.phone ? [] : [2048, 2560])].filter(v => v <= this.renderer.capabilities.maxTextureSize / ASPECT);
    let w = sizes.find(v => v >= need) ?? sizes.at(-1);
    // A slow device keeps one size: loading all pages again for a closer look would stop everything for seconds.
    if (this.lite) w = this.phone ? Math.max(Math.min(w, 1536), this.scratch.width > 1536 ? 0 : this.scratch.width) : 1536;
    if (w === this.scratch.width) return false;
    this.scratch.width = w; this.scratch.height = Math.round(w * ASPECT);
    this.poolSize = w > 2048 || this.lite ? 6 : this.phone && w > 1280 ? 6 : 8;
    // The size of a texture is fixed once it is on the graphics card. Keep the old ones on show until replaced.
    for (const e of this.pool) { e.stale = true; e.old = true; }
    this.epoch = (this.epoch ?? 0) + 1;
    return true;
  }
  wanted() {
    const r = rightOf(this.page), list = [];
    for (const s of this.sheets()) if (s.page && s.mesh.visible) list.push(s.page);
    for (const k of [r, r + 1, r + 2, r + 3, r - 1, r - 2]) list.push(k);
    return [...new Set(list)].filter(n => n >= 1 && n <= PAGES).slice(0, this.poolSize);
  }
  missingPage() { return this.wanted().find(n => !this.failed.has(n) && !this.pool.some(e => e.page === n && !e.stale)); }
  async pump() {
    if (this.pumping) {   // a slow page that is no longer the first one needed must not hold up the others
      if (this.loading && this.missingPage() !== this.loading.n) this.loading.stop.abort();
      return;
    }
    this.pumping = true; let waited = 0;
    try {
      for (;;) {
        if (!this.h) break;
        const n = this.missingPage();
        if (!n) break;
        // Drawing a page takes time. One that is not on show waits until nothing moves.
        if (!this.sheets().some(s => s.page === n && s.mesh.visible)) {
          if (this.moving) { await new Promise(r => setTimeout(r, 80)); if (this.moving && (waited += 80) < 4000) continue; }
        }
        waited = 0;
        const epoch = this.epoch, { stop } = this.loading = { n, stop: new AbortController() };
        try {
          const art = await this.draw(this.scratch, n, stop.signal, this.lite ? () => this.breathe(n, stop.signal) : undefined);
          this.loading = null;
          if (epoch !== this.epoch) continue;
          let e = this.pool.find(e => e.page === n);
          if (e?.old) { this.drop(e); e = null; }
          for (const x of [...this.pool]) if (!e && this.pool.length >= this.poolSize && (x.old || this.pool.length > this.poolSize) && !this.wanted().includes(x.page)) this.drop(x);
          if (!e && this.pool.length < this.poolSize) {
            const t = this.lite ? new THREE.DataTexture(null, this.scratch.width, this.scratch.height) : new THREE.CanvasTexture(this.scratch); t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
            if (this.lite) { t.flipY = t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.source.dataReady = false; t.needsUpdate = true; }
            this.pool.push(e = { t });
          }
          if (!e) { const w = this.wanted(); e = this.pool.find(e => !w.includes(e.page)); }
          if (!e) break;
          this.arts.delete(e.page);
          if (this.lite) { if (e.page !== n) e.page = -1; await this.send(e.t, n); } else { e.t.needsUpdate = true; this.renderer.initTexture(e.t); }
          e.page = n; e.stale = epoch !== this.epoch; this.skip = 1;
          if (e.stale) continue;
          this.arts.set(n, art);
          this.refresh();
          this.dispatchEvent(new CustomEvent('drawn', { detail: n }));
        } catch (err) {
          this.loading = null;
          if (stop.signal.aborted) continue;
          console.error('page', n, err); this.failed.add(n);
          this.dispatchEvent(new CustomEvent('pageerror', { detail: n }));
        }
        await new Promise(r => setTimeout(r, this.turn ? 60 : 0));
      }
    } finally { this.pumping = false; }
  }
  /** Wait for the next picture. Returns until when there is time to work: longer for a page that is awaited while nothing moves. */
  async breathe(n, signal) {
    await new Promise(r => { const t = setTimeout(r, 100); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r); }); });
    signal?.throwIfAborted();
    return performance.now() + (this.moving ? 5 : 14);
  }
  /** Load the drawn page into the graphics card in strips. All at once stops a slow device for a second. */
  async send(t, n) {
    const { width: W, height } = this.scratch, c = this.scratch.getContext('2d'), rows = 96;
    this.renderer.initTexture(t); t.generateMipmaps = false;
    for (let y = 0, until = 0; y < height; y += rows) {
      if (performance.now() > until) until = await this.breathe(n);
      const h = Math.min(rows, height - y), strip = new THREE.DataTexture(c.getImageData(0, y, W, h).data, W, h);
      if (y + h >= height) t.generateMipmaps = true;
      this.renderer.copyTextureToTexture(strip, t, null, new THREE.Vector2(0, height - y - h));
    }
  }
  get moving() { return !!this.turn || this.run > 1; }
  drop(e) { e.t.dispose(); this.pool.splice(this.pool.indexOf(e), 1); this.arts.delete(e.page); }
  setSlot(slot, n) {
    slot.page = n >= 1 && n <= PAGES ? n : 0;
    slot.mesh.visible = true;
  }
  /** Give each sheet its texture and its marks. */
  refresh() {
    for (const s of this.sheets()) {
      const e = this.pool.find(e => e.page === s.page);
      s.mesh.material.map = e?.t ?? this.blankTexture();
      const art = e && this.arts.get(s.page), { ayah, word, cover } = this.marks;
      const put = (list, count, match, find = boxes) => {
        const b = art && match ? find(art, match).slice(0, list.value.length) : [];
        b.forEach((v, i) => list.value[i].set(...v)); count.value = b.length;
      };
      put(s.u.uHi, s.u.uHiN, ayah && (w => w.s === ayah[0] && w.a === ayah[1]));
      put(s.u.uCov, s.u.uCovN, cover, covers);
      const wb = art && word ? boxes(art, w => w.s === word[0] && w.a === word[1] && w.w === word[2], 0.003)[0] : null;
      s.u.uWord.value.set(...(wb ?? [0, 0, 0, 0]));
    }
    this.invalidate();
  }
  mark(m) { Object.assign(this.marks, m); this.refresh(); }

  // ---------- turning ----------
  get single() { return this.isSingle; }
  settle() {
    this.turn = null;
    const r = rightOf(this.page), { left, right } = this.slots;
    for (const l of this.leaves) for (const f of [l.front, l.back]) { f.mesh.visible = false; f.page = 0; }
    this.body(this.closed ? 0 : this.readPart(this.page), this.closed ? 0 : 1);
    this.setSlot(left, r + 1); this.setSlot(right, r);
    if (this.closed) left.mesh.visible = right.mesh.visible = false;
    this.pose(this.flat[0], 0); this.pose(this.flat[1], 1);
    left.u.uTip.value.set(0, 0); right.u.uTip.value.set(0, 0);
    this.aim(); this.refresh(); this.pump(); this.shadows = true;
  }
  restX(n) { return this.isSingle ? (isRight(n) ? 0.5 : -0.5) : 0; }

  target(dir) {
    const n = this.isSingle ? this.page + dir : rightOf(this.page) + 2 * dir;
    return clamp(n, 1, PAGES);
  }
  step(dir) {
    if (this.closed) { if (dir > 0) this.open(); return; }
    if (this.turn) this.finish();
    const n = this.target(dir);
    if (n !== this.page && !(dir < 0 && this.page <= 2 && rightOf(n) === rightOf(this.page) && !this.isSingle)) this.go(n);
    else if (dir < 0) this.close();
  }
  /** Go to a page. A near page turns one leaf, a far one lets several leaves run. */
  go(n, animate = true) {
    n = clamp(Math.round(n), 1, PAGES);
    if (this.turn) this.finish();
    if (this.closed) { this.page = n; this.open(animate); return; }
    if (n === this.page) return;
    if (!animate || !this.turn3d) { this.commit(n); return; }
    this.begin(n, Math.abs(rightOf(n) - rightOf(this.page)) > 6 ? this.running - 1 : 1); this.turn.auto = 1;
  }
  open(animate = true) {
    if (!this.closed || this.turn) return;
    this.dispatchEvent(new CustomEvent('opening'));
    if (!animate || !this.turn3d) { this.closed = false; this.lean = { yaw: 0, pitch: 0 }; this.commit(this.page); this.dispatchEvent(new CustomEvent('opened')); return; }
    this.cover('open'); this.turn.auto = 1;
  }
  close() {
    if (this.closed) return;
    if (this.turn) this.finish();
    this.dispatchEvent(new CustomEvent('closing'));
    if (!this.turn3d) { this.closed = true; this.commit(this.page); this.dispatchEvent(new CustomEvent('closed')); return; }
    this.cover('close'); this.turn.p = this.turn.from = 1; this.turn.auto = -1; this.applyTurn();
  }
  get running() { return this.lite ? 3 : this.leaves.length; }      // leaves that run together
  /** Opening swings the cover and lets leaves run to the page. Closing is the same, backwards. */
  cover(kind) {
    const r = rightOf(this.page), N = this.running;
    this.turn = { kind, n: this.page, dir: 1, p: 0, from: 0, auto: 0, N, time: kind === 'open' ? 2.3 : 1.5 };
    this.lean = { yaw: 0, pitch: 0 }; this.orbit = { yaw: 0, pitch: 0 };
    this.dress(0, r, r + 1, 0); this.closed = kind === 'close'; this.aim(); this.closed = kind === 'open';
    this.applyTurn(); this.refresh(); this.pump();
  }
  /** Put pages on the faces of the leaves: from/to are right-hand pages, 0 is plain paper. */
  dress(oldRight, newRight, leftStatic, rightStatic, dir = 1, oldLeft = 0, newLeft = 0) {
    const N = this.turn.N;
    this.leaves.forEach((l, i) => {
      const on = i < N; l.front.mesh.visible = l.back.mesh.visible = on; if (!on) { l.front.page = l.back.page = 0; return; }
      const first = i === 0, last = i === N - 1;
      this.setSlot(l.front, dir > 0 ? (first ? oldLeft : 0) : (last ? newLeft : 0));
      this.setSlot(l.back, dir > 0 ? (last ? newRight : 0) : (first ? oldRight : 0));
    });
    this.setSlot(this.slots.left, leftStatic); this.setSlot(this.slots.right, rightStatic);
  }
  begin(n, N = 1) {
    const from = rightOf(this.page), to = rightOf(n), dir = Math.sign(n - this.page), flip = from !== to;
    this.turn = { kind: flip ? 'flip' : 'pan', n, dir, p: 0, from: 0, auto: 0, N, flip, x0: this.restX(this.page), x1: this.restX(n), r0: this.readPart(this.page), r1: this.readPart(n), time: flip ? 0.55 + 0.11 * (N - 1) : 0.26 };
    this.failed.clear();
    if (flip) {
      this.dress(from, to, dir > 0 ? to + 1 : from + 1, dir > 0 ? from : to, dir, from + 1, to + 1);
      this.applyTurn();
    }
    this.refresh(); this.pump();
  }
  applyTurn() {
    const T = this.turn, p = T.p, N = T.N, { left, right } = this.slots;
    if (T.kind !== 'pan') {
      const covering = T.kind !== 'flip';
      let read, open = 1;
      if (covering) { open = ease(clamp(p / 0.52, 0, 1)); read = this.readPart(T.n) * smooth((p - 0.38) / 0.62); } else read = mix(T.r0, T.r1, smooth(p));
      // One leaf hardly changes the two stacks, so they are only rebuilt when it shows.
      const heavy = covering || T.read === undefined || Math.abs(read - T.read) > 0.004;
      if (heavy) { this.body(read, open); T.read = read; }
      let shadeL = 0, shadeR = 0, tipL = 0, tipR = 0, landed = false;
      for (let i = 0; i < N; i++) {
        const q = covering ? clamp((p - 0.3 - i * 0.32 / N) / (0.7 - 0.32 * (N - 1) / N), 0, 1) : N === 1 ? p : clamp(p * (1 + (N - 1) * 0.2) - i * 0.2, 0, 1);
        const e = covering || N > 1 ? ease(q) : q, t = T.dir > 0 ? e : 1 - e;
        const up = 0.0016, late = up * (i + 1), early = up * (N - i);
        this.pose(this.leaves[i], t, T.dir > 0 ? early : late, T.dir > 0 ? late : early);
        if (t > 0.98 || (T.dir < 0 && t > 0.5)) landed = true;
        const x = -Math.cos(Math.PI * t), amt = 0.36 * Math.sin(Math.PI * t);
        if (x < 0.25 && amt * clamp(1 - x * 4, 0, 1) > shadeL) { shadeL = amt * clamp(1 - x * 4, 0, 1); tipL = Math.max(0, -x); }
        if (x > -0.25 && amt * clamp(1 + x * 4, 0, 1) > shadeR) { shadeR = amt * clamp(1 + x * 4, 0, 1); tipR = Math.max(0, x); }
      }
      if (heavy) { this.pose(this.flat[0], 0); this.pose(this.flat[1], 1); }
      left.u.uTip.value.set(tipL, shadeL); right.u.uTip.value.set(tipR, shadeR);
      if (covering) { right.mesh.visible = landed && open > 0.99; this.blocks[1].m.visible = right.mesh.visible; const on = p > 0.03; left.mesh.visible = on; for (const l of this.leaves) l.front.mesh.visible = l.back.mesh.visible = on; }
      this.shadows = true;
    }
    if (T.x0 !== undefined) { this.goal.x = mix(T.x0, T.x1, p); if (this.view) this.view.x = this.goal.x; }
    this.invalidate();
  }
  finish() {
    const T = this.turn; if (!T) return;
    if (T.kind === 'open') { this.closed = false; this.commit(T.n); this.dispatchEvent(new CustomEvent('opened')); } else if (T.kind === 'close') { this.closed = true; this.commit(T.n); this.dispatchEvent(new CustomEvent('closed')); }
    else if (T.auto >= 0) this.commit(T.n); else this.settle();
  }
  commit(n) {
    const fresh = n !== this.shownPage && (this.isSingle || rightOf(n) !== rightOf(this.shownPage ?? -9));
    this.page = this.shownPage = n; this.settle();
    if (this.closed) this.shownPage = undefined; else if (fresh) { this.goal.z = -9; this.limit(); }   // a new page starts at its first line
    this.dispatchEvent(new CustomEvent('page', { detail: n }));
  }

  // ---------- view ----------
  setInsets(top, bottom) { this.insets = { top, bottom }; this.resize(); }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    // Some TV browsers show a wider page scaled down: more pixels than the screen has would be wasted.
    const dpr = this.dpr = Math.min(devicePixelRatio * Math.min(1, visualViewport?.scale || 1), this.phone ? 3 : 2, Math.sqrt((this.phone ? 4.2e6 : 8e6) / (w * h)));
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false); this.low = false; this.skip = 2; this.small?.dispose(); this.small = null;
    this.w = w; this.h = h; this.camera.aspect = w / h;
    const was = this.isSingle; this.isSingle = w / h < 1;
    this.tall = !this.isSingle && h < 520;          // short landscape screens fit the width and scroll
    if (was !== this.isSingle) { if (this.turn) this.finish(); else this.settle(); }
    this.aim();
    if (this.tall && !this.wasTall) this.goal.z = -9;
    this.wasTall = this.tall; this.limit();
    if (!this.cinema || !this.view) this.view = { ...this.goal };
    this.placeCamera(); this.invalidate(); this.fitTextures(); this.pump();
  }
  setView3d(on) { this.view3d = on; this.orbit = { pitch: 0, yaw: 0 }; this.setZoom(1); this.aim(); this.invalidate(); }
  /** Where the camera should be for the present state. */
  aim() {
    const g = this.goal, cl = this.closed;
    if (this.cinema && !cl) { this.film(); return; }
    if (cl) { g.x = -0.5; g.z = 0; g.zoom = 1; }
    else if (!(g.zoom > 1.01) || this.isSingle) g.x = this.turn?.x0 !== undefined ? g.x : this.restX(this.page);
    g.half = cl ? (this.isSingle ? 0.68 : 0.85) : this.isSingle ? 0.515 : 1.06;
    const flat = !this.view3d || this.tall, base = cl ? 0.66 : flat ? 0.015 : this.isSingle ? 0.27 : 0.44;
    const k = cl ? 1 : clamp(1 - (g.zoom - 1) * 1.4, 0, 1);      // close up, look straight at the text
    g.pitch = clamp((base + this.orbit.pitch + (flat && !cl ? 0 : this.lean.pitch)) * k, 0.005, 1.15);
    g.yaw = ((cl ? 0.26 : 0) + this.orbit.yaw + (flat && !cl ? 0 : this.lean.yaw)) * k;
  }
  /** Cinematic view: the camera glides close over the page after the recited words, and steps back while a page turns. */
  setCinema(on) {
    if (this.cinema === on) return;
    this.cinema = on; this.shot = null; this.orbit = { pitch: 0, yaw: 0 }; this.lean = { pitch: 0, yaw: 0 };
    if (!on) { this.setZoom(1); return; }
    this.aim(); this.invalidate(); if (this.fitTextures()) this.pump();
  }
  film() {
    const g = this.goal, T = this.turn, s = (this.reel ?? 0), still = this.calm || this.level > LITE + 1;   // a slow device rests between words, and is sharp then
    g.half = this.isSingle ? 0.515 : 1.06;
    g.pitch = still ? 0.2 : 0.4 + 0.07 * Math.sin(s / 7); g.yaw = still ? 0 : 0.1 * Math.sin(s / 11);
    if (T) { g.zoom = 1; g.z = 0; if (T.x0 === undefined) g.x = this.restX(this.page); return; }
    const at = this.shot && this.place(this.shot);
    g.zoom = clamp(this.w / this.unit / (this.isSingle ? 0.68 : 1.15), 1, 3.5);
    const middle = this.shot?.x0 ?? (isRight(this.page) ? 0 : -1);
    g.x = mix(middle + 0.5, at?.x ?? middle + 0.5, this.isSingle ? 0.78 : 0.6); g.z = clamp(at?.z ?? -H / 4, -H * 0.42, H * 0.42);
  }
  /** Where a word is on the open pages. Without word timings, the share of the ayah that has been recited. */
  place(shot) {
    const { s, a, word, part } = shot;
    for (const slot of [this.slots.left, this.slots.right]) {
      const art = this.arts.get(slot.page); if (!art || !slot.mesh.visible) continue;
      if (shot.art === art) return shot.at;
      const all = boxes(art, w => w.s === s && w.a === a), b = word ? boxes(art, w => w.s === s && w.a === a && w.w === word) : all;
      if (!b.length) continue;
      let row = b[0], x = (row[0] + row[2]) / 2;
      if (!word) {                                        // walk along the lines of the ayah, right to left
        let left = part * b.reduce((n, r) => n + r[2] - r[0], 0);
        row = b.find(r => (left -= r[2] - r[0]) <= 0) ?? b.at(-1); x = clamp(row[0] - Math.min(0, left), row[0], row[2]);
      }
      shot.art = art; shot.x0 = slot.back ? 0 : -1;
      return shot.at = { x: shot.x0 + x, z: ((row[1] + row[3]) / 2 - 0.5) * H };
    }
    return null;
  }
  /** Distance at which the book just fits between the bars. */
  distance(v) {
    const tan = Math.tan(this.camera.fov * Math.PI / 360), free = clamp((this.h - this.insets.top - this.insets.bottom) / this.h, 0.3, 1);
    const tx = tan * this.w / this.h * 0.985, ty = tan * free * (this.closed ? 0.8 : 0.985), sp = Math.sin(v.pitch), cp = Math.cos(v.pitch), sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    let d = 0;
    for (const px of [-v.half, v.half]) for (const pz of [-H / 2 - 0.03, H / 2 + 0.03]) {
      const x = px * cy - pz * sy, z = px * sy + pz * cy;               // turned into the camera's frame
      const up = -z * cp, toward = z * sp;                              // above the middle, and nearer to the eye
      d = Math.max(d, Math.abs(x) / tx + toward, this.tall ? 0 : Math.abs(up) / ty + toward);
    }
    return d;
  }
  get unit() { return this.h ? this.h / (2 * Math.tan(this.camera.fov * Math.PI / 360) * this.distance(this.goal)) : 0; }
  limit() {
    if (this.closed || this.cinema) return;
    const g = this.goal, u = this.unit * g.zoom, freeH = (this.h - this.insets.top - this.insets.bottom) / u, freeW = this.w / u;
    const z = g.zoom > 1.01 || this.tall ? Math.max(0, (H + (this.tall ? 0.2 : 0.05) - freeH) / 2) : 0; g.z = clamp(g.z, -z, z);
    if (g.zoom > 1.01) {
      const c = this.isSingle ? this.restX(this.page) : 0, m = Math.max(0, ((this.isSingle ? 1.02 : 2.04) - freeW) / 2); g.x = clamp(g.x, c - m, c + m);
    } else if (!this.turn) g.x = this.restX(this.page);
  }
  get zoomed() { return this.goal.zoom > 1.01; }
  setZoom(z, px = this.w / 2, py = this.h / 2) {
    if (this.closed) return;
    const g = this.goal, old = g.zoom, u = this.unit; z = clamp(z, 1, 4);
    const k = 1 / (u * old) - 1 / (u * z);
    g.x += (px - this.w / 2) * k; g.z += (py - this.h / 2) * k; g.zoom = z;
    this.aim(); this.limit(); this.invalidate();
    clearTimeout(this.sharpen); this.sharpen = setTimeout(() => { if (this.fitTextures()) this.pump(); }, 350);
  }
  pan(dx, dy) { const u = this.unit * this.goal.zoom; this.goal.x -= dx / u; this.goal.z -= dy / u; this.limit(); this.invalidate(); }
  turnView(dx, dy) {
    this.orbit.yaw = clamp(this.orbit.yaw - dx * 0.004, -0.9, 0.9); this.orbit.pitch = clamp(this.orbit.pitch - dy * 0.004, -0.6, 0.8);
    this.aim(); this.invalidate();
  }
  placeCamera() {
    const c = this.camera, v = this.view, d = this.distance(v) / v.zoom, y = 0.08;
    const sp = Math.sin(v.pitch), cp = Math.cos(v.pitch), sy = Math.sin(v.yaw), cy = Math.cos(v.yaw);
    c.position.set(v.x + d * sp * sy, y + d * cp, v.z + d * sp * cy);
    c.up.set(-sy * cp, sp, -cy * cp); c.lookAt(v.x, y, v.z);
    c.near = Math.max(0.05, d - 2.6); c.far = d + 14;
    this.scene.fog.near = d + 0.9; this.scene.fog.far = d + 5.5;
    c.setViewOffset(this.w, this.h, 0, this.closed ? 0 : (this.insets.bottom - this.insets.top) / 2, this.w, this.h);
  }
  invalidate() { this.dirty = true; }

  // ---------- speed ----------
  // Always starts at the best quality. When movement really lags, only the moving picture is lowered: a still page is
  // drawn at full resolution again, so the text stays sharp.
  measure(gap) {
    if (this.skip > 0) { this.skip--; return; }        // a page was just drawn or the size changed: not the usual speed
    if (gap > 3000 || document.hidden) return;
    const g = this.gaps ??= []; g.push(gap);
    if (g.length < 24 && !(g.length >= 3 && g.reduce((a, b) => a + b) > 700)) return;
    g.sort((a, b) => a - b); const most = g.slice(0, Math.max(1, Math.floor(g.length * 0.85))), usual = most.reduce((a, b) => a + b) / most.length; this.gaps = [];   // without the odd long one
    if (this.level === 0) this.before = usual;
    if (usual < 21.5) {                                 // close to 50 pictures a second or more
      this.slowOnce = false;
      // Smooth for a while: the device may only have been busy, so try a better picture. A level that lagged twice is left alone.
      this.smooth = usual < 19 ? (this.smooth ?? 0) + 1 : 0;
      if (this.level > Math.max(this.floor ?? 0, this.lite ? LITE : 0) && this.smooth >= 8) { this.raised = this.level - 1; this.setLevel(this.raised); }
      return;
    }
    if (this.raised === this.level) this.floor = this.level + 1;
    if ((usual < 60 || !this.lite) && !this.slowOnce) { this.slowOnce = true; return; }   // a little slow: only when it lasts
    this.slowOnce = false;
    // The simple light is only for devices that stay slow with half the pixels. One that is not limited by its pixels, such as
    // a phone that saves its battery, keeps the best picture.
    const half = this.level === LITE - 1, stuck = this.before && usual > this.before * 0.85;
    if (half && !stuck && usual < 34) return;
    if (this.level < LEVELS.length - 1 && !(half && stuck)) this.setLevel(Math.min(this.level < LITE - 1 ? LITE - 1 : LEVELS.length - 1, this.level + (usual > 60 ? 2 : 1)));
    else if (stuck) { this.setLevel(0); this.fixed = true; }   // lowering did not help, so keep the best
  }
  /**
   * Finds the right quality behind the loading screen, before anything is seen: draws the mushaf and times the graphics
   * card, going down until a picture is quick enough for smooth movement. The best of a few tries counts, so other work
   * at the start is not taken for a slow device.
   */
  async test(step = () => {}) {
    if (!this.w) return;
    const r = this.renderer, gl = r.getContext(), pixel = new Uint8Array(4);
    const time = () => {
      const t = performance.now(); r.shadowMap.needsUpdate = true; this.paint();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);      // waits until the picture is really finished
      return performance.now() - t;
    };
    const rest = () => new Promise(done => setTimeout(done));
    this.testing = true;
    try {
      this.placeCamera(); time(); await step(0.4);                      // the first one also prepares the graphics card
      const end = performance.now() + 4000;
      for (;;) {
        let ms = Infinity;
        for (let i = 0; i < 5 && ms > SLOW && !(i > 1 && ms > SLOW * 3); i++) { await rest(); ms = Math.min(ms, time()); }
        if (ms <= SLOW || this.level === LEVELS.length - 1) break;
        if (!this.lite) {                                               // a strong device can be busy at the start: ask again
          for (let i = 0; i < 4 && ms > SLOW; i++) { await new Promise(done => setTimeout(done, 120)); time(); ms = Math.min(ms, time()); }
          if (ms <= SLOW) break;
        }
        const want = LEVELS[this.level].pixels * QUICK / ms, next = LEVELS.findIndex((l, i) => i > this.level && (l.pixels <= want || l.lite && !this.lite));
        this.setLevel(next < 0 ? LEVELS.length - 1 : LEVELS[next].lite && this.level < LITE - 1 && ms < 120 ? LITE - 1 : next);
        if (this.level === LEVELS.length - 1 || performance.now() > end) break;
        time(); await step(0.4 + 0.5 * this.level / LEVELS.length);
      }
      // Draw everything once, also what is hidden now: the first time is slow, and would show as a pause when the mushaf opens.
      const hidden = []; this.scene.traverse(o => { if (o.isMesh && !o.visible) { hidden.push(o); o.visible = true; } });
      try { time(); } finally { for (const o of hidden) o.visible = false; }
    } finally { this.testing = false; this.gaps = []; this.skip = 4; this.invalidate(); }
  }
  setLevel(n) {
    this.level = n; this.gaps = []; this.skip = 2; this.smooth = 0;
    const { shadow } = this.key; this.shadowSize ??= shadow.mapSize.x;
    shadow.mapSize.setScalar(Math.min(this.shadowSize, LEVELS[n].shadow)); shadow.map?.dispose(); shadow.map = null; this.shadows = true;
    const { lite } = LEVELS[n], was = this.lite;
    this.lite = lite; this.setLite(lite); document.documentElement.classList.toggle('lite', lite);
    if (!!was !== lite) {
      // On a slow device the processor draws the pages: its graphics card would need a second for the letters of one page.
      this.scratch = document.createElement('canvas'); this.scratch.width = this.scratch.height = 1; this.scratch.getContext('2d', { willReadFrequently: lite });
      if (this.fitTextures()) this.pump();
    }
    this.small?.dispose(); this.small = null; this.low = n > 0;
  }
  /** An image for this share of the canvas's pixels, with finished colours exactly as on the canvas. */
  image(share, samples) {
    const t = new THREE.WebGLRenderTarget(...[this.canvas.width, this.canvas.height].map(v => Math.max(1, Math.round(v * Math.sqrt(share)))), { samples });
    t.isXRRenderTarget = true; this.renderer.initRenderTarget(t); t.texture.colorSpace = THREE.SRGBColorSpace;   // only now, so that it is a plain image
    return t;
  }
  /**
   * A strong device that was only busy for a while must get its best picture back. While the page rests, the full light is
   * timed out of sight, a few times at growing intervals, and the best level it can carry returns.
   */
  retest(now) {
    if (!this.level || this.fixed || this.cinema || now - this.moved < 2500 || now < (this.nextTry ??= now + 4000) || (this.tries ??= 0) >= 5 || this.pumping || document.hidden) return;
    this.nextTry = now + 10000 * 3 ** this.tries++;
    const r = this.renderer, { pixels } = LEVELS[LITE - 1], lite = this.lite, t = this.image(pixels, 4), pixel = new Uint8Array(4); let ms = Infinity;
    this.setLite(false);
    try {
      for (let i = 0; i < 6 && ms > QUICK * pixels && !(i > 1 && ms > SLOW * 2); i++) {
        const from = performance.now(); r.shadowMap.needsUpdate = true;
        r.setRenderTarget(t); r.render(this.scene, this.camera); r.readRenderTargetPixels(t, 0, 0, 1, 1, pixel); ms = Math.min(ms, performance.now() - from);
      }
    } finally { r.setRenderTarget(null); t.dispose(); this.setLite(!!lite); this.shadows = true; }
    const best = LEVELS.findIndex(l => l.pixels <= pixels * QUICK / ms);
    if (ms > SLOW * 2 && this.tries > 1) this.tries = 5;                // clearly slow, twice: leave it in peace
    if (ms > QUICK || best >= this.level) return;
    this.floor = 0; this.before = this.raised = undefined; this.setLevel(best); this.low = false; this.invalidate();
  }
  /**
   * Draws the picture. A lowered one is drawn into a smaller image and stretched over the canvas: giving the canvas itself
   * another size stops a slow device for up to half a second.
   */
  paint() {
    const r = this.renderer;
    if (!this.low) { r.render(this.scene, this.camera); return; }
    if (!this.small) {
      this.small = this.image(LEVELS[this.level].pixels, this.lite ? 0 : 4);
      this.stretch ??= (() => {
        const m = new THREE.ShaderMaterial({ uniforms: { map: { value: null } }, depthTest: false, depthWrite: false, toneMapped: false,
          vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: 'uniform sampler2D map; varying vec2 v; void main() { gl_FragColor = vec4(texture2D(map, v).rgb, 1.0); }' });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m), scene = new THREE.Scene(); mesh.frustumCulled = false; scene.add(mesh);
        return { m, scene, camera: new THREE.Camera() };
      })();
    }
    r.setRenderTarget(this.small); r.render(this.scene, this.camera); r.setRenderTarget(null);
    this.stretch.m.uniforms.map.value = this.small.texture; r.render(this.stretch.scene, this.stretch.camera);
  }

  frame(now) {
    const gap = now - this.last, dt = Math.min(this.level ? 0.25 : 0.05, gap / 1000); this.last = now;
    if (!this.view || this.testing) return;
    const T = this.turn;
    if (T?.auto) {
      T.clock = (T.clock ?? 0) + dt / T.time;
      const c = Math.min(1, T.clock), e = T.dragged ? 1 - (1 - c) ** 3 : T.kind === 'flip' && T.N === 1 || T.kind === 'pan' ? ease(c) : c;
      T.p = mix(T.from, T.auto > 0 ? 1 : 0, e);
      this.applyTurn();
      if (T.clock >= 1) this.finish();
    }
    // A slow sway lets the gilding catch the light while the mushaf is closed. It rests when nobody is there.
    if (this.closed && !T && !this.calm && now - this.awake < 12000 && !document.querySelector('dialog[open]')) {
      this.sway = (this.sway ?? 0) + dt; this.lean.yaw = 0.09 * Math.sin(this.sway / 2.6); this.aim(); this.dirty = true;
    }
    if (this.cinema && !this.closed) { this.reel = (this.reel ?? 0) + dt; this.film(); }
    const v = this.view, g = this.goal, slow = T && T.x0 === undefined || this.closed ? 3.2 : 0;
    for (const a in v) {
      const d = g[a] - v[a], k = 1 - Math.exp(-dt * (slow || (this.cinema && !(T && a === 'x') ? GLIDE[a] : 0) || (a === 'pitch' || a === 'yaw' || a === 'half' ? 6 : 16)));
      if (Math.abs(d) > 1e-4) { v[a] += d * k; this.dirty = true; } else v[a] = g[a];
    }
    if (!this.w) return;
    if (this.dirty) {
      this.run++; this.moved = now;
      if (this.run > 1) {                                // several pictures in a row: something is moving
        if (!this.fixed) this.measure(gap);
        if (this.level) this.low = true;
      }
    } else {
      this.run = 0;
      if (!this.low || now - this.moved < (this.lite ? 300 : 150)) { this.retest(now); return; }
      this.low = false;                            // at rest: one picture at full resolution
    }
    this.dirty = false; this.placeCamera();
    if (this.shadows && (this.level < 2 || !this.low || this.run % 3 === 0)) { this.renderer.shadowMap.needsUpdate = true; this.shadows = false; }
    this.paint();
  }

  // ---------- touch and mouse ----------
  input() {
    const moved = () => this.dispatchEvent(new CustomEvent('moved'));
    const el = this.canvas, pts = new Map(); let start = null, pinch = null;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', e => {
      if (e.button === 1) return;
      el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); this.touched = true;
      if (pts.size === 1) {
        if (this.turn) { if (this.turn.kind === 'flip' || this.turn.kind === 'pan') this.finish(); else { this.turn.time = 0.5; this.turn.from = this.turn.p; this.turn.clock = 0; } }
        // The screen edge belongs to the system's back gesture.
        const edge = e.pointerType === 'touch' && (e.clientX < 18 || e.clientX > innerWidth - 18);
        start = { x: e.clientX, y: e.clientY, t: e.timeStamp, mode: e.button === 2 || e.shiftKey ? 'orbit' : null, edge, trail: [] };
      } else {
        if (this.turn && this.turn === start?.turn) this.release(false);
        start = null; pinch = this.spread(pts); pinch.d0 = pinch.d;
      }
    });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('dblclick', () => { if (this.zoomed) this.setZoom(1); this.orbit = { pitch: 0, yaw: 0 }; this.aim(); this.invalidate(); });
    el.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) {
        if (e.pointerType === 'mouse' && !this.calm && !this.closed && !this.turn) { this.lean = { yaw: (e.clientX / this.w - 0.5) * -0.1, pitch: (e.clientY / this.h - 0.5) * -0.07 }; this.aim(); this.invalidate(); }
        return;
      }
      const old = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size >= 2) {
        const s = this.spread(pts);
        const zoom = Math.abs(s.d - pinch.d0) > 24 || this.zoomed;
        if (zoom) { this.setZoom(this.goal.zoom * s.d / pinch.d, s.x, s.y); this.pan(s.x - pinch.x, s.y - pinch.y); } else this.turnView(s.x - pinch.x, s.y - pinch.y);
        s.d0 = pinch.d0; pinch = s; return;
      }
      if (!start) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (start.mode === 'orbit') { this.turnView(e.clientX - old[0], e.clientY - old[1]); return; }
      if (!start.mode) {
        if (Math.hypot(dx, dy) < 9) return;
        if (this.closed || this.turn) start.mode = 'swipe';
        else if (this.zoomed) start.mode = 'pan';
        else if (Math.abs(dx) > Math.abs(dy) && !start.edge) {
          const n = this.target(dx > 0 ? 1 : -1);
          if (n !== this.page && this.turn3d) { this.begin(n); start.mode = 'turn'; start.turn = this.turn; start.x = e.clientX; } else start.mode = 'swipe';
        } else start.mode = this.tall ? 'pan' : 'none';
      }
      if (start.mode === 'pan') this.pan(this.zoomed ? e.clientX - old[0] : 0, e.clientY - old[1]);
      if (start.mode === 'turn' && this.turn === start.turn) {
        const T = this.turn, span = this.unit * (T.flip && !this.isSingle ? 1.7 : 1);
        T.p = clamp((e.clientX - start.x) * T.dir / span, 0, 1); this.applyTurn();
        start.trail.push([e.timeStamp, e.clientX]); if (start.trail.length > 6) start.trail.shift();
      }
    });
    const up = e => {
      if (!pts.delete(e.pointerId)) return;
      this.touched = pts.size > 0;
      if (pinch) { if (pts.size < 2) pinch = null; return; }
      if (!start) return;
      const s = start; start = null;
      const dx = e.clientX - s.x;
      if (s.mode === 'pan') moved();
      if (s.mode === 'turn' && this.turn && this.turn === s.turn) {
        const a = s.trail[0], b = s.trail.at(-1), v = a && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) * this.turn.dir : 0;
        const go = e.type !== 'pointercancel' && (v > 0.35 || (this.turn.p > 0.2 && v > -0.2));
        this.release(go); if (go) moved();
      } else if (s.mode === 'swipe' && Math.abs(dx) > 40 && e.type !== 'pointercancel') { this.step(dx > 0 ? 1 : -1); moved(); }
      else if (!s.mode && e.type === 'pointerup' && e.timeStamp - s.t < 600) this.tap(e.clientX, e.clientY);
    };
    const lift = e => { const was = this.touched; up(e); if (was && !this.touched) this.dispatchEvent(new CustomEvent('released')); };
    el.addEventListener('pointerup', lift); el.addEventListener('pointercancel', lift);
    el.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.setZoom(this.goal.zoom * Math.exp(-e.deltaY * 0.004), e.clientX, e.clientY);
      else if (this.zoomed || this.tall) { this.pan(-e.deltaX, -e.deltaY); moved(); }
      else if (Math.abs(e.deltaY) > 4 && e.timeStamp - (this.wheelAt ?? 0) > 450) { this.wheelAt = e.timeStamp; this.step(e.deltaY > 0 ? 1 : -1); moved(); }
    }, { passive: false });
  }
  spread(pts) {
    const [a, b] = [...pts.values()];
    return { d: Math.max(20, Math.hypot(a[0] - b[0], a[1] - b[1])), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 };
  }
  release(commit) {
    const T = this.turn; T.from = T.p; T.clock = 0; T.dragged = true; T.auto = commit ? 1 : -1;
    T.time = clamp(0.4 * (commit ? 1 - T.p : T.p), 0.12, 0.4);
  }
  tap(cx, cy) {
    if (this.closed) { this.open(); return; }
    const b = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector2((cx - b.left) / b.width * 2 - 1, 1 - (cy - b.top) / b.height * 2);
    const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera);
    let word = null;
    for (const s of [this.slots.left, this.slots.right]) {
      const hit = ray.intersectObject(s.mesh)[0], art = this.arts.get(s.page);
      if (hit) { if (art) word = wordAt(art, hit.uv.x, 1 - hit.uv.y); break; }
    }
    this.dispatchEvent(new CustomEvent('tap', { detail: { word } }));
  }
  /** When the page is larger than the screen, bring a word or an ayah into view. */
  reveal([s, a], word = 0, part = 0) {
    if (this.cinema) { this.shot = { s, a, word, part }; this.invalidate(); return; }
    if (this.closed || this.turn || this.touched || !(this.tall || this.zoomed)) return;   // never against the fingers
    for (const slot of [this.slots.left, this.slots.right]) {
      const art = this.arts.get(slot.page), all = art && boxes(art, w => w.s === s && w.a === a), b = word && art ? boxes(art, w => w.s === s && w.a === a && w.w === word) : all;
      if (!b?.length) continue;
      const g = this.goal, u = this.unit * g.zoom, halfH = (this.h - this.insets.top - this.insets.bottom) / u / 2, halfW = this.w / u / 2, x0 = slot.back ? 0 : -1;
      const top = (b[0][1] - 0.5) * H, end = (b[0][3] - 0.5) * H, mid = x0 + (b[0][0] + b[0][2]) / 2;
      if (top < g.z - halfH + 0.03 || end > g.z + halfH - 0.03) g.z = top + halfH - 0.08;
      if (this.zoomed && Math.abs(mid - g.x) > halfW - 0.05) g.x = mid;
      this.limit(); this.invalidate(); return;
    }
  }
  /** Lowest point of an ayah on the screen, 0..1 from the top, so a bar can stay off it. */
  ayahBottom([s, a]) {
    // Measured where the camera is going, not where it is on the way.
    const now = this.view; if (!now) return 0;
    this.view = { ...this.goal }; this.placeCamera(); this.camera.updateMatrixWorld();
    let low = 0;
    for (const slot of [this.slots.left, this.slots.right]) {
      const art = this.arts.get(slot.page), b = art && boxes(art, w => w.s === s && w.a === a);
      if (b?.length) { const v = new THREE.Vector3(slot.back ? 0.5 : -0.5, 0.06, (Math.max(...b.map(r => r[3])) - 0.5) * H).project(this.camera); low = (1 - v.y) / 2; break; }
    }
    this.view = now; this.placeCamera(); this.camera.updateMatrixWorld();
    return low;
  }
  visiblePages() { const r = rightOf(this.page); return this.isSingle ? [this.page] : [r, r + 1]; }
}
