# PvME Website

An Astro site for PvME RuneScape 3 guides, resources and tools. Guide content lives in [pvme-guides](https://github.com/pvme/pvme-guides); this repository builds the website and its inline editor.

## Getting started

Use **Node.js 24** and clone `pvme-guides` beside this checkout:

```text
Dev/
  pvme-website/
  pvme-guides/
```

From `pvme-website`, run:

```sh
npm ci
npm run dev
```

Open **http://localhost:4321**. Use this host and port for local authentication. For a different guide location, copy [.env.example](.env.example) to `.env` and set `GUIDES_DIR`. Restart after environment or catalogue changes.

## Making changes

- **Guide content:** edit your local `pvme-guides` checkout.
- **Pages and UI:** `src/pages/`, `src/layouts/`, `src/components/`, `src/styles/`.
- **Browser behavior and editing:** `src/scripts/`.
- **Rendering, source maps and API integration:** `src/lib/`.
- **Navigation, names and classifications:** [Catalogue configuration](catalogue/README.md).
- **Artwork:** `src/assets/bosses/` and `src/assets/slayer/`. Boss images use the URL slug as the filename, such as `ivar.webp` (1200 × 675 WebP).

Development and build commands prepare catalogue data and preset previews automatically. Edit their inputs, not generated files in `catalogue/public/data/`, `public/preset-previews/` or `dist/`. Keep guide and website commits separate.

## Commands

| Command                   | Purpose                                     |
| ------------------------- | ------------------------------------------- |
| `npm run dev`             | Prepare data and start the dev server       |
| `npm run build`           | Prepare data, check types and build `dist/` |
| `npm run preview`         | Preview the built site                      |
| `npm run verify`          | Build and run website and catalogue tests   |
| `npm run catalogue`       | Regenerate catalogue data                   |
| `npm run catalogue:dev`   | Open the catalogue inspector/editor         |
| `npm run discord:refresh` | Refresh Discord channel metadata            |
| `npm run format`          | Format source, tests and this README        |

Run `npm run verify` before sharing changes. For rendering or editor changes, also run:

```sh
npx tsx scripts/audit-source-maps.ts
npx tsx scripts/audit-page-canvas.ts
git diff --check
```

## Editor and deployment

Use **Edit Page → Edit (in place)** for local editing. See [Editor development](docs/editor-development.md) for authentication, submission, recovery and build-time feature switches.

The [Pages workflow](.github/workflows/pages.yml) builds, tests and deploys on pushes to `main`, manual runs and a daily schedule. `SITE_URL` and `BASE_PATH` set the public origin and path. Local builds do not deploy.

## Discord metadata

Development and build commands fetch the [live manifest](https://raw.githubusercontent.com/pvme/pvme-settings/master/manifest/manifest.json). If GitHub is unavailable, they reuse `.cache/discord-manifest.json` and log its snapshot time; without a valid cache, the build stops. Deployed pages receive updates on the next build.

`src/data/public-discord-channels.json` controls which IDs are public. Review visibility before adding IDs; manifest entries alone do not make channels public. Private threads are excluded, and additional `DISCORD_LINKS_FILE` records and directory-derived links use the same public-ID filter.
