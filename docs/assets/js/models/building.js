// Procedural office buildings for HQ and GBS centres.
// Floors are shown "exploded" so every room (one department each) can be seen and clicked.
import * as THREE from "three";
import { Kit } from "./kit.js";

const ROOM_COLORS = ["#2f6fa8", "#2f8a78", "#7a5fc0", "#b2683a", "#3f8f4f", "#a84f74", "#8a7a2f", "#3e7f9a", "#9a4a4a"];

export function createBuilding(type, rooms, headcount) {
  // rooms: [{ key, name, floor }], headcount: key -> people count
  const kit = new Kit();
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog("#07121c", 50, 110);
  const root = new THREE.Group();
  scene.add(root);
  scene.add(new THREE.HemisphereLight("#d7e8ff", "#0d1a26", 1.2));
  const sun = new THREE.DirectionalLight("#ffffff", 1.8);
  sun.position.set(14, 26, 12);
  scene.add(sun);
  const fill = new THREE.DirectionalLight("#89b8ff", 0.5);
  fill.position.set(-16, 8, -10);
  scene.add(fill);

  const isHQ = type === "HQ";
  const floors = [...new Set(rooms.map((r) => r.floor))].sort((a, b) => a - b);
  const W = isHQ ? 15 : 16, D = isHQ ? 11 : 9.5;
  const GAP = isHQ ? 4.2 : 4.6;
  const SLAB = 0.22, WALL = 1.25;

  // Ground plaza
  const ground = new THREE.Mesh(new THREE.CircleGeometry(70, 64), new THREE.MeshStandardMaterial({ color: "#0e1a25", roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  scene.add(ground);
  const grid = new THREE.GridHelper(60, 30, "#183044", "#132636");
  grid.material.transparent = true; grid.material.opacity = 0.5;
  scene.add(grid);
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(W + 6, 0.2, D + 6), new THREE.MeshStandardMaterial({ color: "#1b2a38", roughness: 0.9 }));
  plaza.position.y = 0.1;
  scene.add(plaza);
  // Trees
  const treeMat = new THREE.MeshStandardMaterial({ color: "#2f6b4f", roughness: 0.9 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: "#4a3a2a" });
  const treeSpots = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    treeSpots.push([Math.cos(a) * (W / 2 + 5.5), Math.sin(a) * (D / 2 + 5)]);
  }
  for (const [x, z] of treeSpots) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.8, 6), trunkMat);
    t.position.set(x, 0.5, z);
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), treeMat);
    c.position.set(x, 1.15, z);
    scene.add(t, c);
  }

  // Lift and stair core, rising through all floors
  const topY = (floors.length - 1) * GAP + WALL + 0.6;
  const coreMat = new THREE.MeshStandardMaterial({ color: isHQ ? "#c2ccd6" : "#9aa7b4", roughness: 0.7 });
  const core = new THREE.Mesh(isHQ ? new THREE.CylinderGeometry(1.1, 1.1, topY, 24) : new THREE.BoxGeometry(1.8, topY, 1.8), coreMat);
  core.position.set(isHQ ? 0 : -W / 2 + 1.2, topY / 2 + 0.2, isHQ ? 0.6 : D / 2 - 1.2);
  root.add(core);

  // Room layout per floor
  const layout = (n) => {
    if (isHQ) {
      // U shape around the core: left, back, right
      return [
        { x: -W / 2 + 2.6, z: 0.6, w: 5.0, d: D - 1.4 },
        { x: 0, z: -D / 2 + 2.25, w: W - 10.7, d: 4.0 },
        { x: W / 2 - 2.6, z: 0.6, w: 5.0, d: D - 1.4 },
      ].slice(0, n);
    }
    const w = (W - 2.6) / n;
    return Array.from({ length: n }, (_, i) => ({ x: -W / 2 + 2.6 + w * i + w / 2, z: -0.9, w: w - 0.25, d: D - 3.2 }));
  };

  const roomAnchors = new Map();
  let colorIdx = 0;
  floors.forEach((f, fi) => {
    const y0 = 0.2 + fi * GAP;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W, SLAB, D), new THREE.MeshStandardMaterial({ color: "#2a3a4a", roughness: 0.8, transparent: fi > 0, opacity: fi > 0 ? 0.45 : 1, depthWrite: fi === 0 }));
    slab.position.y = y0 + SLAB / 2;
    root.add(slab);
    // slab edge glow line
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(slab.geometry), new THREE.LineBasicMaterial({ color: "#3cc8d8", transparent: true, opacity: 0.35 }));
    edge.position.copy(slab.position);
    root.add(edge);
    // Columns between floors
    if (fi < floors.length - 1) {
      const colMat = new THREE.MeshStandardMaterial({ color: "#5c6c7c", roughness: 0.6 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, GAP - SLAB, 8), colMat);
        c.position.set(sx * (W / 2 - 0.3), y0 + SLAB + (GAP - SLAB) / 2, sz * (D / 2 - 0.3));
        root.add(c);
      }
    }
    const floorRooms = rooms.filter((r) => r.floor === f);
    const boxes = layout(floorRooms.length);
    floorRooms.forEach((r, i) => {
      const b = boxes[i];
      const z = kit.zone(r.key, r.name, root);
      const color = ["#3a4d60", "#41566b", "#374a5c"][colorIdx++ % 3];
      const floorMat = kit.mat(color, r.key, null, { roughness: 0.85, metalness: 0.05 });
      kit.box(z, b.w, 0.06, b.d, floorMat, b.x, y0 + SLAB + 0.03, b.z);
      // glass walls
      const glass = kit.mat("#9fc6e6", r.key, null, { opacity: 0.16, roughness: 0.1, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
      const frame = kit.mat("#d5dde5", r.key, null, { roughness: 0.5 });
      const wy = y0 + SLAB + WALL / 2;
      kit.box(z, b.w, WALL, 0.04, glass, b.x, wy, b.z - b.d / 2);
      kit.box(z, b.w, WALL, 0.04, glass, b.x, wy, b.z + b.d / 2);
      kit.box(z, 0.04, WALL, b.d, glass, b.x - b.w / 2, wy, b.z);
      kit.box(z, 0.04, WALL, b.d, glass, b.x + b.w / 2, wy, b.z);
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        kit.box(z, 0.06, WALL, 0.06, frame, b.x + dx * b.w / 2, wy, b.z + dz * b.d / 2);
      }
      kit.box(z, b.w, 0.05, 0.06, frame, b.x, y0 + SLAB + WALL, b.z - b.d / 2);
      kit.box(z, b.w, 0.05, 0.06, frame, b.x, y0 + SLAB + WALL, b.z + b.d / 2);
      // desk islands and people
      const n = Math.max(2, headcount[r.key] || 3);
      const deskMat = kit.mat("#e6ebf0", r.key, null, { roughness: 0.6 });
      const seatMat = kit.mat("#273544", r.key, null);
      const personMat = kit.mat("#f0c9a0", r.key, null, { roughness: 0.8 });
      const shirt = kit.mat(["#3f78ad", "#4f8a6a", "#a85f3a", "#7a5fc0"][i % 4], r.key, null);
      const perIsland = 4;
      const islands = Math.ceil(n / perIsland);
      const cols = Math.max(1, Math.floor(b.w / 2.1));
      for (let k = 0; k < islands; k++) {
        const cx = b.x - b.w / 2 + 1.1 + (k % cols) * 2.1;
        const cz = b.z - b.d / 2 + 1.25 + Math.floor(k / cols) * 2.2;
        if (cz > b.z + b.d / 2 - 0.6) break;
        kit.box(z, 1.5, 0.05, 0.9, deskMat, cx, y0 + SLAB + 0.42, cz);
        for (let s = 0; s < perIsland && k * perIsland + s < n; s++) {
          const px = cx + (s % 2 ? 0.4 : -0.4), pz = cz + (s < 2 ? -0.72 : 0.72);
          kit.box(z, 0.32, 0.3, 0.32, seatMat, px, y0 + SLAB + 0.2, pz);
          const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.22, 4, 8), shirt);
          body.position.set(px, y0 + SLAB + 0.55, pz);
          z.add(body);
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), personMat);
          head.position.set(px, y0 + SLAB + 0.82, pz);
          z.add(head);
        }
      }
      roomAnchors.set(r.key, new THREE.Vector3(b.x, y0 + SLAB + WALL + 0.25, b.z));
    });
  });

  // Roof plate with company mark on the top floor
  const roofY = 0.2 + (floors.length - 1) * GAP + WALL + 0.45;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W * 0.98, 0.06, D * 0.98),
    new THREE.MeshStandardMaterial({ color: "#3cc8d8", transparent: true, opacity: 0.06, depthWrite: false }));
  roof.position.y = roofY;
  root.add(roof);

  const dist = isHQ ? 27 : 23;
  return {
    kind: type, scene, root, kit, zoneAnchors: roomAnchors,
    camera: {
      position: new THREE.Vector3(dist * 0.7, dist * 0.55, dist * 0.8), target: new THREE.Vector3(0, (floors.length - 1) * GAP / 2 + 0.6, 0),
      minDistance: 8, maxDistance: 70, pan: true, maxPolar: Math.PI * 0.48, rotateSpeed: 0.5,
    },
    animate() {},
  };
}
