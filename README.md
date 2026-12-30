# 3D Cosmos 

Your vault as a realistic universe you can fly through.

3D Cosmos reads the structure of your vault and turns it into astronomy. Folders become planets, notes become
their moons, and everything orbits a living star. As you write, the solar system grows into a galaxy, a group of
galaxies, a universe and finally a multiverse. Click a moon and its note opens.

Beside your own universe you can visit the real Solar System at its true scale, with scientific reports on 31 worlds, and
a black hole that bends the light around it.

The plugin reads names, sizes, dates and which notes link to each other. It never opens the contents of your notes,
never changes your files and never connects to the internet.

> This is an early development release. See [known limitations](#known-limitations).

## Screenshots

All pictures show an invented vault and are unedited.

| | |
| --- | --- |
| ![Saturn with the true gaps in its rings](assets/planet.jpg) | ![Earth at night with city lights and aurora](assets/earth.jpg) |
| ![A galaxy modeled on the Whirlpool](assets/galaxy.jpg) | ![A galaxy modeled on the Sombrero](assets/sombrero.jpg) |
| ![A nebula inside a galaxy](assets/nebula.jpg) | ![A black hole bending the light of its disk](assets/black-hole.jpg) |
| ![A star with sunspots, prominences and a corona](assets/star.jpg) | ![Galaxy clusters along cosmic filaments](assets/universe.jpg) |

![The report on Jupiter inside Obsidian](assets/obsidian.jpg)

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

**Connections**

Linked notes are tied together by thin strings of light, and so are the folders they lie in. Point at a note or folder and
its strings light up while all others fade. Strings that leave a solar system point towards the star where the other note
is. The information panel lists linked notes too.

**The real Solar System**

- The Sun, eight planets, Pluto and 21 moons, with surfaces from NASA spacecraft maps
- True proportions of all sizes and distances. A compressed scale is available in the settings
- Real positions and rotation for the present moment, so the daylight on Earth matches the sky outside
- Eclipses, the measured gaps in Saturn's rings, city lights, aurora, and moons lit by their planet
- A report on every body with figures, structure, discoveries and facts, beside the body itself
- The brightest stars and the Milky Way in their real places

**Galaxies to choose from**

Model your main galaxy on the Milky Way, Andromeda, Triangulum, the Whirlpool, the Pinwheel, the Sunflower, NGC 1300, the
Sombrero, Centaurus A, M87, the Cartwheel or the Large Magellanic Cloud. Each has its own structure and size.

**Black hole**

Every ray of light is followed through curved space around a black hole that does not rotate. The shadow, the photon
ring, the bent image of the disk and the brighter approaching side all follow from the physics. Your ten fullest solar
systems circle it at a safe distance.

**What you see**

- The first ten folders wear the faces of real worlds. Further planets are invented, with ten kinds of terrain, clouds,
  atmospheres and rings
- Stars with moving plasma, sunspots, flares, prominences, coronal loops and mass ejections that stay rooted in the star. Quiet, active and highly
  active stars behave differently, and events come at irregular intervals
- Five kinds of volumetric nebulae that lie in the disc of their galaxy and only show their structure up close
- Galaxies with bars, dust lanes, star clusters and glowing hydrogen, which break up into single stars as you approach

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

The sun and circle buttons in the toolbar open the Solar System and the black hole, and **My universe** brings you back. The
same choice is in the settings under **General**, and as commands.

The command **Show active note in the universe** takes you to the moon of the note you are working on.

## Installation

The plugin is not in the community catalog yet. To install it by hand:

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/flasnutt/obsidian-cosmos/releases/latest).
2. Put them into `<your vault>/.obsidian/plugins/cosmos-universe/`. Create the folder if needed.
3. In Obsidian, open **Settings → Community plugins**, reload the list and turn on **3D Cosmos**.
4. Click the orbit icon in the ribbon, or run **Open universe** from the command palette.

## Requirements

- Obsidian 1.13.1 or newer on Windows, macOS or Linux
- Hardware acceleration turned on
- A graphics processor with WebGL 2. A dedicated one is recommended for the "Cinematic" preset

## Settings

Everything is under **Settings → 3D Cosmos**, and Obsidian's settings search finds each entry.

| Page | What you can change |
| --- | --- |
| General | View (universe, Solar System or black hole), starting view, camera angle, where notes open, panels and labels |
| Universe generation | Progression, thresholds, object limit, distribution, home galaxy, real or invented planets, random or repeatable generation |
| Appearance | Presets, Solar System scale, planet and nebula detail, dust, star density, bloom, exposure, color temperature |
| Stellar effects | Activity, flares, mass ejections, prominences, corona and volumetric quality |
| Camera and navigation | Speeds, limits, transitions, history, keyboard |
| Simulation | Orbits, rotation, speed, inclination, pausing, reduced motion |
| Performance | Resolution, level of detail, shadows, textures, frame rate, automatic optimization |
| Connections | Strings between linked notes: brightness, number, staying lit |
| Labels and information | Which names appear, distances, hover details, panel position |
| Data and synchronization | Included and excluded folders, file types, update delay, rebuilding |
| Advanced | Statistics, object counts, debug log, cache, export and import |

If it runs slowly, choose the "Performance" preset under **Appearance**. "Automatic optimization" is on by default and
lowers the resolution when frames take too long.

## Privacy

- File contents are never read. The plugin uses names, folders, sizes, dates and the link index that Obsidian keeps.
- Nothing is sent anywhere. There are no accounts, keys, analytics or network requests.
- The plugin writes two files, both in its own folder: `data.json` with your settings and `universe.json` with the
  identities of your objects. The second one contains paths from your vault, so leave it out if you share the folder.

## Known limitations

- Desktop only.
- Tested on Windows 11 with an NVIDIA graphics card. macOS, Linux and integrated graphics have not been tested yet.
- In your own universe, distances and sizes are compressed. Only the real Solar System uses true proportions.
- The Moon and Jupiter's large moons are where they really are to within a few degrees. Smaller moons have the right orbits
  but start at an arbitrary point.
- Atmospheres are a little thicker than in nature, because a true one would be thinner than a pixel.
- The northern halves of the moons of Uranus have never been photographed and are filled in. Each report says what is
  measured and what is not.
- Unresolved stars in galaxies, background stars, nebulae and the outer cosmic web are scenery. They do not stand for
  notes and cannot be selected.
- Notes share the surfaces of twelve real moons and planets, varied by tint, rotation and size.
- The plugin file is about 6 MB, because the planet maps are part of it.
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
  core/           Vault index, identities, links, progression, generation, frame loop
  data/           Real bodies, orbits, reports, galaxies and bright stars
  rendering/      Camera, light, planets, stars, nebulae, galaxies, textures
    scenes/       One scene per place: system, galaxy, universe, multiverse, Solar System, black hole
    shaders/      GLSL
  navigation/     History, keyboard, pointer input, picking, search
  ui/             Obsidian view, toolbar, panels, labels
  settings/       Types, defaults, the table that describes every setting
styles/           Interface styles
tests/            Unit tests and the browser preview
assets/maps/      Planet maps that are built into the plugin
scripts/          Checks shared by npm and GitHub Actions, and the map conversion
```

Vault contents become a plain model in `core`, which `rendering` draws. Neither needs Obsidian, so both run in tests
and in the preview.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE). Uses [Three.js](https://threejs.org) (MIT). The planet maps are derived from NASA images; see the
[map credits](assets/maps/CREDITS.md). NASA does not endorse this project.
