// scripts/course.js — hole data. Phase 1 grey-box: ONE flat par-3 so the throw loop is
// playable while it's tuned; the real course format (nine holes, hazards, per-hole wind) is
// T2.1/T2.2 and replaces this file's contents — the scene builder and the controller both read
// from HERE, so geometry and collision can never drift apart.
//
// World convention (matches flight.js): throws travel down -z, +x is the thrower's RIGHT,
// +y up. All positions [x, z] unless noted; radii/heights are metres.
export const HOLE = {
  hole: 1,
  par: 3,
  tee: [0, 2],            // where the round starts (and where a replay re-tees)
  basket: [0, -60],       // tray centre — the hit target
  wind: [0, 0, 0],        // m/s world vector; grey-box hole flies in still air
  // walkable strip (the grey-box ground mesh is 60 x 160 centred at z=-30)
  bounds: { minX: -27, maxX: 27, minZ: -105, maxZ: 5 },
  // silhouette trees — trunk cylinder { radius, height } for collision; s scales the visual
  trees: [
    { x: -8,  z: -15, s: 1.0 },
    { x: 9,   z: -28, s: 1.3 },
    { x: -11, z: -44, s: 0.9 },
    { x: 7,   z: -52, s: 1.1 },
    { x: -6,  z: -62, s: 1.2 },
  ],
};

// trunk collision cylinder derived from the visual scale (scene draws radius 0.28*s, height 4.2*s)
export const trunkOf = (t) => ({ x: t.x, z: t.z, radius: 0.28 * t.s, height: 4.2 * t.s, s: t.s });
export const TRUNKS = HOLE.trees.map(trunkOf);

// basket hit window: horizontal distance to the tray axis, and the y band the tray occupies
export const BASKET = { hitRadius: 0.45, yMin: 0.8, yMax: 1.7, trayY: 1.15 };