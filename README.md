# OpenPack3D

**Free, open-source 3D packaging mockups with print-accurate dielines.**

Pick a structure, type your dimensions, drop in your artwork and see it folded in 3D. Export 8K images, videos, AR models and print-ready dielines. No watermarks, no paywalls, no tracking. Self-host it with one command.

> Licence: **GNU AGPL-3.0-or-later**. Your designs and exports belong to you.

## Features

| Area                       | What you get                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Models**                 | Reverse tuck end boxes (both common glue layouts) and straight tuck end box, snap-lock bottom box, mailer box, FEFCO 0427 roll-end mailer with double walls, FEFCO 0201 shipping box, gable box with handle, folding tray and tray lid, counter display, sleeve, stand-up pouch, beverage can, bottle, jar and squeeze tube. All are parametric.                                                                                 |
| **Exact sizing**           | L × W × H (or diameter × height) in mm, cm or inches, plus board thickness and common size presets. The 2D dieline, 3D model and UV map all come from one geometry engine.                                                                                                                                                                                                                                                       |
| **Auto-detect box style**  | Upload a flat dieline artwork (PDF, AI, PSD, SVG or image) and OpenPack3D recognises the box style from its outline, fits the proportions (exact size from PDF/AI), builds the box and wraps the design per panel. Handles printer files that lay the net sideways, print only the visible faces, paint flaps as plain blocks, or add a page border and size notes. Unknown shapes get a clear "box type not available" message. |
| **Panel-aware artwork**    | Every layer is anchored to a panel (front, lid, side…). Resize the box and artwork re-flows instead of drifting across fold lines. **Split into panels** turns a flat print PDF into registered per-panel pieces.                                                                                                                                                                                                                |
| **Design editor**          | Drag, scale, rotate and snap to panels and folds. Text with 10 bundled OFL fonts, shapes, QR codes, EAN-13/UPC barcodes, layers, lock/hide, unlimited undo, inside and outside print.                                                                                                                                                                                                                                            |
| **Imports**                | PNG, JPG, WebP, SVG (sanitised), **PDF, AI** (PDF-compatible) and **PSD**. EPS works through the server when Ghostscript is installed. Artwork the same size as the dieline is placed 1:1 automatically.                                                                                                                                                                                                                         |
| **Materials and finishes** | White/kraft/black/corrugated/metallised board, aluminium, plastics, glass and films. Matte/satin/gloss coating. Per-layer **hot foil** (gold, silver, rose, holographic), **spot UV**, **emboss** and **deboss**.                                                                                                                                                                                                                |
| **3D viewer**              | Orbit/zoom, an open↔closed fold animation with the correct fold order, 5 lighting presets, backgrounds, transparent mode, contact shadow and dimension labels.                                                                                                                                                                                                                                                                   |
| **Print check**            | Low DPI, missing bleed, text outside the safe zone or across folds, tiny text, artwork on hidden glue flaps.                                                                                                                                                                                                                                                                                                                     |
| **Exports**                | PNG/JPG/WebP up to 8K (tiled, transparent). MP4/WebM turntable and fold videos encoded in the browser. GLB, USDZ and OBJ at real-world scale. Print PDF (artwork + cut/crease lines + one plate per finish), SVG and DXF dielines. `.op3d` project files.                                                                                                                                                                        |
| **Share**                  | Read-only 3D links (password, expiry, download toggle), iframe embed code, QR code and **View in AR** on phones.                                                                                                                                                                                                                                                                                                                 |
| **Projects**               | Guest mode saves in the browser (IndexedDB, autosave). Accounts save to the server with optimistic locking and the last 30 versions.                                                                                                                                                                                                                                                                                             |

## Quick start (development)

Requirements: Node 22+, pnpm (`corepack enable`). Docker is **not** required: the API uses embedded PGlite (real Postgres in WASM) and local file storage by default.

```bash
pnpm install
pnpm dev            # web on http://localhost:5173, API on http://localhost:4000
```

Open http://localhost:5173. Without the API running, everything except accounts and share links still works.

```bash
pnpm test           # geometry property tests, document tests, API integration tests
pnpm lint && pnpm typecheck
pnpm build
```

## Self-hosting

```bash
cp .env.example .env              # set PUBLIC_URL and BETTER_AUTH_SECRET (openssl rand -hex 32)
docker compose up -d              # app + PostgreSQL, served on :4000
```

Put it behind any HTTPS reverse proxy (Caddy, nginx, Traefik). See [docs/self-hosting.md](docs/self-hosting.md) for every setting, S3-compatible storage, OAuth and backups.

## Repository layout

```
apps/web            React + Vite app: editor, 3D viewer, share/embed pages
apps/api            Fastify API: auth (Better Auth), projects, shares, files, EPS conversion
packages/geometry   Parametric structure engine: dieline, mesh, UVs, fold rig (pure TypeScript)
packages/document   Project document schema (Zod), anchoring/re-flow, preflight, materials
docs/               Architecture, self-hosting, adding new structures
```

Read [docs/architecture.md](docs/architecture.md) for how the pieces fit together, and [docs/adding-structures.md](docs/adding-structures.md) to contribute a new box style.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md). Commits need a DCO sign-off (`git commit -s`).

## Licence

OpenPack3D is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).
