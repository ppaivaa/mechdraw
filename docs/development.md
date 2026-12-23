# Building and developing mechdraw

## Building from source

You need Node 22 and Rust (`curl https://sh.rustup.rs -sSf | sh`):

```sh
npm install
npm run tauri build        # writes src-tauri/target/release/bundle/
```

## Develop

```sh
npm install
npm run dev                # in a browser at http://localhost:1420
npm run tauri dev          # as the desktop app
npm test                   # unit tests
```

The code is TypeScript with no UI framework:

| Folder | What is there |
|---|---|
| `src/model` | document model, periodic table, valence rules, geometry |
| `src/render` | SVG renderer used by the canvas and every export |
| `src/editor` | the editor (tools, selection, undo) and menus |
| `src/chem` | RDKit bridge, molfiles, label parsing, abbreviations |
| `src/io` | files, CDXML reader and writer, PDF, PNG and TIFF export |
| `src/styles` | journal drawing presets |
| `src-tauri` | the desktop app shell (Tauri 2); `tauri.windows.conf.json` and `tauri.linux.conf.json` hold what differs there |

## Builds and releases

Every merge to `main` that changes the app builds the Mac app by itself. The Windows and Linux apps are built by hand: **Actions** tab, *Windows and Linux app*, *Run workflow*. Builds stay in the **Actions** tab for 14 days, for testing.

To put a build on the download links of the README, open **Actions ▸ Release ▸ Run workflow**. It takes the newest finished builds of `main` and publishes them as a GitHub release, which doesn't expire.

The screenshots in `docs/images` are taken from the app itself.
