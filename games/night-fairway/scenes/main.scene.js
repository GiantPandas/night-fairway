// scenes/main.scene.js — Night Fairway grey-box (phase 1: the throw loop).
// Grammar follows rounds3d/turnpike scenes: node(TypeClass, props, children[]), one root export.
// Tree/basket positions come from scripts/course.js so scene geometry and collision code can
// never drift apart — phase-2 course authoring replaces that file with real hole data.
import { node, Node3D, MeshInstance3D, DirectionalLight3D, WorldEnvironment, Camera3D } from 'draum';
import { NightFairway } from '../scripts/night_fairway.js';
import { HOLE } from '../scripts/course.js';

// Shared materials — dark, desaturated, rough: night woodland reads through fog, not albedo.
const BARK = { color: '#1a1611', roughness: 1 };
const CANOPY = { color: '#0d1410', roughness: 1 };
const GROUND = { color: '#141d16', roughness: 1 };
const METAL = { color: '#3a4148', roughness: 0.55, metalness: 0.6 };
const CHAINS = { color: '#8a9299', roughness: 0.4, metalness: 0.8 };
const DISC = { color: '#d8b060', roughness: 0.55 };

// A silhouette tree: trunk cylinder + canopy cone. Trunk dims match course.js trunkOf().
function tree(x, z, s = 1) {
  return node(Node3D, { name: `Tree_${x}_${z}`, position: [x, 0, z] }, [
    node(MeshInstance3D, { mesh: { shape: 'cylinder', radius: 0.28 * s, height: 4.2 * s }, position: [0, 2.1 * s, 0], material: BARK }),
    node(MeshInstance3D, { mesh: { shape: 'cone', radius: 1.9 * s, height: 5.2 * s, segments: 7 }, position: [0, 5.4 * s, 0], material: CANOPY }),
  ]);
}

// The basket: pole, tray cylinder, chain ring (torus), top band. Hit target = the tray.
function basket(x, z) {
  return node(Node3D, { name: `Basket_${x}_${z}`, position: [x, 0, z], groups: ['basket'] }, [
    node(MeshInstance3D, { mesh: { shape: 'cylinder', radius: 0.06, height: 1.1 }, position: [0, 0.55, 0], material: METAL }),
    node(MeshInstance3D, { mesh: { shape: 'cylinder', radius: 0.34, height: 0.22, segments: 16 }, position: [0, 1.15, 0], material: METAL }),
    node(MeshInstance3D, { mesh: { shape: 'torus', radius: 0.3, tube: 0.02, segments: 24 }, position: [0, 1.32, 0], material: CHAINS }),
    node(MeshInstance3D, { mesh: { shape: 'torus', radius: 0.34, tube: 0.03, segments: 24 }, position: [0, 1.27, 0], material: METAL }),
  ]);
}

export default node(Node3D, { name: 'Main' }, [
  // Night: deep blue-black gradient, low ambient, fog that swallows anything past ~90 m.
  node(WorldEnvironment, {
    background: ['#04060c', '#0a0e1a'],
    ambientEnergy: 0.22,
    fog: { color: '#0a0e1a', near: 25, far: 130 },
  }),
  // One moon. Cool, weak, angled — moonlight shafts come in the atmosphere pass.
  node(DirectionalLight3D, { name: 'Moon', energy: 0.55, color: '#9fb4ff', shadowAutoRange: true }),

  // Game state + player controller (phase 1: the throw loop).
  node(NightFairway, { name: 'NightFairway', groups: ['game'] }),

  // Grey-box fairway: a flat strip from the tee (z=2) to the basket (z=-60).
  node(MeshInstance3D, { name: 'Ground', position: [0, -0.25, -30], mesh: { shape: 'box', size: [60, 0.5, 160] }, material: GROUND }),

  // The disc — hidden while "in hand"; the controller shows/moves it on the throw.
  node(MeshInstance3D, {
    name: 'Disc', groups: ['disc'], position: [HOLE.tee[0], 1.5, HOLE.tee[1]], visible: false,
    mesh: { shape: 'cylinder', radius: 0.14, height: 0.035, segments: 20 }, material: DISC,
  }),

  ...HOLE.trees.map((t) => tree(t.x, t.z, t.s)),
  basket(HOLE.basket[0], HOLE.basket[1]),

  // First-person start position at the tee, looking down the fairway.
  node(Camera3D, { name: 'Camera', groups: ['camera'], position: [HOLE.tee[0], 1.6, HOLE.tee[1]], fov: 70 }),
]);