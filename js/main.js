/* ============================================================
   THE RESONANCE CAVE — Main Application
   ============================================================

   Architecture Overview
   ---------------------
   1. Three.js scene with fog, a floor plane, and 4 emissive
      geometric "monolith" shapes representing sound sources.
   2. PointerLockControls for first-person movement (WASD)
      locked to the XZ plane (no flying / falling).
   3. Web Audio API spatial audio with THREE.PositionalAudio,
      directional sound cones, per-source AnalyserNodes for
      audio-reactive visuals, and a proximity-based dry/wet
      convolution reverb mix.

   Audio Node Routing (per source)
   --------------------------------
   Each audio source has TWO parallel signal paths:

       AudioBufferSourceNode (managed by THREE.PositionalAudio)
                |
                +--> [PositionalAudio internal PannerNode] --> DRY GainNode --> destination
                |
                +--> WET GainNode --> global ConvolverNode --> destination

   - The DRY path uses the standard THREE.PositionalAudio pipeline
     which includes the PannerNode for 3D spatialization and
     directional cones.
   - The WET path taps the source BEFORE the panner via a custom
     GainNode routed into a shared ConvolverNode (impulse response
     reverb).  This "send" gain is modulated by distance:
       • Close to source  → high dry, low wet  (intimate, direct)
       • Far from source   → low dry, high wet  (echoey, diffuse)
     This simulates sound reverberating through a vast cave.

   The AnalyserNode is tapped from the dry path so the frequency
   data reflects the spatialized signal the listener actually hears.

   ============================================================ */

import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

/* ============================================================
   PLACEHOLDER AUDIO URLs
   ============================================================
   These are free, openly-licensed audio files used for testing.
   Replace them with your own stems in ./assets/audio/ later.
   ============================================================ */
const AUDIO_STEMS = [
  // Stem 1 — ambient pad
  'https://cdn.freesound.org/previews/612/612095_5674468-lq.mp3',
  // Stem 2 — soft drone
  'https://cdn.freesound.org/previews/463/463063_4628883-lq.mp3',
  // Stem 3 — textural hum
  'https://cdn.freesound.org/previews/514/514816_1378168-lq.mp3',
  // Stem 4 — bell-like tone
  'https://cdn.freesound.org/previews/411/411462_5121236-lq.mp3',
];

// Impulse Response for the ConvolverNode (cave-like reverb)
const IR_URL =
  'https://cdn.freesound.org/previews/376/376065_168466-lq.mp3';

/* ============================================================
   DOM REFERENCES
   ============================================================ */
const overlay       = document.getElementById('overlay');
const overlayTitle  = document.getElementById('overlay-title');
const progressBar   = document.getElementById('progress-bar');
const overlaySubtitle = document.getElementById('overlay-subtitle');
const enterBtn      = document.getElementById('enter-btn');
const headphoneHint = document.getElementById('headphone-hint');
const crosshair     = document.getElementById('crosshair');
const instructions  = document.getElementById('instructions');

/* ============================================================
   THREE.JS CORE SETUP
   ============================================================ */
const scene    = new THREE.Scene();
const camera   = new THREE.PerspectiveCamera(
  70,                                   // FOV
  window.innerWidth / window.innerHeight, // Aspect ratio
  0.1,                                  // Near clip
  200                                   // Far clip
);
camera.position.set(0, 1.6, 0);        // Average eye height

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // Cap for perf
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.8;
document.body.appendChild(renderer.domElement);

/* --- Fog --------------------------------------------------- */
scene.fog = new THREE.FogExp2(0x030308, 0.045); // Dark exponential fog
scene.background = new THREE.Color(0x030308);

/* ============================================================
   RESIZE HANDLER
   ============================================================
   Updates camera projection and renderer dimensions whenever
   the browser (or iframe host) resizes. Using a debounce-like
   approach via the native event is fine here because Three.js
   setSize is cheap.
   ============================================================ */
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ============================================================
   LIGHTING
   ============================================================ */
// Dim ambient fill so the cave is never pitch black
const ambientLight = new THREE.AmbientLight(0x120818, 0.6);
scene.add(ambientLight);

// Subtle point light at the player start for a "headlamp" feel
const headlamp = new THREE.PointLight(0x8866aa, 0.7, 30);
headlamp.position.copy(camera.position);
scene.add(headlamp);

/* ============================================================
   FLOOR
   ============================================================ */
const floorGeometry = new THREE.PlaneGeometry(100, 100);
const floorMaterial = new THREE.MeshStandardMaterial({
  color: 0x0a0a0f,
  roughness: 0.95,
  metalness: 0.0,
});
const floor = new THREE.Mesh(floorGeometry, floorMaterial);
floor.rotation.x = -Math.PI / 2; // Lay flat
floor.receiveShadow = true;
scene.add(floor);

/* ============================================================
   CAVE WALLS — Surrounding cylinders give the cave enclosure
   ============================================================ */
const wallGeometry = new THREE.CylinderGeometry(40, 42, 20, 64, 1, true);
const wallMaterial = new THREE.MeshStandardMaterial({
  color: 0x08060d,
  roughness: 1.0,
  metalness: 0.0,
  side: THREE.BackSide,  // Render inside face
});
const walls = new THREE.Mesh(wallGeometry, wallMaterial);
walls.position.y = 10;
scene.add(walls);

// Ceiling disc
const ceilGeometry = new THREE.CircleGeometry(40, 64);
const ceilMaterial = new THREE.MeshStandardMaterial({
  color: 0x050510,
  roughness: 1.0,
  side: THREE.BackSide,
});
const ceiling = new THREE.Mesh(ceilGeometry, ceilMaterial);
ceiling.rotation.x = Math.PI / 2;
ceiling.position.y = 20;
scene.add(ceiling);

/* ============================================================
   SOUND SOURCE DEFINITIONS
   ============================================================
   Each entry describes one floating geometric monolith and its
   associated audio stem.
   ============================================================ */
const SOURCE_DEFS = [
  {
    name: 'Crystal Alpha',
    position: new THREE.Vector3(8, 2.0, -6),
    geometry: new THREE.OctahedronGeometry(0.7, 0),
    color: 0x7b5ea7,
    emissive: 0x7b5ea7,
    rotationSpeed: new THREE.Vector3(0.003, 0.005, 0.002),
  },
  {
    name: 'Monolith Beta',
    position: new THREE.Vector3(-7, 2.5, -8),
    geometry: new THREE.BoxGeometry(0.5, 2.0, 0.5),
    color: 0x3a7ca5,
    emissive: 0x3a7ca5,
    rotationSpeed: new THREE.Vector3(0.001, 0.003, 0.001),
  },
  {
    name: 'Prism Gamma',
    position: new THREE.Vector3(-5, 1.8, 7),
    geometry: new THREE.TetrahedronGeometry(0.9, 0),
    color: 0xa75e7b,
    emissive: 0xa75e7b,
    rotationSpeed: new THREE.Vector3(0.004, 0.002, 0.003),
  },
  {
    name: 'Shard Delta',
    position: new THREE.Vector3(6, 3.0, 9),
    geometry: new THREE.IcosahedronGeometry(0.6, 0),
    color: 0x5ea77b,
    emissive: 0x5ea77b,
    rotationSpeed: new THREE.Vector3(0.002, 0.004, 0.002),
  },
];

/* ============================================================
   CREATE MONOLITH MESHES & POINT LIGHTS
   ============================================================ */
const monoliths = []; // { mesh, def, pointLight }

SOURCE_DEFS.forEach((def) => {
  const material = new THREE.MeshStandardMaterial({
    color: def.color,
    emissive: def.emissive,
    emissiveIntensity: 0.4,
    roughness: 0.3,
    metalness: 0.6,
  });

  const mesh = new THREE.Mesh(def.geometry, material);
  mesh.position.copy(def.position);
  scene.add(mesh);

  // Small point light near each monolith to illuminate surroundings
  const light = new THREE.PointLight(def.emissive, 0.6, 12);
  light.position.copy(def.position);
  scene.add(light);

  monoliths.push({ mesh, material, def, pointLight: light });
});

/* ============================================================
   PARTICLE DUST — floating particles for atmosphere
   ============================================================ */
const PARTICLE_COUNT = 600;
const particlesGeometry = new THREE.BufferGeometry();
const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
for (let i = 0; i < PARTICLE_COUNT; i++) {
  particlePositions[i * 3]     = (Math.random() - 0.5) * 60;
  particlePositions[i * 3 + 1] = Math.random() * 15;
  particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 60;
}
particlesGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));

const particlesMaterial = new THREE.PointsMaterial({
  color: 0x6644aa,
  size: 0.06,
  transparent: true,
  opacity: 0.4,
  depthWrite: false,
});
const particles = new THREE.Points(particlesGeometry, particlesMaterial);
scene.add(particles);

/* ============================================================
   AUDIO — THREE.AudioListener + LoadingManager
   ============================================================ */
const listener = new THREE.AudioListener();
camera.add(listener);

// We'll store per-source audio data here after loading
const audioSources = []; // { positionalAudio, analyser, wetGain, dataArray }

// Global convolver (reverb) — set up after IR loads
let convolver = null;
let convolverGain = null; // Master wet output gain

/* ============================================================
   LOADING
   ============================================================
   We use THREE.LoadingManager to track progress across all
   audio assets (4 stems + 1 IR).
   ============================================================ */
const loadingManager = new THREE.LoadingManager();
const audioLoader    = new THREE.AudioLoader(loadingManager);

// Track loading progress for the UI bar
loadingManager.onProgress = (_url, loaded, total) => {
  const pct = Math.round((loaded / total) * 100);
  progressBar.style.width = `${pct}%`;
  overlaySubtitle.textContent = `${loaded} / ${total} assets`;
};

loadingManager.onLoad = () => {
  // All assets loaded — show the enter button
  overlayTitle.textContent = 'The Resonance Cave';
  overlaySubtitle.textContent = '';
  progressBar.style.width = '100%';
  enterBtn.style.display = 'inline-block';
  headphoneHint.style.display = 'block';
};

loadingManager.onError = (url) => {
  console.warn(`[LoadingManager] Failed to load: ${url}`);
  overlaySubtitle.textContent = 'Some assets failed to load — experience may be degraded.';
  // Still allow entry even if a stem failed
  enterBtn.style.display = 'inline-block';
  headphoneHint.style.display = 'block';
};

/* ============================================================
   LOAD IMPULSE RESPONSE → ConvolverNode
   ============================================================ */
audioLoader.load(IR_URL, (buffer) => {
  /*
   * We build the convolver using the raw Web Audio API rather
   * than Three.js helpers because Three.js doesn't have a
   * built-in ConvolverNode wrapper.
   *
   * Signal flow:
   *   [each source's wetGain] ---> convolver ---> convolverGain ---> destination
   */
  const ctx = listener.context;          // The shared AudioContext
  convolver = ctx.createConvolver();
  convolver.buffer = buffer;

  convolverGain = ctx.createGain();
  convolverGain.gain.value = 0.7;        // Master reverb level

  convolver.connect(convolverGain);
  convolverGain.connect(ctx.destination);
});

/* ============================================================
   LOAD AUDIO STEMS → PositionalAudio + Custom Node Graph
   ============================================================ */
AUDIO_STEMS.forEach((url, index) => {
  audioLoader.load(url, (buffer) => {
    const def      = SOURCE_DEFS[index];
    const monolith = monoliths[index];
    const ctx      = listener.context;

    /* --- THREE.PositionalAudio (Dry Path) --- */
    const positionalAudio = new THREE.PositionalAudio(listener);
    positionalAudio.setBuffer(buffer);
    positionalAudio.setLoop(true);
    positionalAudio.setVolume(0.9);

    // Distance model — controls how fast the dry signal fades
    positionalAudio.setRefDistance(2);
    positionalAudio.setRolloffFactor(2.5);
    positionalAudio.setMaxDistance(50);
    positionalAudio.setDistanceModel('inverse');

    /*
     * DIRECTIONAL SOUND CONES
     * -----------------------
     * coneInnerAngle : full-volume cone in front of the object (degrees)
     * coneOuterAngle : transition zone before full attenuation
     * coneOuterGain  : gain when listener is fully behind the object
     *
     * Effect: standing behind a monolith makes it sound muffled/quiet.
     * The panner's orientation is set by Three.js to match the
     * object's world-space forward direction.
     */
    const panner = positionalAudio.panner;
    panner.coneInnerAngle = 180;
    panner.coneOuterAngle = 300;
    panner.coneOuterGain  = 0.15;

    /*
     * ANALYSER NODE (for audio-reactive visuals)
     * -------------------------------------------
     * We tap the dry signal after the panner so frequency data
     * reflects what the listener actually hears (spatialized).
     *
     * positionalAudio.gain (GainNode) → analyser → destination
     *
     * Three.js connects positionalAudio.gain → listener.gain
     * internally.  We insert our analyser in parallel (it doesn't
     * modify the signal, only reads it).
     */
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.8;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    // Connect the positionalAudio's output gain → analyser (parallel tap)
    positionalAudio.gain.connect(analyser);

    /*
     * WET SEND — Reverb Path
     * ----------------------
     * We create a separate GainNode ("wetGain") connected from the
     * source node BEFORE the panner so the reverb gets the raw,
     * non-spatialized signal.  This is important because the
     * ConvolverNode produces its own spatial impression.
     *
     * The wetGain value is modulated each frame based on distance:
     *   close → low wet (0.1)   far → high wet (0.8)
     *
     * This is the opposite of the dry signal which the PannerNode
     * attenuates with distance automatically, creating the
     * "cave echo grows as you walk away" illusion.
     *
     * Node graph per source:
     *
     *   source ──┬──> PannerNode ──> Dry GainNode ──> destination
     *            │                         └──> AnalyserNode (tap)
     *            │
     *            └──> wetGain ──> [global convolver] ──> destination
     */
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.1; // Start quiet, modulated in render loop

    // We need to connect from the positionalAudio's internal source.
    // THREE.PositionalAudio stores its source in .source after play().
    // We'll defer the wet connection to when play() is called (see enterExperience).

    // Attach the positionalAudio to the mesh so Three.js updates
    // the panner's position/orientation automatically.
    monolith.mesh.add(positionalAudio);

    audioSources[index] = {
      positionalAudio,
      analyser,
      wetGain,
      dataArray,
      monolith,
      buffer,
    };
  });
});

/* ============================================================
   POINTER LOCK CONTROLS (First-Person)
   ============================================================ */
const controls = new PointerLockControls(camera, document.body);

// Movement state
const movement = { forward: false, backward: false, left: false, right: false };
const MOVE_SPEED = 5.0; // Units per second
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();

controls.addEventListener('lock', () => {
  crosshair.style.display = 'block';
  instructions.style.display = 'none';
});

controls.addEventListener('unlock', () => {
  crosshair.style.display = 'none';
  instructions.style.display = 'block';
});

/* --- Keyboard Input ---------------------------------------- */
document.addEventListener('keydown', (e) => {
  switch (e.code) {
    case 'KeyW': case 'ArrowUp':    movement.forward  = true; break;
    case 'KeyS': case 'ArrowDown':  movement.backward = true; break;
    case 'KeyA': case 'ArrowLeft':  movement.left     = true; break;
    case 'KeyD': case 'ArrowRight': movement.right    = true; break;
  }
});

document.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW': case 'ArrowUp':    movement.forward  = false; break;
    case 'KeyS': case 'ArrowDown':  movement.backward = false; break;
    case 'KeyA': case 'ArrowLeft':  movement.left     = false; break;
    case 'KeyD': case 'ArrowRight': movement.right    = false; break;
  }
});

/* ============================================================
   ENTER EXPERIENCE
   ============================================================
   Called when the user clicks "Click to Enter Cave".
   Resumes the AudioContext (required by browser autoplay policy),
   starts all audio stems, connects the wet sends, hides the
   overlay, and locks the pointer.
   ============================================================ */
let experienceStarted = false;

function enterExperience() {
  if (experienceStarted) return;
  experienceStarted = true;

  const ctx = listener.context;

  // Resume AudioContext (must happen inside a user gesture)
  if (ctx.state === 'suspended') {
    ctx.resume();
  }

  // Start each positional audio and wire up the wet send
  audioSources.forEach((src) => {
    if (!src) return;

    const pa = src.positionalAudio;
    pa.play();

    /*
     * Connect the wet send.
     * After .play(), THREE.PositionalAudio creates an internal
     * AudioBufferSourceNode stored at pa.source.  We connect
     * that source → wetGain → convolver.
     *
     * Note: pa.source is recreated every time play() is called.
     * For a looping sound this is fine — it's called once.
     */
    if (pa.source && convolver) {
      pa.source.connect(src.wetGain);
      src.wetGain.connect(convolver);
    }
  });

  // Hide overlay with a fade
  overlay.classList.add('hidden');
  setTimeout(() => { overlay.style.display = 'none'; }, 600);

  // Show instructions and lock pointer
  instructions.style.display = 'block';
  controls.lock();
}

enterBtn.addEventListener('click', enterExperience);

/* Re-lock pointer when clicking after losing focus */
document.addEventListener('click', () => {
  if (experienceStarted && !controls.isLocked) {
    controls.lock();
  }
});

/* ============================================================
   CLOCK & RENDER LOOP
   ============================================================ */
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);

  const delta = clock.getDelta();
  const elapsed = clock.getElapsedTime();

  /* --- First-Person Movement (XZ plane only) --------------- */
  if (controls.isLocked) {
    // Damping
    velocity.x -= velocity.x * 8.0 * delta;
    velocity.z -= velocity.z * 8.0 * delta;

    // Direction from input
    direction.z = Number(movement.forward) - Number(movement.backward);
    direction.x = Number(movement.right) - Number(movement.left);
    direction.normalize();

    if (movement.forward || movement.backward) velocity.z -= direction.z * MOVE_SPEED * delta;
    if (movement.left || movement.right)       velocity.x -= direction.x * MOVE_SPEED * delta;

    controls.moveRight(-velocity.x * delta * 60);
    controls.moveForward(-velocity.z * delta * 60);

    // Lock Y-axis — no flying or falling
    camera.position.y = 1.6;
  }

  // Keep headlamp with camera
  headlamp.position.copy(camera.position);

  /* --- Animate Monoliths ----------------------------------- */
  monoliths.forEach((m) => {
    // Gentle idle rotation
    m.mesh.rotation.x += m.def.rotationSpeed.x;
    m.mesh.rotation.y += m.def.rotationSpeed.y;
    m.mesh.rotation.z += m.def.rotationSpeed.z;

    // Gentle floating bob
    m.mesh.position.y = m.def.position.y + Math.sin(elapsed * 0.8 + m.def.position.x) * 0.15;
  });

  /* --- Animate Particles ----------------------------------- */
  particles.rotation.y += 0.0001;

  /* --- Audio-Reactive Visuals & Proximity Reverb ----------- */
  const listenerPos = camera.position;

  audioSources.forEach((src, i) => {
    if (!src) return;
    const m = monoliths[i];

    /*
     * AUDIO-REACTIVE GEOMETRY
     * -----------------------
     * Read frequency data from the AnalyserNode and compute an
     * average amplitude.  This drives emissiveIntensity and a
     * subtle scale pulse on the mesh.
     */
    src.analyser.getByteFrequencyData(src.dataArray);
    let sum = 0;
    for (let j = 0; j < src.dataArray.length; j++) {
      sum += src.dataArray[j];
    }
    const avg = sum / src.dataArray.length / 255; // Normalized 0-1

    // Emissive intensity: base 0.3, reacts up to 1.5
    m.material.emissiveIntensity = 0.3 + avg * 1.2;

    // Scale pulse: base 1.0, up to 1.15
    const scaleFactor = 1.0 + avg * 0.15;
    m.mesh.scale.setScalar(scaleFactor);

    // Point light intensity reacts too
    m.pointLight.intensity = 0.3 + avg * 1.0;

    /*
     * PROXIMITY-BASED DRY/WET REVERB MIX
     * ------------------------------------
     * Distance from listener to this source determines how much
     * of the wet (reverb) signal we hear vs the dry signal.
     *
     * The dry signal is attenuated by the PannerNode's distance
     * model automatically.  We control the wet send gain manually.
     *
     * Close (< 3 units):  wetGain ≈ 0.05  (almost no reverb)
     * Far   (> 20 units): wetGain ≈ 0.85  (heavy reverb)
     *
     * We use a smoothstep-like curve for a natural transition.
     */
    const dist = listenerPos.distanceTo(m.def.position);
    const minDist = 3;
    const maxDist = 20;
    const t = THREE.MathUtils.clamp((dist - minDist) / (maxDist - minDist), 0, 1);
    // Smoothstep for natural feel
    const wet = t * t * (3 - 2 * t);
    const wetLevel = THREE.MathUtils.lerp(0.05, 0.85, wet);

    src.wetGain.gain.setTargetAtTime(wetLevel, listener.context.currentTime, 0.1);
  });

  /* --- Render ---------------------------------------------- */
  renderer.render(scene, camera);
}

animate();

/* ============================================================
   MEMORY MANAGEMENT / DISPOSAL NOTES
   ============================================================
   If this experience is removed from the DOM (e.g., the iframe
   is navigated away), you should dispose of GPU resources to
   prevent memory leaks.  Call a cleanup function like this:

   function dispose() {
     // Stop all audio
     audioSources.forEach(src => {
       if (src && src.positionalAudio.isPlaying) src.positionalAudio.stop();
       src.wetGain.disconnect();
     });
     if (convolver) convolver.disconnect();
     if (convolverGain) convolverGain.disconnect();
     listener.context.close();

     // Dispose geometries
     floorGeometry.dispose();
     wallGeometry.dispose();
     ceilGeometry.dispose();
     particlesGeometry.dispose();
     monoliths.forEach(m => {
       m.mesh.geometry.dispose();
       m.material.dispose();
     });

     // Dispose materials
     floorMaterial.dispose();
     wallMaterial.dispose();
     ceilMaterial.dispose();
     particlesMaterial.dispose();

     // Dispose renderer (releases WebGL context)
     renderer.dispose();
     renderer.domElement.remove();

     // Remove event listeners
     window.removeEventListener('resize', onResize);
   }

   Call dispose() when the experience should be torn down.
   Three.js does NOT automatically free GPU memory when objects
   are removed from the scene — you must call .dispose() on
   every Geometry, Material, and Texture, plus renderer.dispose().
   ============================================================ */
