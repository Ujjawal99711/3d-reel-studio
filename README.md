# 3D Reel Studio

A Claude skill and guide for making realistic 3D animated videos from reference images. Specialist AI agents build the characters and scenes in Three.js, then a director scene renders a cinematic video with code-generated sound. No GPU or paid APIs needed.

![Stills from the example film](examples/stills.jpg)

**Example output:** [`examples/demo.mp4`](examples/demo.mp4): a 15.5 s vertical film (1080x1920, 30 fps) of a castle, a knight and a dragon, going from moonlight to firelight. It was built from three reference images with the pipeline in this repo.

---

## What you get

| | |
|---|---|
| **The skill** | [`skills/3d-reel-studio/SKILL.md`](skills/3d-reel-studio/SKILL.md): step-by-step instructions Claude follows to make a 3D video of any subject |
| **The toolkit** | A headless Three.js render harness, a director scene, a frame renderer and a Python sound synthesiser |
| **A worked example** | Three complete procedural models (castle, knight, dragon), the director scene and sound script that made the demo, and the agents' build logs |

It works for any subject you can describe or show in reference images: creatures, characters, vehicles, products, buildings or mascots. The castle, knight and dragon are just the example.

## How it works

```
Reference images + story
        │
        ▼
 1. Brief: story beats, length, format, lighting mood
        │
        ▼
 2. Shared SPEC: module contract, real-world scale, realism + motion rules
        │
        ▼
 3. Specialist agents build in parallel: one per character/set
    (each renders, critiques against the reference, fixes, and logs its work)
        │
        ▼
 4. Director scene: shot list, cameras, staging, lighting arc, particle effects
        │
        ▼
 5. Contact-sheet check → full headless render → Python sound → ffmpeg MP4
```

Every model exposes `update(t, action)` as a pure function of time. Any frame can be rendered on its own, in any order, split across processes.

## Use it in Claude

**Claude app (claude.ai / desktop):** upload [`examples/3d-reel-studio-skill.zip`](examples/3d-reel-studio-skill.zip) as a skill in Claude's settings. Or paste the contents of `SKILL.md` into a chat.

**Claude Code:** copy the skill folder into your skills directory:

```bash
mkdir -p ~/.claude/skills && cp -r skills/3d-reel-studio ~/.claude/skills/
```

Then attach your reference images and ask, for example:

> Make a 15-second vertical 3D video: a robot explorer lands on a red desert planet at sunset and discovers a glowing crystal. Use separate agents for the robot and the landscape.

Claude agrees the brief with you, builds the models, shows you stills, then renders the video.

## Run the example yourself

Requirements: Node 20+, Python 3 with `numpy` and `pillow`, `ffmpeg`, and Playwright's Chromium.

```bash
git clone https://github.com/Ujjawal99711/3d-reel-studio && cd 3d-reel-studio
npm install && npx playwright install chromium

# look at one model in the test harness
node shared/shoot.mjs knight out/knight/test '[{"t":0,"yaw":30},{"t":1,"yaw":20,"mode":"fire","action":"brace"}]'

# render the film (two halves in parallel), sound, then encode
node director/shoot.mjs frames 0:233:30 720 1280 &
node director/shoot.mjs frames 233:465:30 720 1280 &
wait
python3 director/sound.py      # writes audio.wav
ffmpeg -framerate 30 -i frames/f%04d.jpg -i audio.wav \
  -vf "scale=1080:1920:flags=lanczos,format=yuv420p" -c:v libx264 -crf 19 -c:a aac -shortest film.mp4
```

Rendering uses software WebGL (SwiftShader), so no GPU is needed. On a 2-CPU machine the 465-frame example takes about 35–40 minutes.

## Repo structure

```
3d-reel-studio/
├── skills/3d-reel-studio/SKILL.md   the skill Claude follows
├── shared/
│   ├── harness.html                 test page: loads one model, 3 light rigs, orbit camera
│   ├── shoot.mjs                    headless renderer for the harness
│   └── SPEC.md                      contract every specialist agent follows
├── models/                          example procedural models (ES modules)
│   ├── castle.js                    gothic castle on a cliff, moon + clouds, burning windows
│   ├── knight.js                    plate-armour knight, IK rig, cloth + plume motion
│   └── dragon.js                    dragon with rigged wings, hinged jaw, throat glow
├── director/
│   ├── director.html                the film: shots, staging, lighting arc, fire particles
│   ├── shoot.mjs                    renders frames or frame ranges to JPEG
│   ├── top.mjs                      top-down map for placing cameras
│   └── sound.py                     synthesised score and sound effects
├── logs/                            the agents' build logs (what broke and how it was fixed)
└── examples/                        demo.mp4, stills.jpg, skill zip
```

## Model contract

```js
export async function build(THREE, { renderer }) {
  return {
    object,                          // THREE.Group, origin at ground centre, +Z forward
    height,                          // metres
    frame: { target: [x, y, z], dist },
    actions: ['idle', ...],
    update(t, action),               // pure function of time
    parts: { ... },                  // hooks for the director: effect origins, targets, spots
  };
}
```

## Tips

- **Check stills before the full render.** Render 5–6 key moments into one contact sheet first. A round costs about 30 seconds; a full render costs about 40 minutes.
- **Map large sets from above** before placing cameras (`director/top.mjs`).
- **To save tokens,** cap agents at 2–3 critique rounds and make small fixes yourself.
- The full list of pitfalls and fixes is at the end of `SKILL.md`.

## Notes

- Everything is procedural: geometry and textures are generated in code, and no third-party models or images are included.
- Make characters original designs inspired by your references, not copies of existing artworks or trademarked characters.
