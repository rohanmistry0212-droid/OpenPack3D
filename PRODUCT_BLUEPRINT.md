# OpenPack3D: Product & Technical Blueprint

**Open-source, self-hostable 3D packaging mockup platform**
**Revision 2:** 25 Nov 2026
**Model:** 100% open source, zero paid services, no paid tiers. Built by two developers (Rohan + Claude).

---

## Build status (26 Nov 2026)

| Milestone                                                                         | Status                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M0 Foundations (monorepo, AGPL, CI, Docker)                                       | ✅ Done                                                                                                                                                                                                                           |
| M1 Geometry kernel (dieline → mesh → UV → fold rig, property tests)               | ✅ Done                                                                                                                                                                                                                           |
| M2 3D viewer (orbit, fold slider, materials, lighting, shadows, dimensions)       | ✅ Done                                                                                                                                                                                                                           |
| M3 2D editor + live artwork on 3D                                                 | ✅ Done                                                                                                                                                                                                                           |
| M4 Accounts, projects, versions, guest mode, `.op3d`                              | ✅ Done                                                                                                                                                                                                                           |
| M5 Ingestion (PNG/JPG/WebP/SVG/PDF/AI/PSD; EPS via server Ghostscript), preflight | ✅ Done (vector PDF is rasterised at 300 DPI)                                                                                                                                                                                     |
| M6 Panel-aware re-flow + split-into-panels                                        | ✅ Done                                                                                                                                                                                                                           |
| M7 Exports (image ≤ 8K, MP4/WebM, GLB/USDZ/OBJ, print PDF/SVG/DXF)                | ✅ Done (GIF not included; render runs client-side)                                                                                                                                                                               |
| M8 Share & embed (password, expiry, AR, iframe)                                   | ✅ Done                                                                                                                                                                                                                           |
| M9 Structure library                                                              | 🟡 12 folding structures (RTE in both glue layouts, STE, snap-lock bottom, mailer, FEFCO 0427 roll-end mailer, FEFCO 0201 shipper, gable, tray, tray lid, counter display, sleeve); pillow and auto-bottom crash-lock still to do |
| M10 Non-box models                                                                | 🟡 5 procedural models (pouch, can, bottle, jar, tube)                                                                                                                                                                            |
| M11 Finishes (foil, holo, spot UV, emboss/deboss)                                 | ✅ Done                                                                                                                                                                                                                           |
| M12 Real-time collaboration (Yjs)                                                 | ⬜ Not started                                                                                                                                                                                                                    |
| M13 Admin & self-host hardening                                                   | 🟡 Hardening, Docker and docs done; no admin UI yet                                                                                                                                                                               |
| M14 Public launch                                                                 | ⬜ Not started                                                                                                                                                                                                                    |

## 0. Summary

OpenPack3D is an open-source web app. A user picks a packaging structure (box, pouch, bottle, can, tube, bag) and types exact dimensions. They upload artwork (JPG/PNG/SVG/PDF/AI/PSD) and see it wrapped accurately on a 3D model. They can rotate it, fold and unfold it, and export it as an image, video, 3D/AR file, print-ready dieline or share link.

**Ground rules for this revision**

- **Everything free and open source.** No paywalls, credits, watermarks, payment gateway or paid SaaS dependencies (no Stripe, Clerk, AWS-only services or paid AI APIs).
- **Self-hostable with one command** (`docker compose up`). Every dependency is an OSS component we can run ourselves.
- **Full-stack from day one:** web app, API, database, storage, job workers and realtime server.
- **AI features are out of scope** for now. Later they can come as an optional plug-in with local models.
- **No timelines or staffing.** The roadmap is an ordered sequence of milestones we execute in order.

**The core idea that beats Pacdora** (shown in the screen recording): Pacdora pastes uploaded artwork onto the dieline as flat pixels. When the box was resized from 120 to 100 mm, the artwork misaligned on the 3D model, with white gaps and a shifted front panel. OpenPack3D's geometry engine knows every panel semantically, so artwork is **anchored to panels and re-flows on resize**, with preflight warnings.

---

## 1. Video analysis (Pacdora, Model 100010 tuck end box)

| Time      | Observation                                                                                                                                                                                                                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0:00      | Editor layout: a left rail (Edit, Models, Layout, AI Background, Video, More, AI Design); Upload, Download dieline (AI, PDF), Material (_White paperboard_) and Size (_120×60×160 mm_); and a top bar with 3D Design, Share, Save and Super export. The bottom bar has zoom, an **Open↔Close fold slider** and view presets. The right rail has Select, Pan, Comment, Undo and Redo. |
| 0:05      | The user orbits the 3D model by mouse drag.                                                                                                                                                                                                                                                                                                                                          |
| 0:10–0:15 | The Custom size panel has L/W/H, an **mm/in** toggle and dimension callouts on the 3D model. Applying regenerates the model, and the URL gets a project id (server-side persistence).                                                                                                                                                                                                |
| 0:21      | The **Upload & Design** 2D editor shows the dimensioned dieline (100/60/160 mm), cut and fold lines, an uploads library, Elements, Text and Tools. A live mini 3D preview with its own fold slider sits beside it, plus **Outside/Inside** print tabs and package colour swatches.                                                                                                   |
| 0:23      | Full-dieline artwork is placed as one image. It has transform handles, smart guides and a rotation handle, and the 3D thumbnail updates live.                                                                                                                                                                                                                                        |
| 0:31–0:35 | On the 3D result the **artwork is misregistered**: panels are offset and white strips are visible. It also carries a watermark.                                                                                                                                                                                                                                                      |

---

## 2. Feature benchmark: Pacdora vs OpenPack3D

| Area               | Pacdora                                            | OpenPack3D target                                                                                                                  |
| ------------------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Library            | 5,000+ mockups, 3,000+ dielines                    | Starts with ~10 parametric boxes and grows through an open **structure-definition format** that the community can contribute to    |
| Size               | L/W/H, mm/in                                       | L/W/H + structure-specific parameters (tuck depth, board thickness, flap style, gusset), mm/cm/in, manufacturable-range validation |
| Artwork            | Pixel paste on dieline                             | **Panel-anchored layers**, auto re-flow on resize, misregistration detector                                                        |
| Upload             | JPG/PNG/SVG (+ PDF/AI via dieline)                 | JPG, PNG, WebP, SVG, **PDF, AI, PSD, EPS, TIFF**; auto-register full-dieline artwork to panels                                     |
| Preflight          | Not shown                                          | DPI per panel, bleed, safe zone, small text, colour space                                                                          |
| Materials/finishes | Material + colour                                  | White/kraft/black board, corrugated flute edge, gloss/matte, **foil, emboss/deboss, spot UV, window**                              |
| Fold animation     | Slider                                             | Slider + correct fold order + exportable animation                                                                                 |
| 3D viewer          | Orbit, presets                                     | Orbit, presets, HDRI lighting, shadows, multi-object scenes, transparent background                                                |
| Export: image      | 2K–8K by paid tier                                 | Up to 8K free, transparent PNG                                                                                                     |
| Export: video      | MP4 by paid tier                                   | MP4/WebM/GIF turntable and fold animations, free                                                                                   |
| Export: 3D/AR      | Not found                                          | **GLB, USDZ, OBJ + WebAR QR**                                                                                                      |
| Export: print      | AI/PDF/DXF (paid)                                  | PDF, SVG, DXF dieline with artwork + spot cut/crease layers                                                                        |
| Share              | Link, embed (paid)                                 | 3D share link, 2D link, password/expiry, iframe embed, AR link, all free                                                           |
| Collaboration      | Comments, limited teams                            | Real-time multiplayer, pinned 3D comments, versions, approvals                                                                     |
| Watermark/licence  | Watermark on free, commercial use only on Business | None. Output belongs to the user                                                                                                   |
| Self-host          | No                                                 | Yes, `docker compose up`                                                                                                           |
| Custom 3D models   | Not supported                                      | Later milestone: upload GLB and define printable regions                                                                           |

**Other tools in the space:** Boxshot (desktop renderer), Esko ArtiosCAD (enterprise CAD), Zakeke/Threekit (embedded configurators), Packify/Mockey (AI mockups, not dimensionally accurate), Smartmockups/Placeit (2D photo mockups), Vectary (generic web 3D). **There is no serious open-source equivalent**, which is our opening to attract users and contributors.

---

## 3. Requirements

### 3.1 Users

- **Designer:** accuracy, finishes, print-ready dielines.
- **Marketer / small brand:** quick, attractive images and videos.
- **Print shop / developer:** self-host, embed the viewer, API.
- **Team:** shared projects, comments, approvals.
- **Instance admin:** manages users, the model catalogue and storage on a self-hosted instance.

### 3.2 Functional modules

**A. Accounts:** email + password, magic link, OAuth (GitHub/Google, configurable), 2FA (TOTP), workspaces with roles (Owner, Admin, Editor, Commenter, Viewer), invitations. **Guest mode:** use the editor without an account, saving locally, then claim projects on sign-up.

**B. Catalogue:** browse/filter/search structures by category; each item has parameters, ranges, materials, default camera and a thumbnail. Admin screens publish structures and models.

**C. Configurator:** dimensions and structure parameters, units, validation; the 3D model regenerates in under 150 ms.

**D. 2D design editor:** dieline canvas with cut/fold/bleed/safe-zone overlays. Layers: image, vector, text, shape, barcode/QR, finish masks (foil/spot UV/emboss). Transform, snapping to panels, smart guides, align/distribute, groups, lock/hide, unlimited undo/redo. Outside and inside surfaces. Fonts: bundled OFL fonts plus user-uploaded fonts. Templates and brand kits.

**E. Ingestion:** formats as above, up to 200 MB. Multi-page PDF picker. Full-dieline artwork auto-registration. CMYK→sRGB preview while the original is preserved. Sandboxed processing.

**F. 3D viewer:** orbit/pan/zoom with inertia, view presets, fold slider, lighting presets + HDRI, ground shadow, background colour/image/transparent, multiple objects, touch gestures, dimension callouts.

**G. Export:** image (PNG/JPG/WebP to 8K), video (MP4/WebM/GIF, turntable/fold/camera path), 3D (GLB/USDZ/OBJ), print (PDF/SVG/DXF dieline with artwork). Batch export. Background jobs with progress.

**H. Share & embed:** 3D viewer link and 2D image link; public/unlisted/password/expiry/workspace-only; iframe + Web Component embed; WebAR QR; view counts.

**I. Collaboration:** real-time co-editing with presence, pinned comments with @mentions, version history and restore, approval status.

**J. Instance administration:** users, storage usage, catalogue, audit log, instance settings (sign-up open/closed, OAuth providers, SMTP).

**K. Developer platform (later):** REST API + API keys, webhooks, embeddable SDK.

### 3.3 Non-functional targets

| Category      | Target                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| Performance   | Editor interactive < 2.5 s; 3D at 60 fps on desktop and ≥ 30 fps on mid-range phones; regeneration < 150 ms |
| Accuracy      | Dieline tolerance ±0.1 mm; artwork position in 3D matches 2D exactly (shared UV space)                      |
| Security      | OWASP ASVS L2 practices, sandboxed file parsers, signed asset URLs, rate limiting, CSRF/XSS protection      |
| Privacy       | No telemetry by default; optional opt-in self-hosted analytics                                              |
| Accessibility | WCAG 2.2 AA for UI; keyboard shortcuts on the canvas                                                        |
| Browsers      | Latest 2 versions of Chrome/Edge/Safari/Firefox; WebGL2 required, WebGPU when available                     |
| Self-host     | A single `docker compose up` on a 2 vCPU / 4 GB box serves a small team                                     |
| i18n          | English first, strings externalized from day one                                                            |

---

## 4. Feasibility

| Capability                     | Difficulty         | Approach (all OSS)                                                                                                                                             |
| ------------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parametric box dielines        | **High (core IP)** | Our own TypeScript geometry kernel: one structure definition → 2D dieline + 3D mesh + UVs + fold rig + panel map                                               |
| Artwork → 3D mapping           | Medium             | UV space = dieline mm space, so the 2D canvas _is_ the texture. No manual UV work                                                                              |
| Pouches/bottles/cans/tubes     | Medium-High        | GLB models made in **Blender** (free) with named UV regions + morph targets for size; JSON sidecar describes printable regions                                 |
| PDF/AI                         | Medium             | **pdf.js** (Apache-2.0) in the browser for preview; **MuPDF** (AGPL) on the server for high-res raster + vector extraction. Most AI files contain a PDF stream |
| PSD / EPS / TIFF               | Medium             | **ag-psd** (MIT), **Ghostscript** (AGPL) for EPS, **sharp/libvips** (Apache/LGPL)                                                                              |
| Rendering quality              | Medium             | **three.js** PBR, HDRI (free Poly Haven assets, CC0), soft shadows, SSAO                                                                                       |
| 4K/8K images                   | Medium             | Client-side tiled offscreen render by default (free compute on the user's GPU); server render worker with headless Chromium for API and batch                  |
| Video                          | Medium             | Browser: **WebCodecs + Mediabunny** (MPL-2.0) to MP4/WebM; server: **FFmpeg**                                                                                  |
| GLB/USDZ/AR                    | Low-Medium         | three.js `GLTFExporter` / `USDZExporter`, **gltf-transform** (MIT) optimization, **model-viewer** (Apache-2.0) for AR                                          |
| Real-time collaboration        | Medium             | **Yjs** (MIT) + **Hocuspocus** (MIT)                                                                                                                           |
| Print-ready PDF                | Medium-High        | **pdf-lib** (MIT) / MuPDF to compose vector artwork + spot "CutContour"/"Crease" layers                                                                        |
| Free hosting for a public demo | Low                | The static web app can live on any free static host; the full stack needs a small VPS (the user's choice)                                                      |

**Verdict: fully feasible with only open-source components.** The biggest effort is the geometry kernel and growing the structure/model library. The technology stack itself is low risk.

**Legal notes**

- Implement industry-standard structures (ECMA/FEFCO styles) from first principles. Never copy Pacdora's geometry, models, UI or branding.
- Use only fonts and assets under OFL, CC0 or MIT-compatible licences.

---

## 5. Licence decision

**Do we need a licence?** Yes. Code published without a licence is legally "all rights reserved", so nobody may use, modify or self-host it, and it is not open source. A licence is what grants those rights.

**Choice: AGPL-3.0-or-later** (recommended):

- Anyone can use, modify and self-host it for free.
- If someone runs a modified version as a public service, they must publish their changes. Nobody can take OpenPack3D, close it and run a competing paid SaaS.
- As the copyright holder, **you can still add a paid hosted cloud later**. That is the proven open-core path used by Cal.com, Plane, Penpot and Grafana.
- It lets us legally use **MuPDF and Ghostscript** (both AGPL), the best PDF/AI/EPS engines. With MIT we would have to avoid them.
- Contributions come in under a **DCO sign-off** (`git commit -s`). If you later want dual licensing, add a CLA then.

Alternatives: **MIT/Apache-2.0** maximize adoption but allow closed commercial forks and rule out MuPDF/Ghostscript.

---

## 6. Architecture

### 6.1 Principles

1. **One geometry source of truth.** The `@openpack3d/geometry` package is pure TypeScript. It runs identically in the browser, the API and the workers, so preview, render and print never disagree.
2. **Modular monolith API + separate workers.** Simple to develop and self-host; heavy jobs are isolated.
3. **Async jobs** for anything slow (ingest, server render, export), with retries and idempotency.
4. **Storage-agnostic:** a local disk driver by default, any S3-compatible store optionally.
5. **Client-side compute first** for rendering and video, which keeps self-hosting cheap. Server workers handle batch, API and heavy files.
6. **Everything typed and validated:** shared Zod schemas from the database to the UI.

### 6.2 System diagram

```mermaid
flowchart LR
  subgraph Browser
    WEB[Web App - React + Vite<br/>Editor, 3D viewer, exports]
    VIEW[Share / Embed / AR viewer]
  end

  WEB -->|HTTPS REST| API
  VIEW --> API
  WEB <-->|WebSocket - Yjs| RT

  API[API Server - Fastify + TS<br/>auth, projects, assets, share, admin]
  RT[Realtime Server - Hocuspocus]
  API --> PG[(PostgreSQL)]
  RT --> PG
  API --> KV[(Valkey<br/>cache, rate limit, queues)]
  API --> STORE[(Storage<br/>local disk or S3-compatible:<br/>SeaweedFS / Garage / MinIO)]
  API --> Q[[BullMQ queues]]

  Q --> ING[Ingest Worker<br/>MuPDF, Ghostscript, sharp, ag-psd]
  Q --> REN[Render Worker<br/>Playwright headless Chromium + three.js]
  Q --> EXP[Export Worker<br/>FFmpeg, gltf-transform, pdf-lib]
  ING --> STORE
  REN --> STORE
  EXP --> STORE

  API --> SMTP[SMTP - any provider<br/>Mailpit in dev]
```

### 6.3 Monorepo layout (pnpm workspaces + Turborepo)

```
openpack3d/
├─ apps/
│  ├─ web/             React 19 + Vite SPA: dashboard, editor, viewer, share pages, admin
│  ├─ api/             Fastify API (modular monolith)
│  ├─ realtime/        Hocuspocus collaboration server
│  └─ worker/          BullMQ workers: ingest, render, export (one image, multiple queues)
├─ packages/
│  ├─ geometry/        ⭐ structure DSL + dieline + mesh + UV + fold rig + panel map (pure TS)
│  ├─ structures/      the structure library (reverse tuck end, mailer, tray…), versioned
│  ├─ scene/           three.js scene, materials, finishes, lighting (shared web + render worker)
│  ├─ document/        design document schema (Zod), Yjs bindings, migrations
│  ├─ editor-core/     2D editor engine: commands, undo/redo, snapping, selection
│  ├─ exporters/       image/video/GLB/USDZ/PDF/SVG/DXF exporters
│  ├─ ui/              design system (Tailwind + Radix/shadcn)
│  ├─ db/              Drizzle schema + migrations
│  ├─ contracts/       shared API types and Zod schemas
│  └─ config/          tsconfig, eslint, prettier presets
├─ assets/             HDRIs (CC0), fonts (OFL), GLB models (Git LFS)
├─ docker/             Dockerfiles + docker-compose.yml (dev & prod)
├─ docs/               architecture, structure-authoring guide, self-hosting guide
├─ .github/            CI workflows, issue/PR templates
├─ LICENSE             AGPL-3.0
├─ CONTRIBUTING.md     DCO, coding standards
└─ README.md
```

### 6.4 Geometry kernel

A structure is defined once, in TypeScript:

```ts
export default defineStructure({
  id: "reverse-tuck-end",
  name: "Reverse Tuck End Box",
  params: {
    L: mm({ min: 20, max: 600, default: 100 }),
    W: mm({ min: 20, max: 400, default: 60 }),
    H: mm({ min: 20, max: 800, default: 160 }),
    t: mm({ min: 0.2, max: 3, default: 0.4 }), // board thickness
  },
  derived: (p) => ({ tuck: Math.min(p.W * 0.75, 25), dust: p.W * 0.9 }),
  panels: ({ L, W, H, tuck }) => [
    panel("front", rect(L, H)),
    panel("side_r", rect(W, H), hinge("front", "right")),
    panel("back", rect(L, H), hinge("side_r", "right")),
    panel("side_l", rect(W, H), hinge("back", "right")),
    panel("glue", glueFlap(H, 15), hinge("side_l", "right")),
    panel("top", rect(L, W), hinge("back", "top"), { foldOrder: 3 }),
    panel("top_tuck", tuckFlap(L, tuck), hinge("top", "top"), { foldOrder: 4 }),
    // dust flaps, bottom closures…
  ],
});
```

**Deterministic outputs:**

1. `dieline`: cut, crease, perforation and bleed paths in mm, exported to SVG/PDF/DXF.
2. `mesh`: per-panel geometry with thickness and correct normals.
3. `uv`: UVs that are the dieline coordinates normalized, so 2D artwork lands exactly there in 3D.
4. `foldRig`: hinge tree, fold order and angle curves, driven by `fold(t ∈ [0,1])`.
5. `panelMap`: semantic panel IDs and rectangles, used for anchoring, re-flow and preflight.

**Non-box models:** a Blender-authored GLB with named UV regions + a JSON sidecar (`printableRegions`, `sizeParams → morph targets`, `labelTemplate`) plugs into the same editor and pipeline.

### 6.5 Design document

- A Yjs document for live editing, periodically snapshotted to Postgres (JSONB) and versioned.
- Layers store `panelId + anchor + relative transform`; absolute positions are computed. This is what makes resize re-flow possible.
- Assets are content-addressed (SHA-256) and deduplicated.
- Schema-versioned with forward migrations, so old projects always open.
- A `.op3d` project file (zip: document JSON + assets) is used for export and import, offline use and backups.

### 6.6 Data model (core tables)

`users`, `sessions`, `accounts` (OAuth), `workspaces`, `memberships`, `invitations`, `projects`, `project_versions`, `documents` (Yjs state), `assets`, `structures`, `models3d`, `export_jobs`, `share_links`, `comments`, `approvals`, `api_keys`, `audit_log`, `instance_settings`.

### 6.7 Export pipeline

- **Client path (default):** render in the browser (tiled for 8K), encode video with WebCodecs, export GLB/USDZ with three.js, and compose PDF/SVG/DXF with our exporters. The output downloads directly or uploads to storage for sharing.
- **Server path (API, batch, low-power devices):** a job goes into BullMQ. The render worker loads the same `@openpack3d/scene` in headless Chromium, renders, and runs FFmpeg/gltf-transform. The result goes to storage and progress reaches the client over WebSocket.

---

## 7. Technology stack (all free & open source)

| Layer                | Choice                                                                                   | Licence               | Why                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------- |
| Language             | TypeScript (strict) everywhere                                                           | Apache-2.0            | One kernel and one set of types across browser and server                                 |
| Package/monorepo     | pnpm + Turborepo                                                                         | MIT                   | Fast, cached builds across packages                                                       |
| Web app              | React 19 + Vite + TanStack Router + TanStack Query                                       | MIT                   | The editor is a heavy client app and needs no SSR; Vite keeps dev fast                    |
| UI                   | Tailwind CSS v4 + Radix UI / shadcn/ui + Lucide icons                                    | MIT/ISC               | Accessible, consistent, quick to build with                                               |
| 3D                   | three.js + React Three Fiber + drei                                                      | MIT                   | Most mature web-3D ecosystem; glTF/USDZ exporters                                         |
| 2D editor canvas     | Fabric.js v6 behind our `editor-core` command layer                                      | MIT                   | Strong object model and SVG import/export; the command layer keeps us library-independent |
| State                | Zustand + Immer; Yjs for documents                                                       | MIT                   | Simple and ready for collaboration                                                        |
| Validation           | Zod                                                                                      | MIT                   | Shared schemas for API, DB and forms                                                      |
| API                  | Fastify + `@fastify/websocket`, `@fastify/multipart`                                     | MIT                   | Fast, small, good plugin ecosystem                                                        |
| Auth                 | Better Auth (email/password, magic link, OAuth, 2FA, organizations)                      | MIT                   | Fully self-hosted; no SaaS                                                                |
| Database             | PostgreSQL 17 + Drizzle ORM                                                              | PostgreSQL/Apache-2.0 | Reliable; JSONB for documents; typed migrations                                           |
| Cache/queues         | Valkey + BullMQ                                                                          | BSD/MIT               | Redis-compatible and truly open source                                                    |
| Realtime             | Hocuspocus + Yjs                                                                         | MIT                   | Production-grade CRDT collaboration                                                       |
| Storage              | Local filesystem driver (default) + S3-compatible driver (SeaweedFS/Garage/MinIO/any S3) | —                     | Works out of the box; scales when needed                                                  |
| PDF/AI               | pdf.js (browser), MuPDF (server)                                                         | Apache-2.0 / AGPL     | Best-in-class parsing                                                                     |
| Other formats        | sharp/libvips, ag-psd, Ghostscript                                                       | Apache/MIT/AGPL       | PSD, TIFF, EPS support                                                                    |
| Video                | WebCodecs + Mediabunny (browser), FFmpeg (server)                                        | MPL-2.0 / LGPL        | Free video export on both paths                                                           |
| 3D optimization & AR | gltf-transform, meshoptimizer, model-viewer                                              | MIT/Apache-2.0        | Small models; zero-install AR                                                             |
| Print output         | pdf-lib + our DXF/SVG writers                                                            | MIT                   | Vector dielines with spot layers                                                          |
| Email                | Nodemailer (any SMTP) + Mailpit for dev                                                  | MIT                   | No email SaaS required                                                                    |
| Testing              | Vitest, fast-check, Playwright, Storybook                                                | MIT                   | Unit, property, E2E and visual-regression tests                                           |
| Observability        | Pino logs, OpenTelemetry, optional GlitchTip/Grafana self-hosted                         | MIT/AGPL              | Debuggable without paid tools                                                             |
| CI                   | GitHub Actions                                                                           | free for public repos | Lint, test, build, E2E on every PR                                                        |
| Deploy               | Docker + docker-compose; Caddy for automatic HTTPS                                       | Apache-2.0            | One-command self-host                                                                     |
| 3D asset authoring   | Blender                                                                                  | GPL (tool only)       | Free modeling for non-box packaging                                                       |

---

## 8. Quality strategy (production-ready, near-zero defects)

No software has literally zero bugs. Our commitment is **zero known critical bugs at each release**, enforced by automation.

**Every pull request must pass:**

1. TypeScript strict, ESLint and Prettier.
2. Unit tests with coverage of at least 90% on `geometry`, `document`, `editor-core` and `exporters`, and 75% overall.
3. **Property-based geometry tests:** for random valid dimensions, panels never overlap in the dieline, the folded mesh closes within 0.01 mm, UVs stay inside [0,1], and the dieline area matches the analytic formula.
4. **Golden files:** the SVG/DXF output for every structure is diffed against approved references.
5. **Visual regression:** canonical 3D renders (structure × material × lighting) compared pixel by pixel in Playwright.
6. **E2E flows:** sign up → choose box → resize → upload PDF → artwork re-flows → export PNG/GLB → share link opens.
7. API contract tests and DB migration tests.
8. Security: dependency audit, CodeQL, and upload fuzzing for parsers.
9. Performance budgets: bundle size, editor load and fps benchmarks.

**Release process:** semantic versioning, changelog, tagged Docker images, migration notes and a smoke test on a fresh `docker compose up`.

---

## 9. Build sequence (milestones, in order)

| #       | Milestone                   | Deliverables                                                                                                                                              | Done when                                                                  |
| ------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **M0**  | Foundations                 | Monorepo, TS/lint/test/CI, docker-compose (Postgres, Valkey, Mailpit), Fastify skeleton, Vite web shell, design system, AGPL licence, README/CONTRIBUTING | `pnpm dev` runs everything locally and CI is green                         |
| **M1**  | Geometry kernel v1          | Structure DSL; **reverse tuck end box**: dieline → mesh → UV → fold rig → panel map; property and golden tests; SVG/DXF/PDF dieline export                | A box of any valid size folds watertight and the dieline exports correctly |
| **M2**  | 3D viewer                   | R3F viewer, orbit/presets, fold slider, materials (white/kraft/black board), lighting/HDRI, shadows, dimension callouts                                   | The resize → 3D cycle works under 150 ms                                   |
| **M3**  | 2D editor + artwork on 3D   | Dieline canvas, layers (image/text/shape), panel snapping, undo/redo, live texture to 3D, outside/inside                                                  | Artwork placed in 2D appears pixel-exact on 3D                             |
| **M4**  | Accounts, projects, storage | Better Auth, workspaces, projects and versions, asset uploads, guest mode + local save, `.op3d` import/export                                             | A user can sign up, save, reopen and version projects                      |
| **M5**  | File ingestion              | PDF/AI/PSD/EPS/TIFF/SVG pipeline (worker), page picker, full-dieline auto-registration, preflight report                                                  | Real-world AI/PDF dieline artwork imports and registers correctly          |
| **M6**  | Panel-aware re-flow         | Anchored layers, resize policies, misregistration detector                                                                                                | The resize scenario from the Pacdora video produces correct output         |
| **M7**  | Exports                     | PNG/JPG/WebP to 8K (transparent), MP4/WebM/GIF turntable and fold, GLB/USDZ/OBJ, print PDF with spot layers; server render worker                         | All formats export and are verified by tests                               |
| **M8**  | Share & embed               | Share links (3D/2D, password, expiry), embed iframe/Web Component, AR QR, OG previews                                                                     | A link opens on mobile with working AR                                     |
| **M9**  | Structure library expansion | +9 boxes: straight tuck end, auto-bottom, mailer, tray + sleeve, two-piece rigid, display, gable, pillow, FEFCO 0201 shipper; structure-authoring docs    | 10 production boxes                                                        |
| **M10** | Non-box models              | Blender pipeline + sidecar format; stand-up pouch, flat pouch, bottle, jar, can, tube, cup, paper bag                                                     | 8+ non-box models with label editing                                       |
| **M11** | Finishes                    | Foil, emboss/deboss, spot UV, lamination, window patch as finish layers                                                                                   | Finishes render realistically and export to print as separate layers       |
| **M12** | Collaboration               | Hocuspocus realtime, presence, pinned comments, approvals, version compare                                                                                | Two browsers co-edit without conflicts                                     |
| **M13** | Admin & self-host hardening | Instance admin, audit log, rate limits, backups, production compose + Caddy, self-hosting guide                                                           | A fresh VPS install takes under 10 minutes                                 |
| **M14** | Public launch               | Docs site, demo instance, GitHub release v1.0, contribution guide for new structures                                                                      | Public v1.0                                                                |
| Later   | —                           | API + SDK + webhooks, BYO 3D models, batch CSV renders, optional local-AI plug-in, i18n, mobile editor                                                    | —                                                                          |

---

## 10. What I need from you (inputs)

1. **Sample artwork files:** 2–5 real dieline artworks (AI and PDF) for boxes you know, ideally including the JACY one from the video. These become our ingestion test fixtures.
2. **Docker runtime on your Mac** (free and open source): `brew install colima docker docker-compose`, then `colima start`. This runs Postgres, Valkey and Mailpit for development.
3. **GitHub account/org name** for the public repository (later, when we publish).
4. **Physical sanity check later:** a printout of our dieline folded at real size, to confirm accuracy.

---

## 11. Risks

| Risk                                                    | Mitigation                                                                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Geometry edge cases (very thin/tall boxes, thick board) | Property-based tests, parameter range validation, board-thickness compensation in the kernel |
| Broken or unusual AI/PDF files                          | Sandboxed workers, clear error messages, raster fallback, fixture library                    |
| Browser GPU limits on mobile                            | Adaptive quality, compressed textures (KTX2), tiled rendering                                |
| Library breadth vs Pacdora                              | An open structure format plus authoring docs, so the community can contribute                |
| Scope creep                                             | Strict milestone order; each milestone ships working and tested                              |

---

### Sources

- Screen recording frames `t_001`–`t_030` (local analysis)
- [Pacdora mockup detail (Model 100010)](https://www.pacdora.com/mockup-detail/tuck-end-boxes-double-tray-mockup-100010?id=72899386) · [Pacdora pricing](https://www.pacdora.com/pricing) · [Pacdora dielines](https://www.pacdora.com/dielines) · [Pacdora 3D creator](https://www.pacdora.com/3d-creator)
- [Capterra: Pacdora alternatives](https://www.capterra.com/p/264674/Pacdora-3D-Packaging-Creator/alternatives/) · [Technicalwall guide](https://technicalwall.com/?p=38590) · [Product Hunt](https://www.producthunt.com/products/pacdora/alternatives)
