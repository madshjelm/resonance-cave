# Project Overview: The Resonance Cave

I am building a 3D interactive web experience hosted on GitHub Pages. It will be embedded directly into a WordPress website via a full-screen `<iframe>`. 

Please generate the complete codebase across `index.html`, `css/style.css`, and `js/main.js` based on the following architecture, design, and performance constraints.

## Tech Stack
- Vanilla HTML, CSS, Vanilla JavaScript.
- Three.js (Use ES modules via a CDN map in the HTML, no bundlers like Webpack/Vite for now). No React or Three Fiber.

## 1. Environment & Iframe Constraints
- The canvas must strictly remain `100vw` and `100vh`. 
- CSS must include `margin: 0; padding: 0; overflow: hidden;` to prevent any scrollbars in the WordPress iframe.
- Include a robust `window.addEventListener('resize')` function to update the camera aspect ratio and renderer size dynamically.
- Performance is critical. Keep code clean and well-commented. Note how to properly dispose of geometries and materials to prevent memory leaks in the host site.

## 2. Loading UX & Autoplay Policy
- Create an absolute-positioned HTML overlay covering the screen. 
- Use Three.js `LoadingManager` and `AudioLoader` to load dummy audio files from placeholder URLs. Assume I will swap these later with files in `./assets/audio/`.
- The overlay should display "Loading..." until the assets are ready.
- Once loaded, display a button: "Click to Enter Cave" and text: "Use headphones if possible for the best experience."
- Clicking the button must trigger `AudioContext.resume()`, hide the overlay, and initialize the First-Person controls.

## 3. Controls & Movement
- Implement Three.js `PointerLockControls` (First-Person Shooter style).
- The user clicks to lock the pointer, uses the Mouse to look around, and WASD to walk on a flat 2D plane (lock the Y-axis so they don't fly or fall).

## 4. Visual Aesthetic
- The scene should be dark and atmospheric. Use `scene.fog` to create depth.
- Create 3 to 4 audio sources represented by floating geometric shapes (e.g., crystals, monoliths) placed around the player.
- Use `MeshStandardMaterial` with emissive properties for these shapes. Include a simple floor plane.

## 5. Audio Engine: Dynamic Spatial & Reactive Routing
I am focusing on interactive sound design using the Web Audio API and `THREE.PositionalAudio`. Implement the following node logic for each sound source:
- **Directional Audio (Sound Cones):** Use the Web Audio API directional cone properties on the `PositionalAudio` panner. If the player is standing behind the object, it should sound muffled/quieter.
- **Audio-Reactive Geometry:** Connect an `AnalyserNode` to each audio source. In the `requestAnimationFrame` loop, use the frequency data to dynamically modulate the `emissiveIntensity` or `scale` of its corresponding 3D mesh.
- **Proximity-Based Dry/Wet Reverb Mix:** 1. Load a placeholder IR `.wav` file into a global `ConvolverNode`.
  2. Create a dynamic send for each audio source. As the `AudioListener` (camera) gets closer to the object, the direct "Dry" signal should be prominent. As the player walks away, the direct signal should attenuate faster than the "Wet" reverb signal, creating the illusion of the sound echoing through a deep cave. 

Please provide the code for `index.html`, `css/style.css`, and `js/main.js`. Explain the custom Web Audio API node routing logic in the JS comments.
