// scenes/main.scene.js — scaffold grey-box: one flat fairway strip, a few silhouette trees,
// one basket, the player, and night lighting. The course-authoring phase (TASKS phase 2) replaces
// the flat ground with real hole data; this exists so the repo boots, renders and passes
// `mp check` from day one. Grammar follows rounds3d/turnpike scenes: node() trees, meshes with
// shape props, WorldEnvironment fog, one DirectionalLight3D moon, Camera3D auto-current.
import { node, Node3D, MeshInstance3D, DirectionalLight3D, WorldEnvironment, Camera3D } from 'draum';
import { NightFairway } from '../scripts/night_fairway.js';

// Shared materials — dark, desaturated, rough: night woodland reads through fog, not albedo.
const BARK = { color: '#1a1611', roughness: 1 };
const CANOPY = { color: '#0d1410', roughness: 1 };
const GROUND = { color: '#141d16', roughness: 1 };
const METAL = { color: '#3a4148', roughness: 0.55, metalness: 0.6 };
const CHAINS = { color: '#8a9299', roughness: 0.4, metalness: 0.8 };

// A silhouette tree: trunk cylinder + canopy cone. Positions are grey-box placeholders.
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

  // Game state + player controller (stub for now — phase 1 fills it in).
  node(NightFairway, { name: 'NightFairway', groups: ['game'] }),

  // Grey-box fairway: a flat strip from the tee (z=0) to the basket (z=-60).
  node(MeshInstance3D, { name: 'Ground', position: [0, -0.25, -30], mesh: { shape: 'box', size: [60, 0.5, 160] }, material: GROUND }),
  tree(-8, -15), tree(9, -28, 1.3), tree(-11, -44, 0.9), tree(7, -52, 1.1), tree(-6, -62, 1.2),
  basket(0, -60),

  // First-person start position at the tee, looking down the fairway.
  node(Camera3D, { name: 'Camera', groups: ['camera'], position: [0, 1.6, 2], fov: 70 }),
]);
