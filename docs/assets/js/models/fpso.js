// Procedural FPSO: converted VLCC hull, internal turret at the bow, five topside modules,
// power and utilities, flare, cranes, lifeboats, offloading and an accommodation block.
// Units: 1 = 10 m. x runs stern (-) to bow (+), y is up, z is the beam (starboard +).
import * as THREE from "three";
import { Kit } from "./kit.js";

const C = {
  hullTop: "#2a3a4c", hullBottom: "#6a2b2b", deck: "#55606b", steel: "#8a96a3", steelDark: "#5d6975",
  vessel: "#c3ccd5", blue: "#3f78ad", green: "#4f8a6a", yellow: "#d9a81e", orange: "#e8641c",
  red: "#b33a3a", white: "#dfe4e9", glass: "#1f3346", heli: "#2f5d4b", pipe: "#9aa6b2",
};

export function createFPSO() {
  const kit = new Kit();
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#07121c", 60, 140);
  const root = new THREE.Group();
  scene.add(root);

  // Lights
  scene.add(new THREE.HemisphereLight("#cfe3ff", "#0c1a26", 1.15));
  const sun = new THREE.DirectionalLight("#ffffff", 2.0);
  sun.position.set(-20, 30, 18);
  scene.add(sun);
  const fill = new THREE.DirectionalLight("#7fb8ff", 0.6);
  fill.position.set(25, 10, -20);
  scene.add(fill);

  // Sea
  const sea = new THREE.Mesh(new THREE.CircleGeometry(140, 64),
    new THREE.MeshStandardMaterial({ color: "#0b3046", roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.72, depthWrite: false }));
  sea.rotation.x = -Math.PI / 2;
  scene.add(sea);
  const seaGrid = new THREE.GridHelper(120, 60, "#16425c", "#123447");
  seaGrid.position.y = 0.01;
  seaGrid.material.transparent = true;
  seaGrid.material.opacity = 0.35;
  scene.add(seaGrid);
  const seabed = new THREE.Mesh(new THREE.CircleGeometry(140, 48), new THREE.MeshBasicMaterial({ color: "#050d14" }));
  seabed.rotation.x = -Math.PI / 2;
  seabed.position.y = -9;
  scene.add(seabed);

  // ------------------------------------------------------------------ hull
  const hullZone = kit.zone("hull", "Hull & cargo tanks", root);
  const shape = new THREE.Shape();
  const L0 = -16.5, L1 = 13.4, B = 2.9;
  shape.moveTo(L0, -B + 0.4);
  shape.quadraticCurveTo(L0, -B, L0 + 0.4, -B);
  shape.lineTo(L1, -B);
  shape.bezierCurveTo(L1 + 2.2, -B, 16.6, -1.4, 16.6, 0);
  shape.bezierCurveTo(16.6, 1.4, L1 + 2.2, B, L1, B);
  shape.lineTo(L0 + 0.4, B);
  shape.quadraticCurveTo(L0, B, L0, B - 0.4);
  shape.lineTo(L0, -B + 0.4);
  const ext = (depth, color, y0) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 24 });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, kit.mat(color, "hull"));
    m.position.y = y0;
    hullZone.add(m);
    return m;
  };
  ext(1.6, C.hullBottom, -1.6);
  ext(1.4, C.hullTop, 0);
  const deckGeo = new THREE.ShapeGeometry(shape, 24);
  deckGeo.rotateX(-Math.PI / 2);
  const deck = new THREE.Mesh(deckGeo, kit.mat(C.deck, "hull"));
  deck.position.y = 1.402;
  hullZone.add(deck);
  // boot topping line
  const bt = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false, curveSegments: 24 }).rotateX(-Math.PI / 2),
    kit.mat("#c9cfd5", "hull"));
  bt.scale.set(1.002, 1, 1.004);
  bt.position.y = -0.02;
  hullZone.add(bt);

  // Hull equipment: cargo tank hatches, ballast vents, slop tank hatch
  const ct = kit.equip("CT", "hull", hullZone);
  for (let x = -9.5; x <= 11.5; x += 3) for (const z of [-2.55, 2.55]) kit.box(ct, 0.5, 0.12, 0.3, kit.mat(C.steel, "hull", "CT"), x, 1.46, z);
  const btv = kit.equip("BT", "hull", hullZone);
  for (let x = -9; x <= 12; x += 1.5) for (const z of [-2.8, 2.8]) kit.cyl(btv, 0.05, 0.35, kit.mat(C.steelDark, "hull", "BT"), x, 1.58, z, "y", 8);
  const stk = kit.equip("STK", "hull", hullZone);
  kit.box(stk, 0.8, 0.18, 0.6, kit.mat(C.yellow, "hull", "STK"), -10.9, 1.5, 1.9);

  // Pipe racks along the deck
  const rack = new THREE.Group();
  hullZone.add(rack);
  for (let x = -10.2; x <= 6; x += 1.6) for (const z of [-0.2, 0.2]) kit.cyl(rack, 0.04, 0.6, kit.mat(C.steelDark, "hull"), x, 1.7, z, "y", 6);
  for (const z of [-0.12, 0, 0.12]) kit.cyl(rack, 0.035, 16.4, kit.mat(C.pipe, "hull"), -2.1, 2.02, z, "x", 8);

  // ------------------------------------------------------------------ modules
  const MOD_Y = 2.0, MOD_H = 2.1;
  function moduleFrame(key, name, cx, cz, lx = 3.2, lz = 2.3) {
    const z = kit.zone(key, name, root);
    z.position.set(cx, 0, cz);
    const m = kit.mat(C.steel, key);
    const md = kit.mat(C.steelDark, key);
    kit.box(z, lx, 0.1, lz, md, 0, MOD_Y, 0);                     // module deck
    kit.box(z, lx, 0.06, lz, kit.mat("#6f7b87", key), 0, MOD_Y + MOD_H, 0); // roof grating
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      kit.box(z, 0.1, MOD_H, 0.1, m, sx * (lx / 2 - 0.05), MOD_Y + MOD_H / 2, sz * (lz / 2 - 0.05));
      kit.box(z, 0.14, MOD_Y - 1.4, 0.14, md, sx * (lx / 2 - 0.3), 1.4 + (MOD_Y - 1.4) / 2, sz * (lz / 2 - 0.3)); // stools
    }
    for (const sz of [-1, 1]) kit.box(z, lx, 0.06, 0.06, m, 0, MOD_Y + MOD_H * 0.55, sz * (lz / 2 - 0.05));
    return z;
  }
  const vesselH = (parent, mat, len, r, x, y, z) => {
    const g = new THREE.Group();
    parent.add(g);
    kit.cyl(g, r, len, mat, x, y, z, "x", 24);
    const cap = new THREE.SphereGeometry(r, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(cap, mat);
      c.scale.set(1, 0.45, 1);
      c.rotation.z = -s * Math.PI / 2;
      c.position.set(x + s * len / 2, y, z);
      g.add(c);
    }
    for (const s of [-0.3, 0.3]) kit.box(g, 0.08, 0.25, r * 1.4, mat, x + s * len, y - r, z);
    return g;
  };
  const vesselV = (parent, mat, h, r, x, y0, z) => {
    kit.cyl(parent, r, h, mat, x, y0 + h / 2, z, "y", 24);
    const top = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    top.scale.y = 0.5;
    top.position.set(x, y0 + h, z);
    parent.add(top);
  };
  const Y = MOD_Y + 0.05;

  // Module 1 · Separation (spans both rows)
  const sep = moduleFrame("m_sep", "Module 1 · Separation", 2.2, 0, 3.2, 5.0);
  { const e = kit.equip("SEP1", "m_sep", sep); vesselH(e, kit.mat(C.vessel, "m_sep", "SEP1"), 2.4, 0.42, 0, Y + 0.55, 1.4); }
  { const e = kit.equip("SEP2", "m_sep", sep); vesselH(e, kit.mat(C.vessel, "m_sep", "SEP2"), 2.4, 0.36, 0, Y + 0.5, 0.1); }
  { const e = kit.equip("HTR", "m_sep", sep);
    kit.box(e, 1.6, 0.6, 0.7, kit.mat(C.blue, "m_sep", "HTR"), 0, Y + 0.35, -1.5);
    for (const dz of [-0.2, 0.2]) kit.cyl(e, 0.12, 1.9, kit.mat(C.pipe, "m_sep", "HTR"), 0, Y + 0.85, -1.5 + dz, "x", 12); }

  // Module 2 · Gas compression (starboard)
  const comp = moduleFrame("m_comp", "Module 2 · Gas compression", -1.4, 1.35);
  for (const [k, dz] of [["CMP1", 0.55], ["CMP2", -0.55]]) {
    const e = kit.equip(k, "m_comp", comp);
    kit.box(e, 1.5, 0.55, 0.6, kit.mat(C.blue, "m_comp", k), 0.25, Y + 0.3, dz);
    kit.cyl(e, 0.24, 0.8, kit.mat(C.steel, "m_comp", k), -0.9, Y + 0.32, dz, "x", 16);
    kit.cyl(e, 0.08, 0.9, kit.mat(C.pipe, "m_comp", k), 0.4, Y + 0.95, dz, "y", 10);
  }
  { const e = kit.equip("SCR", "m_comp", comp); vesselV(e, kit.mat(C.vessel, "m_comp", "SCR"), 1.4, 0.28, 1.25, Y, 0); }

  // Module 3 · Gas treatment (port)
  const gas = moduleFrame("m_gas", "Module 3 · Gas treatment", -1.4, -1.35);
  { const e = kit.equip("DEH", "m_gas", gas); vesselV(e, kit.mat(C.vessel, "m_gas", "DEH"), 1.85, 0.34, -0.8, Y, 0.3); }
  { const e = kit.equip("MEM", "m_gas", gas);
    kit.box(e, 1.4, 1.0, 0.9, kit.mat(C.steelDark, "m_gas", "MEM"), 0.6, Y + 0.5, -0.2);
    for (let i = 0; i < 5; i++) kit.cyl(e, 0.07, 1.3, kit.mat(C.white, "m_gas", "MEM"), 0.6, Y + 0.25 + i * 0.17, 0.3, "x", 10); }

  // Module 4 · Water treatment & injection (starboard)
  const water = moduleFrame("m_water", "Module 4 · Water treatment & injection", -5.0, 1.35);
  for (const [k, dz] of [["WIP1", 0.6], ["WIP2", -0.05]]) {
    const e = kit.equip(k, "m_water", water);
    kit.box(e, 1.2, 0.4, 0.42, kit.mat(C.green, "m_water", k), -0.7, Y + 0.22, dz);
    kit.cyl(e, 0.19, 0.6, kit.mat(C.steel, "m_water", k), 0.1, Y + 0.22, dz, "x", 14);
  }
  { const e = kit.equip("PWT", "m_water", water);
    for (let i = 0; i < 4; i++) kit.cyl(e, 0.11, 0.95, kit.mat(C.vessel, "m_water", "PWT"), 0.75 + (i % 2) * 0.3, Y + 0.5, 0.55 - Math.floor(i / 2) * 0.3, "y", 12); }
  { const e = kit.equip("SRU", "m_water", water);
    kit.box(e, 1.0, 0.8, 0.55, kit.mat(C.steelDark, "m_water", "SRU"), 0.5, Y + 0.42, -0.7);
    vesselV(e, kit.mat(C.vessel, "m_water", "SRU"), 1.1, 0.18, -0.6, Y, -0.75); }

  // Module 5 · Chemical injection & metering (port)
  const chem = moduleFrame("m_chem", "Module 5 · Chemical injection & metering", -5.0, -1.35);
  { const e = kit.equip("CIS", "m_chem", chem);
    for (let i = 0; i < 3; i++) vesselV(e, kit.mat(["#b9772a", "#3f78ad", "#4f8a6a"][i], "m_chem", "CIS"), 0.8, 0.2, -0.95 + i * 0.5, Y, 0.45); }
  { const e = kit.equip("MET", "m_chem", chem);
    kit.box(e, 1.3, 0.25, 0.8, kit.mat(C.steelDark, "m_chem", "MET"), 0.7, Y + 0.14, -0.35);
    for (const dz of [-0.6, -0.35, -0.1]) {
      kit.cyl(e, 0.07, 1.2, kit.mat(C.yellow, "m_chem", "MET"), 0.7, Y + 0.45, dz, "x", 10);
      kit.cyl(e, 0.07, 0.35, kit.mat(C.yellow, "m_chem", "MET"), 0.15, Y + 0.32, dz, "y", 10);
    } }

  // Power generation (starboard aft)
  const power = moduleFrame("power", "Power generation", -8.6, 1.35);
  for (const [k, dx] of [["GTG1", -1.0], ["GTG2", -0.15], ["GTG3", 0.7]]) {
    const e = kit.equip(k, "power", power);
    kit.box(e, 0.65, 0.75, 1.75, kit.mat("#7b8b9b", "power", k), dx, Y + 0.4, 0.1);
    kit.cyl(e, 0.14, 1.4, kit.mat(C.steelDark, "power", k), dx, Y + 1.45, -0.55, "y", 12);
  }
  { const e = kit.equip("EDG", "power", power); kit.box(e, 0.5, 0.5, 0.5, kit.mat(C.red, "power", "EDG"), 1.3, Y + 0.27, 0.7); }

  // Utilities (port aft)
  const util = moduleFrame("utilities", "Utilities", -8.6, -1.35);
  { const e = kit.equip("CMS", "utilities", util);
    for (let i = 0; i < 3; i++) kit.box(e, 0.18, 0.7, 0.55, kit.mat(C.blue, "utilities", "CMS"), -1.1 + i * 0.25, Y + 0.37, 0.6); }
  { const e = kit.equip("HMS", "utilities", util); vesselH(e, kit.mat("#c27b3a", "utilities", "HMS"), 1.1, 0.25, -0.75, Y + 0.33, -0.55); }
  { const e = kit.equip("IAC", "utilities", util); kit.box(e, 0.7, 0.5, 0.5, kit.mat(C.green, "utilities", "IAC"), 0.45, Y + 0.27, 0.6); }
  { const e = kit.equip("N2G", "utilities", util);
    for (const dx of [0.2, 0.5]) vesselV(e, kit.mat(C.white, "utilities", "N2G"), 0.9, 0.12, dx, Y, -0.55); }
  { const e = kit.equip("FWM", "utilities", util); kit.box(e, 0.55, 0.45, 0.45, kit.mat("#4b95b5", "utilities", "FWM"), 1.2, Y + 0.25, -0.5); }

  // Pump room casing (aft, centreline)
  const pump = kit.zone("pumproom", "Pump room", root);
  pump.position.set(-10.9, 0, 0);
  kit.box(pump, 1.0, 0.9, 1.6, kit.mat("#6c7884", "pumproom"), 0, 1.85, 0);
  for (const [k, dz] of [["CPP", 0.4], ["BLP", -0.4]]) {
    const e = kit.equip(k, "pumproom", pump);
    kit.cyl(e, 0.18, 0.5, kit.mat(k === "CPP" ? C.blue : C.green, "pumproom", k), 0, 2.55, dz, "y", 14);
  }

  // Fire water & deluge (forward, port)
  const fw = kit.zone("firewater", "Fire water & deluge", root);
  fw.position.set(6.2, 0, -1.4);
  for (const [k, dx] of [["FWP1", -0.55], ["FWP2", 0.55]]) {
    const e = kit.equip(k, "firewater", fw);
    kit.box(e, 0.85, 0.75, 0.8, kit.mat(C.red, "firewater", k), dx, 1.8, 0);
    kit.box(e, 0.9, 0.08, 0.85, kit.mat("#8f2d2d", "firewater", k), dx, 2.2, 0);
  }
  { const e = kit.equip("DLG", "firewater", fw);
    kit.box(e, 1.4, 0.35, 0.4, kit.mat(C.steelDark, "firewater", "DLG"), 0, 1.6, 0.85);
    for (let i = 0; i < 4; i++) kit.cyl(e, 0.07, 0.4, kit.mat(C.red, "firewater", "DLG"), -0.5 + i * 0.33, 1.95, 0.85, "y", 10); }

  // Flare (forward, port side)
  const flare = kit.zone("flare", "Flare system", root);
  flare.position.set(8.9, 0, -2.1);
  { const e = kit.equip("FLR", "flare", flare);
    const H = 9.5, base = 0.7, top = 0.18, lean = 0.9;
    const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const legMat = kit.mat(C.white, "flare", "FLR");
    const redMat = kit.mat(C.red, "flare", "FLR");
    const p = (sx, sz, t) => new THREE.Vector3(sx * (base + (top - base) * t), 1.4 + H * t, sz * (base + (top - base) * t) - lean * t);
    const strut = (a, b, m, r = 0.035) => {
      const d = b.clone().sub(a);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), m);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      e.add(mesh);
    };
    for (const [sx, sz] of legs) {
      for (let i = 0; i < 6; i++) strut(p(sx, sz, i / 6), p(sx, sz, (i + 1) / 6), i % 2 ? redMat : legMat, 0.05);
    }
    for (let i = 1; i <= 6; i++) {
      const t = i / 6;
      for (let j = 0; j < 4; j++) {
        const [ax, az] = legs[j], [bx, bz] = legs[(j + 1) % 4];
        strut(p(ax, az, t), p(bx, bz, t), legMat, 0.022);
        strut(p(ax, az, t - 1 / 6), p(bx, bz, t), legMat, 0.018);
      }
    }
    const tip = p(0, 0, 1);
    kit.cyl(e, 0.12, 0.7, kit.mat("#3b3b3b", "flare", "FLR"), tip.x, tip.y + 0.35, tip.z, "y", 12);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12),
      kit.mat("#ffb347", "flare", null, { emissive: "#ff8a1f", emissiveIntensity: 1.4, fixed: true }));
    glow.scale.set(1, 1.7, 1);
    glow.position.set(tip.x, tip.y + 0.95, tip.z);
    e.add(glow);
    flare.userData.glow = glow;
  }
  { const e = kit.equip("FKO", "flare", flare); vesselH(e, kit.mat(C.vessel, "flare", "FKO"), 1.6, 0.3, -1.5, 1.75, 0.4); }

  // Cranes
  const cranes = kit.zone("cranes", "Cranes & laydown", root);
  kit.box(cranes, 2.8, 0.03, 2.0, kit.mat("#7a6a3a", "cranes"), 5.5, 1.42, 1.3); // laydown area
  for (let i = 0; i < 6; i++) kit.box(cranes, 0.5, 0.35, 0.4, kit.mat(["#3f78ad", "#4f8a6a", "#b9772a"][i % 3], "cranes"), 4.6 + (i % 3) * 0.8, 1.6, 0.8 + Math.floor(i / 3) * 0.9);
  const crane = (key, x, z, yaw, boomPitch) => {
    const e = kit.equip(key, "cranes", cranes);
    e.position.set(x, 0, z);
    const ym = kit.mat(C.yellow, "cranes", key);
    kit.cyl(e, 0.24, 1.6, ym, 0, 1.4 + 0.8, 0, "y", 16);
    const house = new THREE.Group();
    house.position.y = 3.0;
    house.rotation.y = yaw;
    e.add(house);
    kit.box(house, 0.8, 0.55, 0.6, ym, -0.1, 0.25, 0);
    kit.box(house, 0.3, 0.32, 0.35, kit.mat(C.glass, "cranes", key), 0.3, 0.38, 0.25);
    const boom = new THREE.Group();
    boom.position.set(0.2, 0.25, 0);
    boom.rotation.z = boomPitch;
    house.add(boom);
    kit.box(boom, 5.2, 0.14, 0.22, ym, 2.6, 0, 0);
    const tipX = 5.2 * Math.cos(boomPitch), tipY = 5.2 * Math.sin(boomPitch);
    const line = kit.cyl(house, 0.012, tipY + 0.4, kit.mat("#222", "cranes", key), 0.2 + tipX, 0.25 + tipY / 2 - 0.2, 0, "y", 4);
    kit.box(house, 0.18, 0.18, 0.18, kit.mat(C.orange, "cranes", key), 0.2 + tipX, 0.25 - 0.4, 0);
    return line;
  };
  crane("CR1", 0.4, -2.65, Math.PI * 0.85, 0.75);
  crane("CR2", 4.2, 2.65, -Math.PI * 0.2, 0.6);
  crane("CR3", -11.0, 2.45, Math.PI * 0.05, 0.85);

  // Turret & mooring (bow)
  const tur = kit.zone("turret", "Turret & mooring", root);
  tur.position.set(13.4, 0, 0);
  { const e = kit.equip("TUR", "turret", tur);
    kit.cyl(e, 1.15, 0.5, kit.mat(C.steelDark, "turret", "TUR"), 0, 1.65, 0, "y", 32);
    kit.cyl(e, 1.0, 3.4, kit.mat("#465565", "turret", "TUR", { opacity: 0.55 }), 0, -0.1, 0, "y", 32);
    for (const a of [0, 1, 2, 3]) {
      const ang = a * Math.PI / 2 + Math.PI / 4;
      kit.box(e, 0.12, 1.6, 0.12, kit.mat(C.steel, "turret", "TUR"), Math.cos(ang) * 0.8, 2.7, Math.sin(ang) * 0.8);
    }
    kit.box(e, 1.9, 0.12, 1.9, kit.mat(C.steel, "turret", "TUR"), 0, 3.5, 0); }
  { const e = kit.equip("SWV", "turret", tur);
    for (let i = 0; i < 5; i++) kit.cyl(e, 0.42 - i * 0.04, 0.32, kit.mat(i % 2 ? C.white : "#9fb0c2", "turret", "SWV"), 0, 3.75 + i * 0.34, 0, "y", 24); }
  { const e = kit.equip("MWN", "turret", tur);
    for (const z of [-0.65, 0.65]) kit.box(e, 0.55, 0.4, 0.4, kit.mat(C.yellow, "turret", "MWN"), -0.5, 2.05, z); }
  { const e = kit.equip("RIS", "turret", tur);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const pts = [new THREE.Vector3(Math.cos(a) * 0.5, -1.7, Math.sin(a) * 0.5),
        new THREE.Vector3(Math.cos(a) * 2.5, -4.6, Math.sin(a) * 2.5),
        new THREE.Vector3(Math.cos(a) * 5.5, -6.2, Math.sin(a) * 5.5),
        new THREE.Vector3(Math.cos(a) * 9, -8.9, Math.sin(a) * 9)];
      e.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.05, 6), kit.mat("#d1a24a", "turret", "RIS")));
    } }
  const mooring = new THREE.Group();
  tur.add(mooring);
  for (let g = 0; g < 3; g++) for (let i = 0; i < 3; i++) {
    const a = g * (Math.PI * 2 / 3) + (i - 1) * 0.12 + Math.PI / 6;
    const pts = [new THREE.Vector3(Math.cos(a) * 0.9, -1.6, Math.sin(a) * 0.9),
      new THREE.Vector3(Math.cos(a) * 12, -7.2, Math.sin(a) * 12),
      new THREE.Vector3(Math.cos(a) * 26, -9, Math.sin(a) * 26)];
    mooring.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.035, 5), kit.mat("#7d858c", "turret")));
  }

  // Offloading station (stern)
  const off = kit.zone("offloading", "Offloading station", root);
  off.position.set(-16.0, 0, 0);
  { const e = kit.equip("HWR", "offloading", off);
    kit.box(e, 0.5, 0.35, 0.9, kit.mat(C.steelDark, "offloading", "HWR"), 0, 1.6, -1.4);
    kit.cyl(e, 0.24, 0.8, kit.mat(C.yellow, "offloading", "HWR"), 0, 1.95, -1.4, "z", 18); }
  { const e = kit.equip("HRL", "offloading", off);
    kit.cyl(e, 0.62, 0.75, kit.mat("#272d33", "offloading", "HRL"), 0, 2.15, 1.3, "z", 28);
    for (const dz of [-0.4, 0.4]) kit.cyl(e, 0.72, 0.05, kit.mat(C.orange, "offloading", "HRL"), 0, 2.15, 1.3 + dz, "z", 28);
    kit.box(e, 0.4, 0.75, 0.12, kit.mat(C.steelDark, "offloading", "HRL"), 0, 1.75, 0.82);
    kit.box(e, 0.4, 0.75, 0.12, kit.mat(C.steelDark, "offloading", "HRL"), 0, 1.75, 1.78); }

  // Lifeboats (beside accommodation)
  const ls = kit.zone("lifesaving", "Lifeboats & muster stations", root);
  for (const [k, z] of [["LB1", -3.25], ["LB2", 3.25]]) {
    const e = kit.equip(k, "lifesaving", ls);
    const boat = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.3, 6, 14), kit.mat(C.orange, "lifesaving", k));
    boat.rotation.z = Math.PI / 2;
    boat.scale.set(1, 1, 0.85);
    boat.position.set(-11.8, 2.55, z);
    e.add(boat);
    for (const dx of [-0.55, 0.55]) {
      kit.box(e, 0.08, 1.5, 0.08, kit.mat(C.white, "lifesaving", k), -11.8 + dx, 2.3, z - Math.sign(z) * 0.45);
      kit.box(e, 0.08, 0.08, 0.6, kit.mat(C.white, "lifesaving", k), -11.8 + dx, 3.05, z - Math.sign(z) * 0.2);
    }
  }

  // ------------------------------------------------------------------ accommodation
  const accRooms = [
    ["acc_gal", "Galley & mess"], ["acc_med", "Medical bay"], ["acc_log", "Logistics & stores"],
    ["acc_mnt", "Maintenance workshop"], ["acc_hse", "HSE office"], ["acc_int", "Integrity office"],
    ["acc_mar", "Marine office"], ["acc_ops", "Operations office"], ["acc_ccr", "Central control room"],
  ];
  const ACC_X = -13.6, ACC_L = 3.4, LV = 0.74, W = 1.62;
  accRooms.forEach(([key, name], i) => {
    const lvl = Math.floor(i / 3), col = i % 3;
    const z = kit.zone(key, name, root);
    const y = 1.4 + lvl * LV + LV / 2;
    const zz = (col - 1) * W;
    const isCcr = key === "acc_ccr";
    kit.box(z, ACC_L, LV - 0.04, W - 0.04, kit.mat(isCcr ? "#c8d6e3" : C.white, key, null, { roughness: 0.8, metalness: 0.05 }), ACC_X, y, zz);
    // window bands on the long sides and the forward face
    const win = kit.mat(C.glass, key, null, { roughness: 0.2, metalness: 0.4 });
    if (col !== 1) kit.box(z, ACC_L * 0.86, 0.16, 0.02, win, ACC_X, y + 0.08, zz + Math.sign(zz) * (W / 2 - 0.01));
    kit.box(z, 0.02, 0.16, W * 0.8, win, ACC_X + ACC_L / 2 + 0.005, y + 0.08, zz);
    z.userData.labelAnchor = new THREE.Vector3(ACC_X + ACC_L / 2, y + 0.2, zz);
  });
  // Helideck
  const heli = kit.zone("acc_heli", "Helideck", root);
  const HY = 1.4 + 3 * LV + 0.45;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.08, 8), kit.mat(C.heli, "acc_heli"));
  pad.position.set(ACC_X - 0.9, HY, 0);
  pad.rotation.y = Math.PI / 8;
  heli.add(pad);
  const hm = kit.mat("#e9edf1", "acc_heli", null, { roughness: 0.7 });
  kit.box(heli, 0.12, 0.02, 0.9, hm, ACC_X - 1.2, HY + 0.05, 0);
  kit.box(heli, 0.12, 0.02, 0.9, hm, ACC_X - 0.6, HY + 0.05, 0);
  kit.box(heli, 0.6, 0.02, 0.12, hm, ACC_X - 0.9, HY + 0.05, 0);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.04, 6, 40), kit.mat("#e3c443", "acc_heli"));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(ACC_X - 0.9, HY + 0.05, 0);
  heli.add(ring);
  for (const [dx, dz] of [[-1.6, -1.2], [-1.6, 1.2], [0.5, -1.2], [0.5, 1.2]]) {
    const leg = kit.cyl(heli, 0.06, 0.5, kit.mat(C.steelDark, "acc_heli"), ACC_X + dx, HY - 0.27, dz, "y", 6);
    leg.rotation.z = dx < 0 ? -0.25 : 0;
  }
  // Mast and bridge details
  kit.cyl(root, 0.05, 1.6, kit.mat(C.white, null), ACC_X + 1.2, 1.4 + 3 * LV + 0.8, 1.0, "y", 6);

  // ------------------------------------------------------------------ labels data
  const zoneAnchors = new Map();
  for (const [key, g] of kit.zoneGroups) {
    const a = g.userData.labelAnchor ? g.userData.labelAnchor.clone() : kit.topOf(g);
    if (!g.userData.labelAnchor) a.y += 0.25;
    if (key === "turret") a.y = 6;
    if (key === "flare") a.y = 8.5;
    if (key === "hull") a.set(-6.5, 1.55, 2.95);
    // Port-row modules labelled on their outboard edge, starboard ones on theirs, so labels separate on screen
    if (["m_comp", "m_water", "power"].includes(key)) a.z = 2.5;
    if (["m_gas", "m_chem", "utilities"].includes(key)) a.z = -2.5;
    if (key === "m_sep") a.y += 0.6;
    if (key === "cranes") a.set(5.5, 2.4, 1.3);
    if (key === "lifesaving") a.set(-11.8, 3.3, 3.3);
    zoneAnchors.set(key, a);
  }

  return {
    kind: "FPSO", scene, root, kit, zoneAnchors,
    camera: {
      position: new THREE.Vector3(-5, 21, 25), target: new THREE.Vector3(-0.5, 1.6, 0),
      minDistance: 7, maxDistance: 70, pan: true, maxPolar: Math.PI * 0.62, rotateSpeed: 0.5,
    },
    animate(t) {
      const g = flare.userData.glow;
      if (g) { g.scale.set(1 + 0.08 * Math.sin(t * 7), 1.7 + 0.25 * Math.sin(t * 5.3), 1 + 0.08 * Math.cos(t * 6)); }
      root.position.y = Math.sin(t * 0.6) * 0.04;
      root.rotation.x = Math.sin(t * 0.45) * 0.004;
    },
  };
}
