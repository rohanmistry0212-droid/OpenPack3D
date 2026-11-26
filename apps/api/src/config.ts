import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const env = process.env;
const bool = (v: string | undefined, d: boolean) =>
  v === undefined ? d : ["1", "true", "yes", "on"].includes(v.toLowerCase());

export const isProd = env.NODE_ENV === "production";
export const dataDir = resolve(env.DATA_DIR ?? join(process.cwd(), "data"));
mkdirSync(dataDir, { recursive: true });

/** Secret for signing sessions. Required in production; generated and persisted in development. */
function authSecret(): string {
  if (env.BETTER_AUTH_SECRET) return env.BETTER_AUTH_SECRET;
  if (isProd)
    throw new Error(
      "BETTER_AUTH_SECRET must be set in production (at least 32 random characters).",
    );
  const file = join(dataDir, ".dev-secret");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  const s = randomBytes(32).toString("hex");
  writeFileSync(file, s, { mode: 0o600 });
  return s;
}

export const config = {
  port: Number(env.PORT ?? 4000),
  host: env.HOST ?? "0.0.0.0",
  /** Public origin of the web app, e.g. https://pack.example.com (used for auth callbacks and links). */
  publicUrl: (env.PUBLIC_URL ?? "http://localhost:5173").replace(/\/$/, ""),
  /** Extra origins allowed to call the API (comma separated). */
  trustedOrigins: (env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  databaseUrl: env.DATABASE_URL,
  pgliteDir: join(dataDir, "pglite"),
  storageDir: join(dataDir, "storage"),
  authSecret: authSecret(),
  signupEnabled: bool(env.SIGNUP_ENABLED, true),
  maxUploadMb: Number(env.MAX_UPLOAD_MB ?? 100),
  maxProjectsPerUser: Number(env.MAX_PROJECTS_PER_USER ?? 2000),
  /** Serve the built web app from this directory (single-container deployments). */
  webDist: env.WEB_DIST ? resolve(env.WEB_DIST) : null,
  s3: env.S3_BUCKET
    ? {
        bucket: env.S3_BUCKET,
        region: env.S3_REGION ?? "us-east-1",
        endpoint: env.S3_ENDPOINT,
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        forcePathStyle: bool(env.S3_FORCE_PATH_STYLE, true),
      }
    : null,
  oauth: {
    github:
      env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET }
        : null,
    google:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
        : null,
  },
};
