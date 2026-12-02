---
name: 3d-reel-studio
description: Make realistic 3D animated videos (reels, shorts, cinematic clips) from reference images or a story idea, fully in code. Specialist agents build each character or set in Three.js, a director scene stages cameras, lighting and effects, and a headless renderer plus Python sound and ffmpeg produce the MP4. Use when the user wants a realistic 3D animation, a cinematic scene with characters, or "make these characters move in 3D". No GPU or paid APIs needed.
---

# 3D Reel Studio

Turn reference images or a story into a realistic 3D video, entirely in code: Three.js models, a headless browser renderer (software WebGL), Python-synthesised sound, ffmpeg. The reference project in this repo (castle, knight, dragon) is one example; the same pipeline works for any subject: products, vehicles, creatures, architecture, mascots, scenes.

Characters and sets must be ORIGINAL designs inspired by the references, never copies of a specific artwork, logo or trademarked character.

## 0. Agree the brief (one round of questions)
Ask only what changes the build: the story beat by beat, length (10–20 s is typical), format (1080x1920 vertical by default, 30 fps), mood/lighting arc (e.g. "moonlight to firelight", "dawn to noon", "neon night"), and whether to use separate specialist agents (better quality, more tokens) or build everything yourself (cheaper).

## 1. Setup
```bash
npm i                      # three@0.170.0 + playwright (Chromium must be installed)
pip install numpy pillow   # sound + contact sheets; ffmpeg on PATH
```
Folders: `shared/` (harness, shoot script, SPEC), `models/` (one ES module per character/set), `out/<name>/` (test renders), `logs/<name>.md` (agent logs), `director/` (scene, render script, sound).

## 2. Shared harness (already in this repo)
- `shared/harness.html` loads any `models/<name>.js` with three light rigs: `studio` (neutral), plus two mood rigs. Adapt the two mood rigs to the brief's lighting arc.
- `shared/shoot.mjs` serves the repo over a tiny http server, opens the page in headless Chromium with SwiftShader WebGL and screenshots shots:
  `node shared/shoot.mjs <model> out/<model>/v1 '[{"t":0,"yaw":30},{"t":1.5,"yaw":200,"mode":"moon","action":"idle"}]'`
- Test with a simple object first; confirm a PNG comes back before going further.

## 3. Write `shared/SPEC.md`, the contract every builder follows
Adapt the repo's SPEC.md. Keep these rules:
- Module contract: `export async function build(THREE,{renderer})` returns `{object, height, frame:{target,dist}, actions:[...], update(t, action), parts:{...}}`. Origin at ground centre, +Z = facing direction.
- `update(t, action)` is a PURE function of t: no state carried between frames, no runtime Math.random (seed at build time). This lets frames render in any order and in parallel.
- Real-world scale (1 unit = 1 m) written down for every model, so pieces fit together.
- Realism: PBR materials (MeshStandard/Physical), procedural canvas textures (albedo + normal + roughness from one height field), bevelled edges, surface detail (rivets, scales, blocks, seams, wear). No downloaded assets.
- Motion: eased (smoothstep/sine), anticipation, follow-through on secondary parts (cloth, hair, tails, membranes lag their bones), joints never tear or intersect.
- Budget: < 600k triangles, a few seconds per frame on SwiftShader.
- Test loop: render, look at the PNGs, critique against the reference, fix. 2–3 rounds, plus strips of t values for each action.
- Log: timestamped entries in `logs/<name>.md` (built / looked wrong / fix / render path), ending with HANDOFF: actions, parts, scale, limits, suggested framing.
- `parts` = named hooks the director needs (e.g. an effect origin like a mouth or nozzle, a hand, a target surface, a spot to stand on, lights to switch).

## 4. Specialist agents (one per character or set)
Launch them in parallel as background agents. Each brief contains: the reference image path, what to build in plain words, scale, the action list, the parts to export, "read shared/SPEC.md first", and "finish by replying with your 3 best renders, actions/parts, and what is still weakest". While they work, review their latest renders yourself and send back specific fixes. To save tokens, stop them once renders are good enough: the models stay usable at any point because update(t) is pure.

## 5. Director scene (`director/director.html`)
Load every model into one scene and expose `window.renderAt(t)`; everything is a function of t.
- **Map first:** render a top-down orthographic view with a grid and markers (`director/top.mjs`) before placing anything in a large set. Guessing coordinates puts cameras inside walls.
- **Shots:** array of `{s, e, c0, c1, l0, l1, fov}`; camera eases from c0 to c1 and looks from l0 to l1 (smoothstep), with a small sine handheld wobble. Write the shot list as a table first (time, framing, action), then code it.
- **Staging:** place models on parts the set exports (spots, heights); rotate them to face each other; drive each model's action and local time per shot.
- **Lighting arc:** one 0–1 value per mood change blends background, fog colour and light intensities. Build the PMREM environment map ONCE. Move the shadow camera per shot (wide for establishing shots, tight around the subject for close-ups).
- **Effects:** deterministic sprite particles (fire, smoke, sparks, magic, dust). Age = `((t - t0)/life + seededPhase) % 1`, position along a path from a `parts` origin to a target, size and spread grow with age, colour ramps over age, additive blending at about 0.2 opacity, plus 1–2 point lights that ramp with the effect so it lights the scene.
- Flashes (lightning, explosions): an exponentially decaying extra light and background lift.

## 6. Check stills, then render
1. Render 5–6 key moments at 540x960 and paste them side by side into one contact sheet. Look at it, fix framing, repeat (cheap: about 30 s per round).
2. Full render at 720x1280 in two parallel halves, JPEG quality 92 (frame-range mode `start:end:fps`):
   ```bash
   node director/shoot.mjs frames 0:233:30 720 1280 &
   node director/shoot.mjs frames 233:465:30 720 1280 &
   ```
   About 9 s per frame per process on 2 CPUs; a 15 s film takes about 35–40 min. This costs compute, not tokens.

## 7. Sound in Python (`director/sound.py`)
Synthesise everything with numpy and time it to the shot list: ambience (filtered noise), drones, drums (pitch-dropping sine hits), impacts on cuts, creature or machine sounds (modulated sawtooth growls), effects (filtered noise bursts), metallic hits (decaying inharmonic partials). Normalise to 0.95, fade the ends, write WAV.

## 8. Encode and check
```bash
ffmpeg -framerate 30 -i frames/f%04d.jpg -i audio.wav \
  -vf "scale=1080:1920:flags=lanczos,fade=t=in:st=0:d=0.3,fade=t=out:st=14.9:d=0.6,format=yuv420p" \
  -c:v libx264 -preset veryfast -crf 19 -c:a aac -b:a 192k -shortest final.mp4
```
Grab 4 frames from the MP4 (`ffmpeg -ss`), look at them, then deliver. To fix one scene later, re-render only its frame range and re-encode.

## Pitfalls (each cost a render round)
| Problem | Fix |
|---|---|
| `Cannot find package 'playwright'` in .mjs | `createRequire(import.meta.url)('playwright')` |
| Headless WebGL fails | `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist` |
| ES modules won't load | serve over http, not file:// |
| ~3 s/frame wasted | build the PMREM environment once, not per frame |
| Deformed meshes slow (overdraw) | recompute `geometry.boundingSphere` after each per-frame deform so three.js depth-sorts them |
| Shadow acne / moire | `shadow.bias`, custom depth/distance materials with a small offset for double-sided shells |
| Bending an ExtrudeGeometry face does nothing | lids only have outline vertices; build curved faces as a parametric grid |
| Glowing parts look like white plastic | emissive below about 1.5, glow placed deep inside, no point light right on the surface |
| Particle effect is a flat white tube | opacity about 0.2, smaller sprites, warmer hot colour |
| Wide shots near-black | fog density tuned for small scale; about 0.0045 FogExp2 for 100 m framings |
| `window.top = ...` throws | `top` is read-only; use another name |

## Token-saving rules
- Agents cost the most tokens; cap them at 2–3 critique rounds or build simple scenes yourself.
- Review frames as one contact sheet image.
- Small fixes (a glow, a camera) are one-line edits; don't send them back to an agent.
- One full render; fix weak scenes by frame range.
