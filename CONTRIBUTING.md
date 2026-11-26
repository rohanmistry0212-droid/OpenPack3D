# Contributing to OpenPack3D

Thanks for helping. This guide keeps the project consistent and the release quality high.

## Ground rules

- **Licence:** contributions are accepted under AGPL-3.0-or-later.
- **DCO:** sign every commit (`git commit -s`) to certify you wrote it or have the right to submit it ([developercertificate.org](https://developercertificate.org)).
- **No paid or proprietary dependencies.** Everything must be open source and self-hostable. Fonts, HDRIs and models must be OFL, CC0 or MIT-compatible.
- **No telemetry** unless it is opt-in and self-hosted.

## Development

```bash
corepack enable
pnpm install
pnpm dev
```

A local test account for manual QA can be created on the sign-up page: `qa@openpack3d.test` / `openpack3d-dev-pass` (development only; data lives in `apps/api/data`).

## Before opening a pull request

```bash
pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

CI runs the same checks. A PR is ready when:

1. All checks pass and no new lint warnings are added.
2. Geometry changes come with property tests (`packages/geometry/test`). Any valid dimension must fold to the exact outer size and produce non-overlapping panels.
3. Document schema changes bump `SCHEMA_VERSION` and add a migration in `parseDocument`, so old projects keep opening.
4. UI changes are keyboard-accessible and work in Chrome, Safari and Firefox.
5. User-facing text is clear, specific and free of jargon.

## Adding a packaging structure

See [docs/adding-structures.md](docs/adding-structures.md). New structures are the most valuable contribution.

## Reporting security issues

Please do not open a public issue for vulnerabilities. Email the maintainers privately with steps to reproduce.
