# Architecture

## Principle: one geometry source of truth

`packages/geometry` turns a structure definition plus parameters into a **build**:

- **panels**: polygons in artboard space (mm, y-down), each with a semantic id (`front`, `top_lid`, `glue`…), a role, and an optional hinge to a parent panel (fold angle and fold order).
- **dieline**: cut lines are polygon edges minus hinge segments, and crease lines are the hinges. They export to SVG, DXF and PDF.
- **fold rig**: `foldState(build, t)` computes a matrix per panel for any `t ∈ [0, 1]` (flat → closed) by composing rotations along the hinge tree. Hinge axes are oriented so a positive angle always folds towards the unprinted side.
- **meshes**: `panelMesh()` triangulates each panel (earcut) with outside and inside faces and board-edge strips.

**UV space is the artboard itself** (`u = x / width`, `v = 1 − y / height`). Whatever is drawn on the 2D artboard lands at exactly that spot on the 3D model, at any size. Surface models (can, bottle, jar, tube, pouch) are procedural meshes whose UVs map onto a label artboard the same way.

The same code runs in the browser and on the server, and property tests (fast-check) prove for random dimensions that dielines never overlap and folds close to the exact requested size.

## Document model

`packages/document` defines the project as a versioned Zod schema: structure + params, material, scene, and two **surfaces** (outside, inside), each a list of layers (image, svg, text, shape, code).

Each layer stores its absolute geometry **and** an anchor relative to its panel's bounding box. When dimensions change, `reflowDocument()` repositions every layer according to its fit policy (`scale`, `stretch`, `fixed`). `splitImageIntoPanels()` converts flat print artwork into per-panel crops, adding bleed only on cut edges, so it stays registered through any resize. `preflight()` checks print readiness.

Inside artwork is authored in a mirrored view (`insideView()`), so it reads correctly when the box is opened.

## Web app (`apps/web`)

```
Zustand store (doc, build, history) ──► DesignCanvas (Fabric.js, mm units, dieline overlay)
          │                                   │ edits → store.updateLayer (re-anchors)
          ▼
 useSurfaceMaps (debounced) ──► renderSurfaceMaps: Fabric StaticCanvas → colour map
                                 + roughness/metalness, bump and holo masks for finishes
          ▼
 Viewer (React Three Fiber) ──► createPackageObject(build): meshes + PBR materials + fold
```

- **Exports** run on the user's device: tiled offscreen rendering for any image size, and WebCodecs + Mediabunny for MP4/WebM. Three.js exporters write GLB/USDZ/OBJ, and pdf-lib writes print PDFs.
- **Imports**: pdf.js for PDF/AI, ag-psd for PSD, and sanitised SVG. All are loaded lazily.
- **Persistence**: IndexedDB for guest projects, the REST API for account projects, and `.op3d` zip files for portability.

## API (`apps/api`)

Fastify + Better Auth + Drizzle ORM.

- **Database:** PostgreSQL via `DATABASE_URL`, or embedded PGlite on disk when unset. Migrations run on start.
- **Storage:** local disk or any S3-compatible service.
- **Routes:**
  - `/api/auth/*` (Better Auth)
  - `/api/projects` (CRUD, optimistic concurrency via `baseVersion`, last 30 versions kept)
  - `/api/shares` (multipart upload of rendered maps + GLB + poster, optional scrypt password, expiry)
  - `/files/*` (only files registered to a share)
  - `/api/convert` (EPS → PDF with Ghostscript `-dSAFER`)
- **Hardening:**
  - rate limits
  - magic-byte validation of uploads
  - storage keys validated against traversal
  - owner checks on every project and share query
  - security headers
  - the web app served from the same origin in production
