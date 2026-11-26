import { buildApp } from "./app";
import { createAuth } from "./auth";
import { config, isProd } from "./config";
import { openDatabase } from "./db";
import { localStorage, s3Storage } from "./storage";

async function main() {
  const database = await openDatabase({
    databaseUrl: config.databaseUrl,
    pgliteDir: config.pgliteDir,
  });
  const auth = createAuth({
    db: database.db,
    secret: config.authSecret,
    baseURL: config.publicUrl,
    trustedOrigins: config.trustedOrigins,
    signupEnabled: config.signupEnabled,
    oauth: config.oauth,
  });
  const storage = config.s3 ? s3Storage(config.s3) : localStorage(config.storageDir);
  const app = await buildApp({
    db: database.db,
    auth,
    storage,
    publicUrl: config.publicUrl,
    trustedOrigins: config.trustedOrigins,
    signupEnabled: config.signupEnabled,
    oauthProviders: Object.entries(config.oauth)
      .filter(([, v]) => v)
      .map(([k]) => k),
    maxUploadMb: config.maxUploadMb,
    maxProjectsPerUser: config.maxProjectsPerUser,
    webDist: config.webDist,
    logger: true,
  });
  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    await database.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `OpenPack3D API ready (${database.kind}, storage: ${config.s3 ? "s3" : "local"}, ${isProd ? "production" : "development"})`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
