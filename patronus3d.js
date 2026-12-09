/* =========================================================
   3D Patronus — loaded on demand by spells.js (Expecto Patronum)

   A real animated 3D animal is rendered with three.js, turned into a
   glowing ghost-blue spirit, and composited over the page:
   - runners (horse, fox) gallop along the tops of cards, buttons and
     headings, pressing them down as they land, and jump between them
   - flyers (flamingo, parrot, stork) swoop through depth and their
     wingbeats push nearby elements
   - every animal moves in depth: in front of elements it's drawn
     on top, behind them (z < 0) the element's shape is cut out of it

   Models:
   - Horse, Flamingo, Parrot, Stork: three.js example models
     (threejs.org/examples, originally from "ROME" by Mirada)
   - Fox: glTF Sample Models (Khronos), CC-BY 4.0,
     model by PixelMannequin, rigging/animation by @tomkranis
   The .glb files are self-hosted in /models next to this file.
   ========================================================= */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// resolved relative to this file, so it works from any page path
const local = (f) => new URL(`./models/${f}`, import.meta.url).href;

const MODELS = {
  horse:    { name: "Horse",    kind: "run", size: 0.5, url: local("Horse.glb"), animRate: 1.25, yaw: 0 },
  fox:      { name: "Fox",      kind: "run", size: 0.38, url: local("Fox.glb"), clip: "Run", animRate: 1.1, yaw: 0 },
  flamingo: { name: "Flamingo", kind: "fly", size: 0.5, url: local("Flamingo.glb"), animRate: 1, yaw: 0 },
  parrot:   { name: "Parrot",   kind: "fly", size: 0.36, url: local("Parrot.glb"), animRate: 1.2, yaw: 0 },
  stork:    { name: "Stork",    kind: "fly", size: 0.5, url: local("Stork.glb"), animRate: 1, yaw: 0 },
};
const KEYS = Object.keys(MODELS);

// Elements the animal can run on / be hidden behind
const PLATFORMS = ".light-card, .btn, .work h2, .svc h2, .proc h2, .price h2, .contact h2, .hero h1, .facts > div, .chip, .lead";
const OCCLUDERS = ".light-card, .btn, .chip, .dock__btn, .theme-toggle, .links .cta";

const loader = new GLTFLoader();
const cache = {};
const load = (key) => (cache[key] ||= loader.loadAsync(MODELS[key].url));
export function preload() { KEYS.forEach(load); }

let renderer, scene, camera, last = -1, running = false;
let cancelled = false;
/** Stop the current Patronus right away (used by Finite Incantatem). */
export function cancel() { if (running) cancelled = true; }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function setup() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 1, 8000);
  scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x2a4bb0, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.8); key.position.set(0.6, 1, 0.8); scene.add(key);
}

// Ghostly spirit material: soft blue body, bright fresnel rim, additive glow
function ghostMaterial() {
  const m = new THREE.MeshStandardMaterial({
    color: 0x9cc4ff, emissive: 0x6f9dff, emissiveIntensity: 0.95, roughness: 0.4, metalness: 0,
    transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: true, side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <dithering_fragment>", `#include <dithering_fragment>
      float rim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 1.7);
      gl_FragColor.rgb += vec3(0.8, 0.9, 1.0) * rim * 2.0;
      gl_FragColor.a *= clamp(0.45 + rim * 1.2, 0.0, 1.0);`);
  };
  return m;
}

function prepare(gltf, def) {
  const px = clamp(Math.min(innerWidth, innerHeight) * def.size, 150, 420);
  if (gltf.scene.userData.wrapper && gltf.scene.userData.px === px) return gltf.scene.userData.wrapper;
  if (gltf.scene.userData.wrapper) { gltf.scene.userData.inner.remove(gltf.scene); gltf.scene.scale.divideScalar(gltf.scene.userData.k); gltf.scene.position.set(0, 0, 0); }
  const model = gltf.scene;
  const mat = ghostMaterial();
  model.traverse((o) => {
    if (!o.isMesh) return;
    // some of these models ship without normals, which the lighting + rim glow need
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    o.material = mat; o.frustumCulled = false;
  });
  let box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const k = px / Math.max(size.x, size.y, size.z);
  model.scale.multiplyScalar(k);
  model.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  model.position.x -= c.x; model.position.z -= c.z;
  model.position.y -= def.kind === "run" ? box.min.y : c.y;   // runners: origin at the feet
  const inner = new THREE.Group(); inner.rotation.y = def.yaw; inner.add(model);
  const wrapper = new THREE.Group(); wrapper.add(inner);
  Object.assign(gltf.scene.userData, { wrapper, mat, inner, k, px, size: px });
  return wrapper;
}

const rectsOf = (sel) => [...document.querySelectorAll(sel)].map((el) => ({ el, r: el.getBoundingClientRect() }))
  .filter(({ r }) => r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth);

/**
 * Summon a Patronus. Resolves once the model has loaded with
 * { name, done } — `done` resolves when it has left the screen.
 */
export async function summon({ canvas, emit = () => {}, onFrame = () => {}, animal }) {
  if (running) throw new Error("busy");
  let i; do { i = (Math.random() * KEYS.length) | 0; } while (i === last && KEYS.length > 1);
  if (MODELS[animal]) i = KEYS.indexOf(animal);
  last = i;
  const key = KEYS[i], def = MODELS[key];
  const gltf = await load(key);
  setup();
  running = true;

  const W = innerWidth, H = innerHeight, dpr = Math.min(1.5, devicePixelRatio || 1);
  renderer.setPixelRatio(dpr); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  const D = (H / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(0, 0, D); camera.lookAt(0, 0, 0);
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");

  const wrapper = prepare(gltf, def), mat = gltf.scene.userData.mat;
  scene.add(wrapper);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const clip = (def.clip && THREE.AnimationClip.findByName(gltf.animations, def.clip)) || gltf.animations[0];
  if (clip) mixer.clipAction(clip).play();

  // screen (x, y, depth z) → world; the z = 0 plane maps 1:1 to CSS pixels
  const toWorld = (x, y, z, out) => { const k = (D - z) / D; return out.set((x - W / 2) * k, (H / 2 - y) * k, z); };
  const pos = new THREE.Vector3(), look = new THREE.Vector3(), qTarget = new THREE.Quaternion(), m4 = new THREE.Matrix4();
  const box = new THREE.Box3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

  // ---- motion plans ----
  const dir = Math.random() < 0.5 ? 1 : -1;
  const PX = gltf.scene.userData.px, margin = PX * 0.6;
  const S = { x: dir > 0 ? -margin : W + margin, y: H * 0.86, vy: 0, z: 60, onGround: true, plat: null };
  const runSpeed = (W + margin * 2) / rand(4.6, 5.4);
  const behindAt = [rand(0.3, 0.45), rand(0.6, 0.72)];          // runners dip behind the page for a stretch
  const G = 2600;

  const flyDur = rand(5000, 5800);
  const side = () => { const s = (Math.random() * 4) | 0; return s === 0 ? [-margin, rand(.2, .7) * H] : s === 1 ? [W + margin, rand(.2, .7) * H] : s === 2 ? [rand(.2, .8) * W, -margin] : [rand(.2, .8) * W, H + margin]; };
  const fp = [ [...side(), 120], [rand(.15, .85) * W, rand(.2, .75) * H, rand(-260, 220)], [rand(.15, .85) * W, rand(.2, .75) * H, rand(-260, 220)], [...side(), 120] ];
  if (Math.hypot(fp[3][0] - fp[0][0], fp[3][1] - fp[0][1]) < W * 0.4) fp[3] = [W - fp[0][0], H - fp[0][1], 120];
  const bez = (t, k) => { const u = 1 - t; return u * u * u * fp[0][k] + 3 * u * u * t * fp[1][k] + 3 * u * t * t * fp[2][k] + t * t * t * fp[3][k]; };

  const gusted = new WeakMap();
  function press(el) {
    if (S.plat === el) return;
    release();
    if (!el) return;
    S.plat = el;
    el.classList.remove("unstomp");
    el.style.setProperty("--press", Math.round(PX / 22) + "px");
    el.classList.add("stomped");
  }
  function release() {
    const el = S.plat; if (!el) return;
    S.plat = null;
    el.classList.remove("stomped"); el.classList.add("unstomp");
    setTimeout(() => el.classList.remove("unstomp"), 750);
  }

  cancelled = false;
  const t0 = performance.now(); let prev = t0;
  let resolveDone; const done = new Promise((r) => (resolveDone = r));

  function finish() {
    running = false; release();
    scene.remove(wrapper); mixer.stopAllAction(); mixer.uncacheRoot(gltf.scene);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    resolveDone();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    if (cancelled) { finish(); return; }
    const el = now - t0;
    let x, y, z, vx, vy, vz, progress;

    if (def.kind === "run") {
      progress = dir > 0 ? (S.x + margin) / (W + 2 * margin) : (W + margin - S.x) / (W + 2 * margin);
      S.x += dir * runSpeed * dt;
      const zPrev = S.z;
      S.z = 60 - 250 * (smooth(behindAt[0] - 0.08, behindAt[0] + 0.04, progress) - smooth(behindAt[1] - 0.04, behindAt[1] + 0.08, progress));
      const behind = S.z < -20;

      if (!behind) {
        const plats = rectsOf(PLATFORMS).filter(({ r }) => r.top > 90);
        const surface = (px, minTop) => {
          let best = { top: H * 0.9, el: null };
          for (const p of plats) if (px > p.r.left + 6 && px < p.r.right - 6 && p.r.top >= minTop && p.r.top < best.top) best = { top: p.r.top, el: p.el };
          return best;
        };
        const under = surface(S.x, S.y - 6);
        const ahead = surface(S.x + dir * 120, S.y - 330);
        if (S.onGround && ahead.top < S.y - 14) { S.vy = -Math.sqrt(2 * G * (S.y - ahead.top + 46)); S.onGround = false; release(); }
        S.vy += G * dt; S.y += S.vy * dt;
        if (S.vy >= 0 && S.y >= under.top) { S.y = under.top; S.vy = 0; S.onGround = true; press(under.el); }
        else if (S.y < under.top - 2) { S.onGround = false; if (S.plat && S.plat !== under.el) release(); }
      } else { release(); S.vy = 0; S.onGround = true; }

      x = S.x; y = S.y; z = S.z;
      vx = dir * runSpeed; vy = -S.vy * 0.25; vz = (S.z - zPrev) / Math.max(dt, 0.001);
      if (progress > 1.02 || el > 9000) { finish(); return; }
    } else {
      progress = el / flyDur;
      if (progress >= 1) { finish(); return; }
      const e = progress * 0.85 + 0.15 * progress * progress * (3 - 2 * progress);
      const e2 = Math.min(1, e + 0.01);
      x = bez(e, 0); y = bez(e, 1) + Math.sin(el / 260) * 10; z = bez(e, 2);
      vx = bez(e2, 0) - x; vy = -(bez(e2, 1) - bez(e, 1)); vz = bez(e2, 2) - z;
      // wingbeats push nearby elements as it flies in front of them
      if (z > 0) for (const { el: o, r } of rectsOf(OCCLUDERS + ", .section__title, .tile")) {
        if (x > r.left - 70 && x < r.right + 70 && y > r.top - 70 && y < r.bottom + 70 && now - (gusted.get(o) || 0) > 1400) {
          gusted.set(o, now);
          o.style.setProperty("--gust", (vx > 0 ? 3 : -3) + "deg");
          o.style.setProperty("--gust-x", (vx > 0 ? 10 : -10) + "px");
          o.classList.remove("gust"); void o.offsetWidth; o.classList.add("gust");
          setTimeout(() => o.classList.remove("gust"), 950);
        }
      }
    }

    // place + orient the model in 3D
    toWorld(x, y, z, pos);
    wrapper.position.copy(pos);
    look.set(vx, vy, vz * (def.kind === "run" ? 0.6 : 1));
    if (look.lengthSq() > 1e-6) {
      look.normalize();
      m4.lookAt(new THREE.Vector3(0, 0, 0), look.negate(), up);      // +Z faces the direction of travel
      qTarget.setFromRotationMatrix(m4);
      wrapper.quaternion.slerp(qTarget, 1 - Math.pow(0.001, dt * 3));
    }
    mixer.update(dt * def.animRate);

    const fade = Math.min(1, el / 400) * (def.kind === "fly" ? 1 - smooth(0.85, 1, progress) : 1);
    mat.opacity = 0.95 * fade;
    renderer.render(scene, camera);

    // composite onto the page canvas, then cut out elements it's behind
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(renderer.domElement, 0, 0);
    box.setFromObject(wrapper);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let c = 0; c < 8; c++) {
      v.set(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z).project(camera);
      const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
      minX = Math.min(minX, sx); maxX = Math.max(maxX, sx); minY = Math.min(minY, sy); maxY = Math.max(maxY, sy);
    }
    const behindAmt = clamp(-z / 70, 0, 1);
    if (behindAmt > 0) {
      ctx.globalCompositeOperation = "destination-out"; ctx.globalAlpha = behindAmt;
      ctx.setTransform(dpr * canvas.width / (W * dpr), 0, 0, dpr * canvas.height / (H * dpr), 0, 0);
      for (const { el: o, r } of rectsOf(OCCLUDERS)) {
        if (r.right < minX || r.left > maxX || r.bottom < minY || r.top > maxY) continue;
        const rad = Math.min(parseFloat(getComputedStyle(o).borderTopLeftRadius) || 0, r.height / 2, r.width / 2);
        ctx.beginPath(); ctx.roundRect(r.left, r.top, r.width, r.height, rad); ctx.fill();
      }
    }

    // shed glowing particles from the body
    if (fade > 0.2) for (let n = 0; n < 7; n++) {
      v.set(rand(box.min.x, box.max.x), rand(box.min.y, box.max.y), rand(box.min.z, box.max.z));
      v.lerp(box.getCenter(new THREE.Vector3()), 0.3).project(camera);
      const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
      const lv = Math.hypot(vx, vy) || 1;
      emit(sx, sy, -vx / lv * rand(0.5, 1.8), (vy / lv) * rand(0.5, 1.5) + rand(-0.6, 0.2), behindAmt > 0.5);
    }
    onFrame({ x, y, z });
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return { name: def.name, done };
}
