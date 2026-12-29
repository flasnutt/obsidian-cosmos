# Obsidian Cosmos

Your vault as a realistic universe you can fly through.

Obsidian Cosmos reads the structure of your vault and turns it into astronomy. Folders become planets, notes become
their moons, and everything orbits a living star. As you write, the solar system grows into a galaxy, a group of
galaxies, a universe and finally a multiverse. Click a moon and its note opens.

The plugin only reads names, sizes and dates. It never opens the contents of your notes, never changes your files and
never connects to the internet.

> Version 0.1.0 is the first development release. See [known limitations](#known-limitations).

## Screenshots

All pictures show an invented vault and are unedited.

| | |
| --- | --- |
| ![A star with sunspots, prominences and a corona](assets/star.jpg) | ![A ringed planet with its moons](assets/planet.jpg) |
| ![A spiral galaxy with dust lanes and nebulae](assets/galaxy.jpg) | ![A blue reflection nebula](assets/nebula.jpg) |
| ![Galaxy clusters along cosmic filaments](assets/universe.jpg) | ![Three universes](assets/multiverse.jpg) |

![The plugin inside Obsidian](assets/obsidian.jpg)

## Features

**It grows with your vault**

| Stage | Begins by default | What stands for what |
| --- | --- | --- |
| Solar system | From the start | Folder: planet. Note: moon |
| Galaxy | More than 10 folders | Folder: star. Its subfolders: planets. Notes: moons |
| Multiple galaxies | Vault size over 60 | Group of folders: galaxy |
| Universe | Vault size over 300 | Main areas: clusters along cosmic filaments |
| Multiverse | Vault size over 1200 | Major collections: universes |

Vault size is the number of folders plus one for every 50 notes. A stage is only used if your folder structure can fill
it. Every file and folder appears exactly once. All thresholds can be changed, and you can choose a scale yourself.

**Details worth knowing**

- In a galaxy, a folder with more than six subfolders is divided, so its subfolders get stars of their own.
- Notes directly inside a star's folder orbit that star: the first six as planets, the rest as a belt of minor planets.
- Objects keep their identity. Renaming or moving a note does not change its moon, and adding a folder does not move
  existing stars.
- Nebulae form around some stars. Glowing ones are more likely near recent work, dark ones near empty folders, and
  the remains of old stars near folders you have not touched for a year.

**What you see**

- Ten kinds of planets with their own terrain, clouds, atmospheres and rings, and moons that cast shadows on them
- Stars with moving plasma, sunspots, flares, prominences, coronal loops and mass ejections. Quiet, active and highly
  active stars behave differently, and events come at irregular intervals
- Five kinds of volumetric nebulae: emission, reflection, dark, planetary and supernova remnants
- Spiral, barred, elliptical, lenticular and irregular galaxies with dust lanes

**Getting around**

| Action | Mouse | Keyboard |
| --- | --- | --- |
| Turn | Drag | Arrow keys |
| Move sideways | Right-drag or Shift-drag | W A S D |
| Zoom | Wheel | + and - |
| Select | Click. Notes open, everything else shows details | |
| Fly to an object | Double-click | |
| Enter the next scale | Zoom in, or double-click again | Enter |
| Leave to the larger scale | Zoom out | U |
| Back | Arrow button | Backspace |
| Start position | Home button | H |
| Search | Search button | / |
| Pause | Pause button | Space |

The command **Show active note in the universe** takes you to the moon of the note you are working on.

## Installation

The plugin is not in the community catalog yet. To install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/flasnutt/obsidian-cosmos/releases/latest).
2. Put them into `<your vault>/.obsidian/plugins/obsidian-cosmos/`. Create the folder if needed.
3. In Obsidian, open **Settings → Community plugins**, reload the list and turn on **Obsidian Cosmos**.
4. Click the orbit icon in the ribbon, or run **Open universe** from the command palette.

## Requirements

- Obsidian 1.13.1 or newer on Windows, macOS or Linux
- Hardware acceleration turned on
- A graphics processor with WebGL 2. A dedicated one is recommended for the "Cinematic" preset

## Settings

Everything is under **Settings → Obsidian Cosmos**, and Obsidian's settings search finds each entry.

| Page | What you can change |
| --- | --- |
| General | Starting view, camera angle, where notes open, panels and labels |
| Universe generation | Progression, thresholds, object limit, distribution, galaxy style, random or repeatable generation |
| Appearance | Presets, planet and nebula detail, dust, star density, bloom, exposure, color temperature |
| Stellar effects | Activity, flares, mass ejections, prominences, corona and volumetric quality |
| Camera and navigation | Speeds, limits, transitions, history, keyboard |
| Simulation | Orbits, rotation, speed, inclination, pausing, reduced motion |
| Performance | Resolution, level of detail, shadows, textures, frame rate, automatic optimization |
| Labels and information | Which names appear, distances, hover details, panel position |
| Data and synchronization | Included and excluded folders, file types, update delay, rebuilding |
| Advanced | Statistics, object counts, debug log, cache, export and import |

If it runs slowly, choose the "Performance" preset under **Appearance**. "Automatic optimization" is on by default and
lowers the resolution when frames take too long.

## Privacy

- File contents are never read. The plugin uses names, folders, sizes and dates only.
- Nothing is sent anywhere. There are no accounts, keys, analytics or network requests.
- The plugin writes two files, both in its own folder: `data.json` with your settings and `universe.json` with the
  identities of your objects. The second one contains paths from your vault, so leave it out if you share the folder.

## Known limitations

- Desktop only.
- Tested on Windows 11 with an NVIDIA graphics card. macOS, Linux and integrated graphics have not been tested yet.
- Distances and sizes are compressed. Real proportions would leave nearly everything invisible.
- Unresolved stars in galaxies, background stars, nebulae and the outer cosmic web are scenery. They do not stand for
  notes and cannot be selected.
- Moons share eight surface maps, varied by tint, rotation and size.
- Notes in hidden folders can be shown but not opened, because Obsidian does not index them.
- Files moved outside Obsidian are recognised by creation time and size. If two files share both, they get new
  identities.

## Development

```sh
npm ci
npm run build    # main.js and styles.css in the repository root
npm run preview  # an invented vault in the browser
npm run check    # everything CI checks
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.

### Project structure

```
src/
  main.ts         Plugin entry point: connects vault, settings and views
  core/           Vault index, identities, progression, generation, frame loop
  rendering/      Camera, light, planets, stars, nebulae, galaxies, textures
    scenes/       One scene per scale: system, galaxy, universe, multiverse
    shaders/      GLSL
  navigation/     History, keyboard, pointer input, picking, search
  ui/             Obsidian view, toolbar, panels, labels
  settings/       Types, defaults, the table that describes every setting
styles/           Interface styles
tests/            Unit tests and the browser preview
scripts/          Checks shared by npm and GitHub Actions
```

Vault contents become a plain model in `core`, which `rendering` draws. Neither needs Obsidian, so both run in tests
and in the preview.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE). Uses [Three.js](https://threejs.org) (MIT).
