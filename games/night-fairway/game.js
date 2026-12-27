// Night Fairway — a frisbee golf horror game on draum.
// The game header: a plain literal tools read without running it, plus input bindings and sounds.
export const game = {
  format: 1,
  name: 'Night Fairway',
  main: 'scenes/main.scene.js',
  seed: 13,
  view: [1280, 720],
};

// Actions scripts read with Input.isActionPressed / getVector. Mouse look is engine-local camera
// rotation; these are the game's verbs. Draft bindings — the throw-feel phase (TASKS T1.1) tunes them.
export const input = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  throw: ['mouse:left'],      // hold = charge, release = throw
  torch: ['KeyF'],            // flashlight toggle — light vs dark is the horror axis
  discDriver: ['Digit1'],
  discMid: ['Digit2'],
  discPutter: ['Digit3'],
  interact: ['KeyE'],         // pick up disc / tee off
  card: ['Tab'],              // scorecard
};

// Placeholder ZzFX blips (https://killedbyapixel.github.io/ZzFX/) — the juice/atmosphere phases
// replace these with earshot-rendered takes (sfx/*.mp3 beside game.js, semantic names).
export const sounds = {
  throw: [0.4, , 300, 0.004, 0.02, 0.08, , 1.05, 6, , 420, 0.02, , 0.03, , , , 0.5, , 3200],
  basket: [0.45, , 880, 0.002, 0.01, 0.14, 1, 1.3, , , 1320, 0.04],
  step: [0.2, , 180, 0.001, 0, 0.03, , 0.9, , , -120, 0.002, , 0.05, , , , 0.4, , 900],
};
