// Globe world: earth, site pins, basin rings and flash alert arcs.
import * as THREE from "three";
import { makeLabel } from "./engine.js";

const DEG = Math.PI / 180;
export const BASIN_COLORS = { AMS: "#338ced", ATL: "#e76624", APAC: "#00a888" };

export function latLon(lat, lon, r = 1) {
  const phi = (lon + 180) * DEG, th = lat * DEG;
  return new THREE.Vector3(-Math.cos(phi) * Math.cos(th) * r, Math.sin(th) * r, Math.sin(phi) * Math.cos(th) * r);
}

export function createGlobe(db, { onLabelClick } = {}) {
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xbfd4ff, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-3, 2, 4);
  scene.add(sun);

  const tex = new THREE.TextureLoader().load("assets/data/earth.jpg");
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 64),
    new THREE.MeshPhongMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, shininess: 4, specular: 0x10202e }),
  );
  scene.add(earth);

  // Atmosphere rim (front-side fresnel, additive)
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(1.015, 64, 48),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Color("#3cc8d8") } },
      vertexShader: `varying vec3 vN; varying vec3 vP;
        void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 c; varying vec3 vN; varying vec3 vP;
        void main(){ float f = 1.0 - abs(dot(vN, normalize(-vP))); gl_FragColor = vec4(c, pow(f, 4.0) * 0.55); }`,
    }),
  );
  scene.add(atmo);

  // Star dust
  const starGeo = new THREE.BufferGeometry();
  const pts = [];
  for (let i = 0; i < 900; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 30);
    pts.push(v.x, v.y, v.z);
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x5f7a95, size: 0.08, sizeAttenuation: true })));

  const pinGroup = new THREE.Group();
  scene.add(pinGroup);
  const arcGroup = new THREE.Group();
  scene.add(arcGroup);
  const pickables = [];
  const labels = [];
  const pins = new Map();

  const heads = {
    FPSO: new THREE.CylinderGeometry(0.014, 0.014, 0.012, 6),
    GBS: new THREE.BoxGeometry(0.022, 0.022, 0.022),
    HQ: new THREE.OctahedronGeometry(0.02),
  };
  const hitGeo = new THREE.SphereGeometry(0.035, 8, 8);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });

  const camDir = new THREE.Vector3();
  const occlude = (p, cam) => {
    camDir.copy(cam.position).normalize();
    return p.clone().normalize().dot(camDir) > 0.18;
  };

  for (const s of db.sites) {
    const g = new THREE.Group();
    const up = latLon(s.lat, s.lon, 1).normalize();
    g.position.copy(up);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    const stemMat = new THREE.MeshBasicMaterial({ color: 0x9fb3c6, transparent: true, opacity: 0.55 });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 1, 6), stemMat);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x5b6b7b, emissive: 0x000000, roughness: 0.4, metalness: 0.1 });
    const head = new THREE.Mesh(heads[s.site_type], headMat);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.012, 0.018, 24),
      new THREE.MeshBasicMaterial({ color: 0x9fb3c6, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    const hit = new THREE.Mesh(hitGeo, hitMat);
    g.add(stem, head, ring, hit);
    g.userData.pick = { type: "site", key: s.site_id };
    pinGroup.add(g);
    pickables.push(g);

    const color = s.basin_id ? BASIN_COLORS[s.basin_id] : "#c6d2de";
    const el = makeLabel(
      `<span class="dot" style="background:${color}"></span>${s.site_type === "FPSO" ? s.name : s.city_or_field + " · " + s.site_type}<small></small>`,
      "site", () => onLabelClick?.(s.site_id));
    const lbl = { el, pos: new THREE.Vector3(), visible: occlude, site: s.site_id };
    labels.push(lbl);
    pins.set(s.site_id, { group: g, stem, head, headMat, ring, label: lbl, up, height: 0.05 });
  }

  // Sub-basin rings, basin labels at the centroid of each basin's vessels
  const basinCentres = {};
  const ring = (c, radius, color) => {
    const pts = [];
    const ref = Math.abs(c.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const ax1 = ref.clone().cross(c).normalize();
    const ax2 = c.clone().cross(ax1).normalize();
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const dir = ax1.clone().multiplyScalar(Math.cos(a)).add(ax2.clone().multiplyScalar(Math.sin(a)));
      pts.push(c.clone().multiplyScalar(Math.cos(radius)).add(dir.multiplyScalar(Math.sin(radius))).multiplyScalar(1.002));
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color, dashSize: 0.01, gapSize: 0.007, transparent: true, opacity: 0.9 }));
    line.computeLineDistances();
    scene.add(line);
    return ax2;
  };
  for (const b of db.basins) {
    const fp = db.sites.filter((s) => s.basin_id === b.basin_id);
    const c = fp.reduce((v, s) => v.add(latLon(s.lat, s.lon)), new THREE.Vector3()).normalize();
    basinCentres[b.basin_id] = { centre: c };
    for (const sub of b.sub_basins.split(",")) {
      const sp = fp.filter((s) => s.sub_basin === sub);
      const sc = sp.reduce((v, s) => v.add(latLon(s.lat, s.lon)), new THREE.Vector3()).normalize();
      let spread = 0;
      for (const s of sp) spread = Math.max(spread, latLon(s.lat, s.lon).angleTo(sc));
      ring(sc, spread + 3.2 * DEG, BASIN_COLORS[b.basin_id]);
    }
    const el = makeLabel(b.name, "basin");
    el.style.color = BASIN_COLORS[b.basin_id];
    const pos = b.basin_id === "ATL" ? latLon(2, -28, 1.01) : c.clone().multiplyScalar(1.01);
    if (b.basin_id === "AMS") pos.copy(latLon(-31, -36, 1.01));
    if (b.basin_id === "APAC") pos.copy(latLon(-6, 108, 1.01));
    labels.push({ el, pos, visible: occlude, basin: b.basin_id });
  }

  // ------------------------------------------------------------------ arcs
  let arcs = [];
  function clearArcs() {
    for (const a of arcs) { a.mesh.geometry.dispose(); arcGroup.remove(a.mesh, a.pulse); }
    arcs = [];
  }
  function showArcs(list) {
    clearArcs();
    for (const { from, to, color, delay = 0 } of list) {
      const a = latLon(from.lat, from.lon, 1.012), b = latLon(to.lat, to.lon, 1.012);
      const dist = a.angleTo(b);
      const mid = a.clone().add(b).normalize().multiplyScalar(1.02 + dist * 0.45);
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.0026, 6, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 }));
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 10), new THREE.MeshBasicMaterial({ color }));
      arcGroup.add(mesh, pulse);
      arcs.push({ mesh, pulse, curve, delay, speed: 0.35 / Math.max(0.4, dist) });
    }
  }

  // ------------------------------------------------------------------ state
  function setSiteStates(states) {
    // states: site_id -> { color, height, text, dim }
    for (const [id, p] of pins) {
      const st = states.get(id);
      const h = st ? st.height : 0.03;
      p.height = h;
      p.stem.scale.y = h;
      p.stem.position.y = h / 2;
      p.head.position.y = h + 0.008;
      p.headMat.color.set(st ? st.color : "#5b6b7b");
      p.headMat.emissive.set(st ? st.color : "#000000");
      p.headMat.emissiveIntensity = 0.35;
      p.group.visible = !(st && st.hidden);
      p.label.hidden = !!(st && st.hidden);
      p.label.el.classList.toggle("is-dim", !!(st && st.dim));
      p.label.el.querySelector("small").textContent = st ? st.text : "";
      p.label.local = new THREE.Vector3(0, h + 0.03, 0);
      p.label.object = p.group;
    }
  }

  let hoverId = null, selectedId = null;
  function hover(pick) {
    hoverId = pick?.type === "site" ? pick.key : null;
  }
  function select(id) { selectedId = id; }

  function update(t, dt, camera) {
    earth.rotation.y = 0;
    const dist = camera.position.length();
    for (const [id, p] of pins) {
      const active = id === hoverId || id === selectedId;
      const s = active ? 1.6 : 1;
      p.head.scale.setScalar(s);
      p.ring.scale.setScalar(1 + 0.35 * Math.sin(t * 2.2 + p.up.x * 10) + (active ? 0.6 : 0));
      p.label.el.classList.toggle("is-sel", active);
      const isCorp = db.siteById.get(id).site_type !== "FPSO";
      // Labels: always for hovered/selected and corporate sites; FPSO names when zoomed in
      const show = active || dist < 2.35 || (isCorp && dist < 3.4);
      if (!p.label.hidden) p.label.el.style.visibility = show ? "visible" : "hidden";
    }
    for (const a of arcs) {
      const k = ((t * a.speed + a.delay) % 1 + 1) % 1;
      a.pulse.position.copy(a.curve.getPoint(k));
    }
  }

  return {
    scene, pickables, labels, autoRotate: true,
    camera: {
      position: latLon(-5, -30, 3.1), target: new THREE.Vector3(0, 0, 0),
      minDistance: 1.25, maxDistance: 5, rotateSpeed: 0.45, zoomSpeed: 0.7,
    },
    update, hover, select, setSiteStates, showArcs, clearArcs, basinCentres, pins,
  };
}
