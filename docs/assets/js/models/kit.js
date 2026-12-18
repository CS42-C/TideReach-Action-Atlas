// Shared helpers for procedural site models: tinted materials, primitives and tint state.
import * as THREE from "three";

export class Kit {
  constructor() {
    this.zoneMats = new Map();   // zone key -> Set(material)
    this.equipMats = new Map();  // equip key -> Set(material)
    this.cache = new Map();
    this.pickables = [];
    this.zoneGroups = new Map();
    this.equipGroups = new Map();
  }

  mat(color, zone, equip, opts = {}) {
    const key = `${color}|${zone}|${equip}|${JSON.stringify(opts)}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const m = new THREE.MeshStandardMaterial({
      color, roughness: opts.roughness ?? 0.62, metalness: opts.metalness ?? 0.25,
      transparent: !!opts.opacity, opacity: opts.opacity ?? 1, emissive: 0x000000,
      side: opts.side ?? THREE.FrontSide, depthWrite: opts.depthWrite ?? true,
    });
    m.userData.baseEmissive = opts.emissive ? new THREE.Color(opts.emissive) : null;
    if (m.userData.baseEmissive) { m.emissive.copy(m.userData.baseEmissive); m.emissiveIntensity = opts.emissiveIntensity ?? 0.6; }
    m.userData.fixed = !!opts.fixed;
    this.cache.set(key, m);
    if (zone && !opts.fixed) { if (!this.zoneMats.has(zone)) this.zoneMats.set(zone, new Set()); this.zoneMats.get(zone).add(m); }
    if (equip && !opts.fixed) { if (!this.equipMats.has(equip)) this.equipMats.set(equip, new Set()); this.equipMats.get(equip).add(m); }
    return m;
  }

  zone(key, name, parent) {
    const g = new THREE.Group();
    g.name = key;
    g.userData.pick = { type: "zone", key, name };
    parent.add(g);
    this.zoneGroups.set(key, g);
    this.pickables.push(g);
    return g;
  }

  equip(key, zone, parent) {
    const g = new THREE.Group();
    g.name = key;
    g.userData.pick = { type: "equip", key, zone };
    parent.add(g);
    this.equipGroups.set(key, g);
    return g;
  }

  box(parent, w, h, d, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  cyl(parent, r, h, material, x = 0, y = 0, z = 0, axis = "y", seg = 20, rBottom) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, rBottom ?? r, h, seg), material);
    m.position.set(x, y, z);
    if (axis === "x") m.rotation.z = Math.PI / 2;
    if (axis === "z") m.rotation.x = Math.PI / 2;
    parent.add(m);
    return m;
  }

  // Tint logic: health colour per zone, plus hover / selection overrides
  applyTint({ health = new Map(), hoverZone, hoverEquip, selZone, selEquip, healthIntensity = {} }) {
    const accent = new THREE.Color("#3cc8d8");
    for (const [zone, mats] of this.zoneMats) {
      const h = health.get(zone);
      for (const m of mats) {
        if (zone === selZone) { m.emissive.copy(accent); m.emissiveIntensity = 0.42; }
        else if (zone === hoverZone) { m.emissive.copy(accent); m.emissiveIntensity = 0.26; }
        else if (h && h.color) { m.emissive.set(h.color); m.emissiveIntensity = healthIntensity[zone] ?? h.intensity; }
        else if (m.userData.baseEmissive) { m.emissive.copy(m.userData.baseEmissive); m.emissiveIntensity = 0.6; }
        else { m.emissive.set(0x000000); m.emissiveIntensity = 0; }
      }
    }
    for (const [eq, mats] of this.equipMats) {
      if (eq !== selEquip && eq !== hoverEquip) continue;
      for (const m of mats) { m.emissive.copy(accent); m.emissiveIntensity = eq === selEquip ? 0.7 : 0.45; }
    }
  }

  topOf(obj) {
    const b = new THREE.Box3().setFromObject(obj);
    return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
  }
}
