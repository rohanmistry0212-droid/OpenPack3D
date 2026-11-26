# Self-hosting OpenPack3D

## Docker (recommended)

```bash
git clone <your-fork-or-the-repo> openpack3d && cd openpack3d
cp .env.example .env
# edit .env: PUBLIC_URL=https://pack.example.com and BETTER_AUTH_SECRET=$(openssl rand -hex 32)
docker compose up -d
```

The app listens on port 4000. Point your HTTPS reverse proxy at it. Example `Caddyfile`:

```
pack.example.com {
  reverse_proxy localhost:4000
}
```

## Without Docker

```bash
corepack enable && pnpm install && pnpm build
cd apps/api
NODE_ENV=production PUBLIC_URL=https://pack.example.com BETTER_AUTH_SECRET=... WEB_DIST=../web/dist node dist/main.js
```

Without `DATABASE_URL` data is stored in embedded PGlite under `DATA_DIR` (default `./data`). That is fine for small teams. Use PostgreSQL for anything larger.

## Settings

| Variable                                                                                                   | Default                 | Purpose                                                                      |
| ---------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| `PUBLIC_URL`                                                                                               | `http://localhost:5173` | Public origin of the app. Used for auth and links.                           |
| `BETTER_AUTH_SECRET`                                                                                       | dev: generated          | **Required in production.** 32+ random characters.                           |
| `DATABASE_URL`                                                                                             | —                       | PostgreSQL connection string. Omit to use PGlite.                            |
| `DATA_DIR`                                                                                                 | `./data`                | PGlite database, local file storage, dev secret.                             |
| `WEB_DIST`                                                                                                 | —                       | Serve the built web app from this folder.                                    |
| `SIGNUP_ENABLED`                                                                                           | `true`                  | Set `false` to close registration.                                           |
| `TRUSTED_ORIGINS`                                                                                          | —                       | Extra allowed origins (comma separated).                                     |
| `MAX_UPLOAD_MB`                                                                                            | `100`                   | Max size per uploaded share file.                                            |
| `MAX_PROJECTS_PER_USER`                                                                                    | `2000`                  | Per-user project cap.                                                        |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`                                                                | —                       | Optional GitHub sign-in.                                                     |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`                                                                | —                       | Optional Google sign-in.                                                     |
| `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` | —                       | Store share files in S3-compatible storage (Garage, SeaweedFS, MinIO, AWS…). |

## Backups

- **PostgreSQL:** `pg_dump` the `openpack3d` database.
- **PGlite / local storage:** back up the whole `DATA_DIR` (stop the app first, or snapshot the volume).
- **Users** can export any project as a portable `.op3d` file from the Export tab.

## Upgrading

Pull the new version and run `docker compose up -d --build`. Database migrations run automatically on start.
