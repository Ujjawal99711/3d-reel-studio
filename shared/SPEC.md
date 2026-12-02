# Castle · Knight · Dragon — shared build spec (read fully before building)

Project root: the repo folder. Three.js 0.170 is in node_modules. Final video: 1080x1920 vertical, 30 fps,
mood goes from cold MOONLIGHT (blue, full moon, storm clouds) to FIRELIGHT (dragon fire, orange glow).

## Deliverable per agent
One ES module `models/<name>.js` exporting:
```js
export async function build(THREE, {renderer}) {
  return {
    object,            // THREE.Group, origin at ground centre (y=0 = feet / castle base), +Z = facing direction
    height,            // world units, see scale
    frame: {target:[x,y,z], dist},  // good default camera framing for a full-body turntable
    actions: [...],    // names of motions update() understands
    update(t, action), // pose the model at time t (seconds) for that action. MUST be a pure function of (t, action):
                       // the video renderer jumps to arbitrary t, never steps incrementally. No Math.random at runtime
                       // (seed any randomness at build time).
    parts,             // optional: named sub-objects the video director may need (e.g. dragon.parts.mouth for fire origin)
  };
}
```
Only `three` and `three/addons/...` imports. Everything procedural (geometry + canvas/DataTexture textures generated in code).
No downloaded models or images. Original designs INSPIRED by the user's reference images; do not copy any specific artwork.

## Scale (1 unit = 1 metre)
- Knight: 1.85 tall (2.3 with plume). Dragon: body ~14 long, wingspan ~22, head ~1.6 long. Castle: ~40 wide, keep spires ~45 tall, built on a rocky cliff.

## Look: "as close to realistic as possible"
- MeshStandardMaterial / MeshPhysicalMaterial, real PBR values (metalness 1 for steel, roughness maps, normal/bump maps from canvas noise).
- No flat untextured primitives visible at hero distance: bevel edges, add panel lines, rivets, scales, stone blocks, wear.
- Smooth silhouettes: enough segments; use LatheGeometry / TubeGeometry / ExtrudeGeometry with bevels / custom BufferGeometry.
- Keep total triangles reasonable (<600k per model) because rendering is software WebGL (SwiftShader) — it must render a frame in < 3 s at 1080x1920.

## Motion: "flawless"
- Every motion loops seamlessly or has clear ease-in/out (no pops). Use smooth easing (sin, smoothstep), secondary motion
  (overlapping action, follow-through: cloth, plume, tail, wing membranes lag their bones), weight and anticipation.
- Rig via THREE.Bone/SkinnedMesh OR hierarchical Groups with pivot points at joints. Either is fine; joints must not tear or intersect visibly.

## Lighting rig (provided by harness, don't add your own scene lights except emissive/practical ones on your model)
Modes: 'studio' (neutral check), 'moon' (cold blue key from upper-back-left), 'fire' (orange point light front-low).

## How to test (you MUST look at your renders and iterate)
```
cd <repo folder>
node shared/shoot.mjs <name> out/<name>/v1 '[{"t":0,"yaw":30},{"t":0,"yaw":160},{"t":0,"yaw":280,"mode":"moon"},{"t":1.5,"yaw":20,"mode":"fire","action":"<action>"}]'
```
Shot fields: t, yaw(deg), mode, action, pitch(deg, default 8), dist (multiplier on frame.dist), w, h (default 1080x1350), ground (0 hides ground plane).
Then Read the PNGs and critique them honestly against the reference image and the realism bar. Iterate at least 3 rounds.
For motion, shoot the same yaw at several t values (e.g. 0, 0.25, 0.5, ... 2.0) and check continuity.
Put your renders in out/<name>/ only. Don't touch other agents' files or shared/.

## Handoff log (for the behind-the-scenes cut — important)
Append to log/<name>.md as you work, short timestamped entries (`date +%H:%M`):
- what you built / changed, what a render showed was wrong, how you fixed it, final decision.
Keep the PNG path of each milestone render in the entry (e.g. out/castle/v3_000.png). End with a HANDOFF section:
exported actions, parts, scale, known limits, recommended camera framing for the video director.
