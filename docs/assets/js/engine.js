// Rendering engine: one renderer, one camera, swappable "worlds" (globe or a site model).
import * as THREE from "three";
import { OrbitControls } from "three/addons/OrbitControls.js";

export class Engine {
  constructor(canvas, labelsEl) {
    this.canvas = canvas;
    this.labelsEl = labelsEl;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.world = null;
    this.onPick = () => {};
    this.onHover = () => {};
    this.hovered = null;
    this.flight = null;
    this.paused = false;
    this.clock = new THREE.Clock();
    this._tmp = new THREE.Vector3();

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
    this.bindPointer();
    const loop = () => {
      requestAnimationFrame(loop);
      if (!this.paused) this.frame();
    };
    loop();
  }

  resize() {
    const el = this.canvas.parentElement;
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.width = w; this.height = h;
  }

  bindPointer() {
    let down = null;
    this.canvas.addEventListener("pointerdown", (e) => {
      down = { x: e.clientX, y: e.clientY };
      this.stopAutoRotate();
    });
    this.canvas.addEventListener("pointerup", (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5) return;
      const hit = this.pick(e);
      this.onPick(hit ? hit.pick : null, hit, e);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      const hit = this.pick(e);
      const pick = hit ? hit.pick : null;
      this.canvas.classList.toggle("is-pointer", !!pick);
      const key = pick ? `${pick.type}:${pick.key}` : null;
      if (key !== this.hovered) {
        this.hovered = key;
        this.world?.hover?.(pick);
      }
      this.onHover(pick, e);
    });
    this.canvas.addEventListener("pointerleave", () => {
      this.hovered = null;
      this.world?.hover?.(null);
      this.onHover(null);
    });
    this.controls.addEventListener("start", () => this.stopAutoRotate());
  }

  stopAutoRotate() {
    this.controls.autoRotate = false;
    clearTimeout(this._rot);
    if (this.world?.autoRotate) {
      this._rot = setTimeout(() => { if (this.world?.autoRotate) this.controls.autoRotate = true; }, 12000);
    }
  }

  pick(e) {
    if (!this.world) return null;
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.world.pickables, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.pick) o = o.parent;
      if (o) return { pick: o.userData.pick, object: o, point: h.point };
    }
    return null;
  }

  setWorld(world) {
    this.world = world;
    this.labelsEl.innerHTML = "";
    for (const l of world.labels || []) this.labelsEl.appendChild(l.el);
    const c = world.camera;
    this.camera.position.copy(c.position);
    this.controls.target.copy(c.target);
    this.controls.minDistance = c.minDistance;
    this.controls.maxDistance = c.maxDistance;
    this.controls.enablePan = !!c.pan;
    this.controls.maxPolarAngle = c.maxPolar ?? Math.PI;
    this.controls.rotateSpeed = c.rotateSpeed ?? 0.6;
    this.controls.zoomSpeed = c.zoomSpeed ?? 0.8;
    this.controls.autoRotate = !!world.autoRotate;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.update();
  }

  flyTo(position, target, ms = 1100, radial = false) {
    this.stopAutoRotate();
    this.flight = {
      p0: this.camera.position.clone(), t0: this.controls.target.clone(),
      p1: position.clone(), t1: target.clone(), start: performance.now(), ms, radial,
    };
  }

  syncLabels() {
    if (!this.world?.labels) return;
    const w = this.width, h = this.height;
    for (const l of this.world.labels) {
      if (l.hidden) { l.el.style.display = "none"; continue; }
      const p = this._tmp.copy(l.pos);
      if (l.object) l.object.localToWorld(p.copy(l.local));
      const visible = l.visible ? l.visible(p, this.camera) : true;
      p.project(this.camera);
      if (!visible || p.z > 1) { l.el.style.display = "none"; continue; }
      l.el.style.display = "";
      l.el.style.left = `${((p.x + 1) / 2) * w}px`;
      l.el.style.top = `${((1 - p.y) / 2) * h}px`;
    }
  }

  frame() {
    const dt = this.clock.getDelta();
    const t = this.clock.elapsedTime;
    if (this.flight) {
      const f = this.flight;
      const k = Math.min(1, (performance.now() - f.start) / f.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      if (f.radial) {
        // fly around the globe: rotate the direction, interpolate the distance
        const d0 = f.p0.clone().normalize(), d1 = f.p1.clone().normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(d0, d1);
        const qe = new THREE.Quaternion().slerp(q, e);
        const r = f.p0.length() + (f.p1.length() - f.p0.length()) * e;
        this.camera.position.copy(d0.applyQuaternion(qe).multiplyScalar(r));
      } else {
        this.camera.position.lerpVectors(f.p0, f.p1, e);
      }
      this.controls.target.lerpVectors(f.t0, f.t1, e);
      if (k >= 1) this.flight = null;
    }
    this.controls.update();
    this.world?.update?.(t, dt, this.camera);
    if (this.world) this.renderer.render(this.world.scene, this.camera);
    this.syncLabels();
  }

  renderOnce() { this.frame(); }
}

// Small helper for HTML labels anchored to 3D points
export function makeLabel(html, cls = "", onClick) {
  const el = document.createElement("div");
  el.className = `lbl ${cls}`;
  el.innerHTML = html;
  if (onClick) el.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
  return el;
}
