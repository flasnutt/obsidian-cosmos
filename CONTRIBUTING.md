# Contributing

Thank you for helping. Bug reports, ideas and pull requests are all welcome.

## Set up

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
git clone https://github.com/flasnutt/obsidian-cosmos.git
cd obsidian-cosmos
npm ci
```

Use `npm ci` rather than `npm install`, so you get the versions in the lockfile.

## Build

| Command | What it does |
| --- | --- |
| `npm run build` | Writes the production `main.js` and `styles.css` to the repository root |
| `npm run dev` | The same without minifying, again after every change |
| `npm run preview` | Shows an invented vault in a normal browser page at `http://127.0.0.1:5199` |

The preview is the quickest way to work on visuals. Choose a vault with `?vault=small`, `medium`,
`large`, `huge` or `vast`, and override any setting in the address, as in `&stellarActivity=2`.

To try the plugin in Obsidian, create a test vault, link or copy the repository to
`<test vault>/.obsidian/plugins/cosmos-universe`, and run `npm run dev`. Do not develop in a vault you care about.

## Test

```sh
npm test         # tests only
npm run check    # types, lint, tests, manifest and build; the same as CI
```

Tests cover everything that decides *what* appears: scanning, identities, progression, generation, settings
and the timing of stellar events. Pictures are not tested automatically, so please attach before and after
captures to a pull request that changes how something looks.

## Code conventions

- TypeScript in strict mode. No `any`.
- `src/core` (except `VaultWatcher.ts`) and `src/rendering` do not import from `obsidian`.
- A new setting is added in three places: its type in `SettingsTypes.ts`, its default in `DefaultSettings.ts` and
  its row in `SettingSpecs.ts`. The settings page, validation and import follow from these.
- Everything that is allocated on the GPU is released in `dispose()`.
- Comments explain why, not what.

Notes on shaders, learned the hard way:

- Put `+ uZero` into the bounds of loops that call noise functions. Otherwise Direct3D unrolls them and
  compiling takes seconds.
- Compile before use with `compileAsync`. A synchronous compile freezes Obsidian.
- Inside ray marching loops, sample with `textureLod`.
- Guard `pow()` against negative input. One invalid pixel becomes a glowing blot in the bloom pass.

## Real data

- Figures in `src/data` come from the NASA planetary fact sheets, the IAU report on cartographic coordinates and the JPL
  mean orbital elements. Tests check them against gravity, Kepler's laws and known events in the sky.
- State in a report's `about` line what on the globe is measured and what is generated.
- To change a map, edit `scripts/prepare-maps.py` and list the source in `assets/maps/CREDITS.md`.

## Branches, commits and pull requests

- Branch from `main`: `feat/<topic>`, `fix/<topic>` or `docs/<topic>`.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat: add ring shadows`.
- Keep a pull request to one topic, describe what a user will notice, and make sure `npm run check` passes.
- Never commit personal notes, vaults or keys.

## Releases

Maintainers run `npm version minor` (or `patch`, `major`). It updates `package.json`, `manifest.json` and
`versions.json` together and creates the tag, for example `0.2.0`. Pushing the tag starts the release workflow, which
attaches `main.js`, `manifest.json` and `styles.css`. Do not create releases by hand on GitHub: they would lack these files.
