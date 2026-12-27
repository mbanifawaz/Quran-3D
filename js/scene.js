// Everything around the pages: cover boards, spine, lectern, inlaid floor, lanterns and light.
// All artwork is drawn here in code, so there are no image files to load or license.
import * as THREE from '../vendor/three.module.js';

export const BOARD = 0.02;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const texture = (c, srgb) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

/** Eight-point star: two overlapping squares. */
export function star(c, x, y, r, points = 8, inner = 0.7654, turn = 0) {
  c.beginPath();
  for (let i = 0; i < points * 2; i++) { const a = turn + i * Math.PI / points, q = i % 2 ? r * inner : r; c.lineTo(x + q * Math.cos(a), y + q * Math.sin(a)); }
  c.closePath();
}
/** The classic star-and-cross pattern over a rectangle. */
export function girih(c, x, y, w, h, d) {
  const nx = Math.max(1, Math.round(w / d)), dx = w / nx, ny = Math.max(1, Math.round(h / dx)), dy = h / ny;
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { star(c, x + i * dx, y + j * dy, dx / 2); c.stroke(); star(c, x + i * dx, y + j * dy, dx / 5); c.stroke(); }
  c.restore();
}

/** Paint the same gold drawing on a colour map and on a mask (red: height, green: roughness, blue: metal). */
function gilded(w, h, base, rough, paint) {
  const col = canvas(w, h), mask = canvas(w, h), a = col.getContext('2d'), b = mask.getContext('2d');
  a.fillStyle = base; a.fillRect(0, 0, w, h);
  b.fillStyle = `rgb(110,${rough},0)`; b.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / 90; i++) {       // leather or stone grain
    const x = rnd() * w, y = rnd() * h, r = 0.6 + rnd() * 1.8, v = rnd();
    a.fillStyle = v > 0.5 ? 'rgba(255,255,255,.022)' : 'rgba(0,0,0,.05)'; a.beginPath(); a.arc(x, y, r, 0, 7); a.fill();
    b.fillStyle = v > 0.5 ? `rgba(128,${rough},0,.5)` : `rgba(88,${rough + 12},0,.5)`; b.beginPath(); b.arc(x, y, r, 0, 7); b.fill();
  }
  a.strokeStyle = a.fillStyle = '#d9ad55'; paint(a, base);
  b.strokeStyle = b.fillStyle = 'rgb(255,70,255)'; paint(b, `rgb(110,${rough},0)`);
  return { map: texture(col, true), mask: texture(mask) };
}
const metal = ({ map, mask }, bump) => new THREE.MeshStandardMaterial({ map, metalnessMap: mask, roughnessMap: mask, bumpMap: mask, bumpScale: bump, metalness: 1, roughness: 1 });

function coverArt(c, ground, W, H) {
  const gold = c.fillStyle, rect = (i, lw) => { c.lineWidth = lw; c.strokeRect(i, i, W - 2 * i, H - 2 * i); };
  rect(34, 9); rect(52, 3);
  c.lineWidth = 2.6; c.save(); c.beginPath(); c.rect(62, 62, W - 124, H - 124); c.rect(146, 146, W - 292, H - 292); c.clip('evenodd'); girih(c, 62, 62, W - 124, H - 124, 84); c.restore();
  rect(146, 3); rect(158, 8);
  // Corner pieces
  for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    c.save(); c.translate(W / 2, H / 2); c.scale(sx, sy); c.translate(-W / 2 + 162, -H / 2 + 162);
    const p = () => { c.beginPath(); c.moveTo(0, 0); c.lineTo(230, 0); c.quadraticCurveTo(190, 46, 128, 52); c.quadraticCurveTo(118, 118, 52, 128); c.quadraticCurveTo(46, 190, 0, 230); c.closePath(); };
    p(); c.fill(); c.fillStyle = ground; c.save(); c.scale(0.86, 0.86); c.translate(8, 8); p(); c.fill(); c.clip(); c.strokeStyle = gold; c.lineWidth = 3; girih(c, 0, 0, 240, 240, 48); c.restore(); c.fillStyle = gold; c.restore();
  }
  // Central medallion (shamsa) with its pendants
  const x = W / 2, y = H / 2;
  for (const s of [-1, 1]) { c.save(); c.translate(x, y + s * 392); c.scale(1, s); c.beginPath(); c.moveTo(0, 96); c.bezierCurveTo(46, 40, 54, 6, 0, -48); c.bezierCurveTo(-54, 6, -46, 40, 0, 96); c.fill(); c.fillStyle = ground; c.beginPath(); c.arc(0, 8, 15, 0, 7); c.fill(); c.restore(); c.fillStyle = gold; }
  star(c, x, y, 330, 16, 0.9); c.fill(); c.fillStyle = ground; star(c, x, y, 312, 16, 0.9); c.fill();
  c.save(); star(c, x, y, 306, 16, 0.9); c.clip(); c.lineWidth = 3.4;
  for (let i = 0; i < 16; i++) { c.save(); c.translate(x, y); c.rotate(i * Math.PI / 8); c.beginPath(); c.moveTo(0, -196); c.bezierCurveTo(62, -236, 40, -286, 0, -300); c.bezierCurveTo(-40, -286, -62, -236, 0, -196); c.stroke(); c.beginPath(); c.arc(0, -246, 9, 0, 7); c.fillStyle = gold; c.fill(); c.restore(); }
  c.restore();
  c.fillStyle = gold; c.beginPath(); c.arc(x, y, 200, 0, 7); c.fill(); c.fillStyle = ground; c.beginPath(); c.arc(x, y, 190, 0, 7); c.fill();
  c.lineWidth = 3; c.beginPath(); c.arc(x, y, 178, 0, 7); c.stroke();
  c.fillStyle = gold; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
  c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = gold;
  for (const [word, size, dy] of [['القرآن', 122, -74], ['الكريم', 122, 66]]) { c.font = `${size}px "Amiri Quran"`; c.fillText(word, x, y + dy); c.strokeText(word, x, y + dy); }
}

function boardGeometry(w, h) {
  const r = 0.03, b = 0.005, x0 = -w + b, x1 = -b, y0 = -h / 2 + b, y1 = h / 2 - b, s = new THREE.Shape();
  s.moveTo(x0 + r, y0); s.lineTo(x1, y0); s.lineTo(x1, y1); s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r); s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  const g = new THREE.ExtrudeGeometry(s, { depth: BOARD - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, b); g.rotateX(-Math.PI / 2); return g;
}

export function buildScene(scene, renderer, H, phone) {
  // Light: a warm key from the upper left, a cool fill, and reflections from a small lit room.
  const room = new THREE.Scene(); room.background = new THREE.Color(0x0b1512);
  const panel = (color, power, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
  panel(0xffdca0, 9, 4, 2.4, -4, 5, -4); panel(0xffc070, 5, 1.6, 4, 6, 2.5, -2); panel(0x9fd8c8, 2, 5, 2, 1, 5, 6); panel(0xffe8c0, 4, 1, 5, -6, 3, 3);
  let spare = null; scene.environment = new THREE.Texture();
  const relight = () => { const pm = new THREE.PMREMGenerator(renderer); const t = pm.fromScene(room, 0.03).texture; pm.dispose(); if (scene.environment) scene.environment = t; else spare = t; };   // again after a lost graphics context
  relight(); scene.environmentIntensity = 0.75;
  const key = new THREE.DirectionalLight(0xffe6bd, 2.5); key.position.set(-2.6, 5, -2.4); key.castShadow = true;
  key.shadow.mapSize.setScalar(phone ? 1024 : 2048); Object.assign(key.shadow.camera, { left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 1, far: 13 });
  key.shadow.radius = 4; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012; scene.add(key);
  const sky = new THREE.HemisphereLight(0xdff2e6, 0x1c1208, 0.35); scene.add(sky);

  const add = (parent, geo, mat, x, y, z, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; parent.add(m); return m; };

  // Floor: dark stone with brass inlay.
  const F = 512, floorArt = gilded(F, F, '#0e2a24', 185, c => { c.lineWidth = 5; for (const [x, y] of [[0, 0], [F, 0], [0, F], [F, F], [F / 2, F / 2]]) { star(c, x, y, F * 0.3536, 8, 0.7654, Math.PI / 4); c.stroke(); c.lineWidth = 2.5; star(c, x, y, F * 0.15); c.stroke(); c.lineWidth = 5; } });
  for (const t of Object.values(floorArt)) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 16); }
  const floor = add(scene, new THREE.PlaneGeometry(15, 15), metal(floorArt, 0.6), 0, -0.62, 0, false); floor.material.envMapIntensity = 0.45; floor.rotation.x = -Math.PI / 2;

  // Lectern
  const wood = canvas(1024, 1024), q = wood.getContext('2d'); q.fillStyle = '#5a341b'; q.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 420; i++) { const y = rnd() * 1024, h = rnd() * 16; q.strokeStyle = `rgba(${rnd() > 0.5 ? '24,10,3' : '160,100,52'},${0.04 + rnd() * 0.12})`; q.lineWidth = 0.6 + rnd() * 2.4; q.beginPath(); q.moveTo(0, y); q.bezierCurveTo(340, y + h, 680, y - h, 1024, y + h / 2); q.stroke(); }
  const woodMat = new THREE.MeshStandardMaterial({ map: texture(wood, true), roughness: 0.42, metalness: 0 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd2a24c, roughness: 0.28, metalness: 1 });
  const D = H + 0.5, W = 2.62;
  add(scene, new THREE.BoxGeometry(W, 0.075, D), woodMat, 0, -0.0385, 0);
  add(scene, new THREE.BoxGeometry(W + 0.05, 0.022, D + 0.05), brass, 0, -0.088, 0);
  add(scene, new THREE.BoxGeometry(W - 0.14, 0.12, D - 0.14), woodMat, 0, -0.16, 0);
  const inlay = (x, z, w, d) => add(scene, new THREE.BoxGeometry(w, 0.002, d), brass, x, 0, z, false);
  for (const s of [-1, 1]) { inlay(0, s * (D / 2 - 0.07), W - 0.13, 0.009); inlay(s * (W / 2 - 0.07), 0, 0.009, D - 0.13); inlay(0, s * (D / 2 - 0.09), W - 0.17, 0.003); inlay(s * (W / 2 - 0.09), 0, 0.003, D - 0.17); }
  const leg = new THREE.LatheGeometry([[0.05, 0], [0.085, 0.02], [0.085, 0.05], [0.04, 0.09], [0.065, 0.17], [0.07, 0.24], [0.04, 0.32], [0.075, 0.37], [0.075, 0.42]].map(p => new THREE.Vector2(...p)), 24);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(scene, leg, woodMat, x * (W / 2 - 0.2), -0.62, z * (D / 2 - 0.2));

  // Lanterns
  const glow = canvas(128, 128), g = glow.getContext('2d'), gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,205,120,.85)'); gr.addColorStop(0.3, 'rgba(255,170,70,.28)'); gr.addColorStop(1, 'rgba(255,150,50,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const glowTex = texture(glow, true);
  for (const s of [-1, 1]) {
    const l = new THREE.Group(); l.position.set(s * 1.95, -0.62, -0.95); scene.add(l);
    add(l, new THREE.CylinderGeometry(0.17, 0.2, 0.05, 8), brass, 0, 0.025, 0); add(l, new THREE.CylinderGeometry(0.06, 0.18, 0.14, 8), brass, 0, 0.52, 0); add(l, new THREE.TorusGeometry(0.045, 0.01, 8, 20), brass, 0, 0.64, 0);
    for (let i = 0; i < 8; i++) { const a = (i + 0.5) * Math.PI / 4; add(l, new THREE.CylinderGeometry(0.008, 0.008, 0.4, 6), brass, Math.cos(a) * 0.155, 0.25, Math.sin(a) * 0.155, false); }
    const flame = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.38, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xffb65c, transparent: true, opacity: 0.6, side: THREE.DoubleSide })); flame.position.y = 0.25; l.add(flame);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, fog: false, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); halo.scale.setScalar(1.5); halo.position.y = 0.28; l.add(halo);
    const p = new THREE.PointLight(0xffa850, 1.6, 4, 1.8); p.position.set(0, 0.4, 0.1); l.add(p);
  }

  // Binding
  const CW = 1.035, CH = H + 0.065, leather = '#0f3f33';
  const art = gilded(1024, Math.round(1024 * CH / CW), leather, 150, (c, ground) => coverArt(c, ground, 1024, Math.round(1024 * CH / CW)));
  for (const t of Object.values(art)) { t.repeat.set(1 / CW, 1 / CH); t.offset.set(1, 0.5); }
  const plain = new THREE.MeshStandardMaterial({ color: 0x0f3f33, roughness: 0.6 }), geo = boardGeometry(CW, CH);
  add(scene, geo, plain, 0, 0, 0);
  const cover = new THREE.Group(); scene.add(cover);
  const front = new THREE.Mesh(geo, [metal(art, 2.2), plain]); front.castShadow = front.receiveShadow = true; cover.add(front);
  const lin = canvas(512, 800), lc = lin.getContext('2d'); lc.fillStyle = '#e9dcba'; lc.fillRect(0, 0, 512, 800); lc.strokeStyle = 'rgba(150,112,44,.55)'; lc.lineWidth = 1.6; girih(lc, 20, 20, 472, 760, 59); lc.lineWidth = 4; lc.strokeRect(20, 20, 472, 760);
  const lining = new THREE.Mesh(new THREE.PlaneGeometry(CW - 0.05, CH - 0.05), new THREE.MeshStandardMaterial({ map: texture(lin, true), roughness: 0.9 }));
  lining.rotation.x = Math.PI / 2; lining.position.set(-CW / 2, -0.0008, 0); lining.receiveShadow = true; cover.add(lining);
  const spineGeo = new THREE.PlaneGeometry(1, 1, 14, 1), spine = new THREE.Mesh(spineGeo, new THREE.MeshStandardMaterial({ color: 0x0f3f33, roughness: 0.55, side: THREE.DoubleSide })); spine.castShadow = true; spine.frustumCulled = false; scene.add(spine);

  /** t: 0 closed, 1 open. top: height of the front board's hinge above the lectern. */
  function setCover(t, top) {
    cover.rotation.z = -Math.PI * t; cover.position.y = top;
    const p = spineGeo.attributes.position, h = top + BOARD * (1 - t), bulge = 0.045 * (1 - t);
    for (let j = 0; j < 2; j++) for (let i = 0; i <= 14; i++) { const s = i / 14; p.setXYZ(j * 15 + i, 0.001 + bulge * Math.sin(Math.PI * s) ** 0.7, 0.002 + (h - 0.004) * s, (j - 0.5) * CH); }
    p.needsUpdate = true; spineGeo.computeVertexNormals();
  }
  /**
   * Simple light for slow graphics cards: no reflections, relief or lamp light, which cost far more there than the pixels do.
   * The pages have their own material and stay as they are.
   */
  let lite = false;
  function setLite(on) {
    if (lite === on) return; lite = on;
    if (on) { spare = scene.environment; scene.environment = null; } else scene.environment = spare;
    sky.intensity = on ? 1.7 : 0.35;
    const simple = m => {
      if (!m.isMeshStandardMaterial) return m;
      if (!m.simple) {
        m.simple = new THREE.MeshLambertMaterial({ map: m.map, emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity, side: m.side });
        m.simple.color = m.color; m.simple.full = m;          // one colour object, so a new theme reaches both
      }
      return m.simple;
    };
    const swap = m => on ? simple(m) : m.full ?? m;
    scene.traverse(o => {
      if (o.isPointLight) o.visible = !on;
      if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
  }
  return { setCover, setLite, relight, key, lining: lining.material };
}
