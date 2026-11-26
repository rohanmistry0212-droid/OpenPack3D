import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import { MaterialSchema, parseDocument, SceneSchema } from "@openpack3d/document";
import { structures } from "@openpack3d/geometry";
import { and, desc, eq, sql } from "drizzle-orm";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z, ZodError } from "zod";
import type { Auth } from "./auth";
import type { Db } from "./db";
import { projects, projectVersions, shareFiles, shares } from "./db/schema";
import type { Storage } from "./storage";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const execFileP = promisify(execFile);

export const VERSION = "0.1.0";
const MAX_VERSIONS = 30;

export interface AppDeps {
  db: Db;
  auth: Auth;
  storage: Storage;
  publicUrl: string;
  trustedOrigins: string[];
  signupEnabled: boolean;
  oauthProviders: string[];
  maxUploadMb: number;
  maxProjectsPerUser: number;
  webDist: string | null;
  logger?: boolean;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, saltB64, hashB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(pw, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

const THUMB = z
  .string()
  .max(1_500_000)
  .regex(/^data:image\/(jpeg|png|webp);base64,/)
  .nullable()
  .optional();

const ShareMetaInput = z.object({
  title: z.string().min(1).max(200),
  projectId: z.string().max(100).nullable().optional(),
  password: z.string().min(4).max(200).nullable().optional(),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  allowDownload: z.boolean().default(true),
  structure: z.object({
    id: z.string().refine((id) => structures.some((s) => s.id === id), "Unknown structure"),
    params: z.record(z.string(), z.number().finite()),
  }),
  material: MaterialSchema,
  scene: SceneSchema,
  units: z.enum(["mm", "cm", "in"]),
  pbr: z
    .object({ roughness: z.number().min(0).max(1), metalness: z.number().min(0).max(1) })
    .optional(),
});

/** Allowed share files and the magic bytes each must start with. */
const SHARE_FILES: Record<string, { type: string; magic: number[] }> = {
  "outside.color": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "outside.rm": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "outside.bump": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "outside.holo": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "inside.color": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "inside.rm": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "inside.bump": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "inside.holo": { type: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  "model.glb": { type: "model/gltf-binary", magic: [0x67, 0x6c, 0x54, 0x46] },
  "poster.jpg": { type: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
};

const hasMagic = (buf: Buffer, magic: number[]) => magic.every((b, i) => buf[i] === b);

async function ghostscriptAvailable(): Promise<boolean> {
  try {
    await execFileP("gs", ["--version"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function toWebHeaders(req: FastifyRequest): Headers {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
    else headers.set(k, String(v));
  }
  return headers;
}

export async function buildApp(deps: AppDeps) {
  const app = Fastify({
    logger: deps.logger ?? false,
    bodyLimit: 64 * 1024 * 1024,
    trustProxy: true,
  });
  const eps = await ghostscriptAvailable();

  await app.register(cors, {
    origin: [deps.publicUrl, ...deps.trustedOrigins],
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(multipart, {
    limits: { fileSize: deps.maxUploadMb * 1024 * 1024, files: 12, fields: 4 },
  });

  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    if (!req.url.startsWith("/embed/")) reply.header("X-Frame-Options", "SAMEORIGIN");
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return reply
        .status(400)
        .send({
          error: `Invalid ${first?.path.join(".") || "input"}: ${first?.message ?? "bad value"}`,
        });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    req.log.error(err);
    return reply.status(500).send({ error: "Something went wrong on the server." });
  });

  // ---------- Auth (Better Auth) ----------
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    async handler(req, reply) {
      const url = new URL(req.url, deps.publicUrl);
      const hasBody = req.method !== "GET" && req.method !== "HEAD" && req.body !== undefined;
      const request = new Request(url, {
        method: req.method,
        headers: toWebHeaders(req),
        body: hasBody ? JSON.stringify(req.body) : undefined,
      });
      const res = await deps.auth.handler(request);
      reply.status(res.status);
      res.headers.forEach((value, key) => {
        if (key.toLowerCase() !== "set-cookie") reply.header(key, value);
      });
      const cookies = res.headers.getSetCookie();
      if (cookies.length) reply.header("set-cookie", cookies);
      return reply.send(res.body ? await res.text() : null);
    },
  });

  const sessionOf = async (req: FastifyRequest) =>
    deps.auth.api.getSession({ headers: toWebHeaders(req) });
  const requireUser = async (req: FastifyRequest) => {
    const s = await sessionOf(req);
    if (!s) throw new HttpError(401, "Please sign in.");
    return s.user;
  };

  app.get("/api/health", async () => ({ ok: true }));
  app.get("/api/info", async () => ({
    name: "OpenPack3D",
    version: VERSION,
    signupEnabled: deps.signupEnabled,
    oauth: deps.oauthProviders,
    eps,
  }));
  app.get("/api/me", async (req) => {
    const s = await sessionOf(req);
    return s ? { user: { id: s.user.id, name: s.user.name, email: s.user.email } } : { user: null };
  });

  // ---------- Projects ----------
  const summary = (p: typeof projects.$inferSelect) => ({
    id: p.id,
    name: p.name,
    structureId: p.structureId,
    thumbnail: p.thumbnail,
    updatedAt: p.updatedAt.toISOString(),
    version: p.version,
  });

  const ownProject = async (id: string, userId: string) => {
    const [p] = await deps.db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.ownerId, userId)));
    if (!p) throw new HttpError(404, "Project not found.");
    return p;
  };

  app.get("/api/projects", async (req) => {
    const user = await requireUser(req);
    const rows = await deps.db
      .select({
        id: projects.id,
        name: projects.name,
        structureId: projects.structureId,
        thumbnail: projects.thumbnail,
        updatedAt: projects.updatedAt,
        version: projects.version,
      })
      .from(projects)
      .where(eq(projects.ownerId, user.id))
      .orderBy(desc(projects.updatedAt))
      .limit(500);
    return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
  });

  app.post("/api/projects", async (req, reply) => {
    const user = await requireUser(req);
    const body = z.object({ document: z.unknown(), thumbnail: THUMB }).parse(req.body);
    const document = parseDocument(body.document);
    const [{ count }] = (await deps.db
      .select({ count: sql<number>`count(*)::int` })
      .from(projects)
      .where(eq(projects.ownerId, user.id))) as [{ count: number }];
    if (count >= deps.maxProjectsPerUser)
      throw new HttpError(403, `Project limit reached (${deps.maxProjectsPerUser}).`);
    const [p] = await deps.db
      .insert(projects)
      .values({
        id: randomUUID(),
        ownerId: user.id,
        name: document.name,
        structureId: document.structure.id,
        document,
        thumbnail: body.thumbnail ?? null,
      })
      .returning();
    reply.status(201);
    return summary(p!);
  });

  app.get<{ Params: { id: string } }>("/api/projects/:id", async (req) => {
    const user = await requireUser(req);
    const p = await ownProject(req.params.id, user.id);
    return { ...summary(p), document: parseDocument(p.document) };
  });

  app.put<{ Params: { id: string } }>("/api/projects/:id", async (req) => {
    const user = await requireUser(req);
    const body = z
      .object({ document: z.unknown(), thumbnail: THUMB, baseVersion: z.number().int().optional() })
      .parse(req.body);
    const document = parseDocument(body.document);
    const current = await ownProject(req.params.id, user.id);
    if (body.baseVersion !== undefined && body.baseVersion !== current.version) {
      throw new HttpError(
        409,
        "This project was changed elsewhere. Reload to get the latest version.",
      );
    }
    const updated = await deps.db.transaction(async (tx) => {
      await tx
        .insert(projectVersions)
        .values({
          projectId: current.id,
          version: current.version,
          name: current.name,
          document: current.document,
        })
        .onConflictDoNothing();
      const [p] = await tx
        .update(projects)
        .set({
          name: document.name,
          structureId: document.structure.id,
          document,
          thumbnail: body.thumbnail ?? current.thumbnail,
          version: current.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(projects.id, current.id), eq(projects.version, current.version)))
        .returning();
      if (!p)
        throw new HttpError(
          409,
          "This project was changed elsewhere. Reload to get the latest version.",
        );
      // Keep the newest MAX_VERSIONS snapshots.
      await tx.execute(
        sql`delete from project_versions where project_id = ${current.id} and version <= ${current.version - MAX_VERSIONS}`,
      );
      return p;
    });
    return summary(updated);
  });

  app.delete<{ Params: { id: string } }>("/api/projects/:id", async (req) => {
    const user = await requireUser(req);
    await ownProject(req.params.id, user.id);
    await deps.db.delete(projects).where(eq(projects.id, req.params.id));
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>("/api/projects/:id/versions", async (req) => {
    const user = await requireUser(req);
    await ownProject(req.params.id, user.id);
    const rows = await deps.db
      .select({
        version: projectVersions.version,
        name: projectVersions.name,
        createdAt: projectVersions.createdAt,
      })
      .from(projectVersions)
      .where(eq(projectVersions.projectId, req.params.id))
      .orderBy(desc(projectVersions.version));
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  });

  app.get<{ Params: { id: string; v: string } }>("/api/projects/:id/versions/:v", async (req) => {
    const user = await requireUser(req);
    await ownProject(req.params.id, user.id);
    const [row] = await deps.db
      .select()
      .from(projectVersions)
      .where(
        and(
          eq(projectVersions.projectId, req.params.id),
          eq(projectVersions.version, Number(req.params.v)),
        ),
      );
    if (!row) throw new HttpError(404, "Version not found.");
    return { document: parseDocument(row.document) };
  });

  // ---------- Shares ----------
  const shareFilesOf = async (slug: string) => {
    const rows = await deps.db.select().from(shareFiles).where(eq(shareFiles.slug, slug));
    return Object.fromEntries(rows.map((r) => [r.key, `/files/${r.storageKey}`]));
  };
  const publicShare = async (s: typeof shares.$inferSelect) => ({
    ...(s.meta as object),
    slug: s.slug,
    title: s.title,
    createdAt: s.createdAt.toISOString(),
    expiresAt: s.expiresAt?.toISOString() ?? null,
    allowDownload: s.allowDownload,
    passwordProtected: !!s.passwordHash,
    views: s.views,
    files: await shareFilesOf(s.slug),
  });
  const loadShare = async (slug: string) => {
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(slug)) throw new HttpError(404, "Share not found.");
    const [s] = await deps.db.select().from(shares).where(eq(shares.slug, slug));
    if (!s) throw new HttpError(404, "Share not found.");
    if (s.expiresAt && s.expiresAt.getTime() < Date.now())
      throw new HttpError(410, "This share link has expired.");
    return s;
  };

  app.post(
    "/api/shares",
    { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const user = await requireUser(req);
      let meta: z.infer<typeof ShareMetaInput> | null = null;
      const files: { key: string; buf: Buffer }[] = [];
      for await (const part of req.parts()) {
        if (part.type === "field") {
          if (part.fieldname === "meta")
            meta = ShareMetaInput.parse(JSON.parse(String(part.value)));
          continue;
        }
        const spec = SHARE_FILES[part.fieldname];
        const buf = await part.toBuffer();
        if (!spec) throw new HttpError(400, `Unexpected file "${part.fieldname}".`);
        if (!hasMagic(buf, spec.magic))
          throw new HttpError(400, `File "${part.fieldname}" is not a valid ${spec.type}.`);
        files.push({ key: part.fieldname, buf });
      }
      if (!meta) throw new HttpError(400, "Missing share metadata.");
      if (!files.some((f) => f.key === "model.glb"))
        throw new HttpError(400, "A 3D model is required.");
      let projectId: string | null = null;
      if (meta.projectId) {
        const [p] = await deps.db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, meta.projectId), eq(projects.ownerId, user.id)));
        projectId = p?.id ?? null;
      }
      const slug = randomBytes(9).toString("base64url");
      const folder = `shares/${slug}/${randomBytes(12).toString("hex")}`;
      for (const f of files)
        await deps.storage.put(`${folder}/${f.key}`, f.buf, SHARE_FILES[f.key]!.type);
      const { password, expiresInDays, title, allowDownload, projectId: _p, ...rest } = meta;
      await deps.db.transaction(async (tx) => {
        await tx.insert(shares).values({
          slug,
          ownerId: user.id,
          projectId,
          title,
          meta: rest,
          allowDownload,
          passwordHash: password ? await hashPassword(password) : null,
          expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null,
        });
        await tx
          .insert(shareFiles)
          .values(
            files.map((f) => ({
              slug,
              key: f.key,
              storageKey: `${folder}/${f.key}`,
              contentType: SHARE_FILES[f.key]!.type,
              size: f.buf.length,
            })),
          );
      });
      reply.status(201);
      return { slug };
    },
  );

  app.get("/api/shares", async (req) => {
    const user = await requireUser(req);
    const rows = await deps.db
      .select()
      .from(shares)
      .where(eq(shares.ownerId, user.id))
      .orderBy(desc(shares.createdAt));
    return rows.map((s) => ({
      slug: s.slug,
      title: s.title,
      projectId: s.projectId,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt?.toISOString() ?? null,
      allowDownload: s.allowDownload,
      passwordProtected: !!s.passwordHash,
      views: s.views,
    }));
  });

  app.get<{ Params: { slug: string } }>("/api/shares/:slug", async (req, reply) => {
    const s = await loadShare(req.params.slug);
    if (s.passwordHash)
      return reply.status(401).send({ error: "Password required.", passwordRequired: true });
    await deps.db
      .update(shares)
      .set({ views: sql`${shares.views} + 1` })
      .where(eq(shares.slug, s.slug));
    return publicShare({ ...s, views: s.views + 1 });
  });

  app.post<{ Params: { slug: string } }>(
    "/api/shares/:slug/access",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req) => {
      const s = await loadShare(req.params.slug);
      const { password } = z.object({ password: z.string().max(200) }).parse(req.body);
      if (s.passwordHash && !(await verifyPassword(password, s.passwordHash)))
        throw new HttpError(403, "Wrong password.");
      await deps.db
        .update(shares)
        .set({ views: sql`${shares.views} + 1` })
        .where(eq(shares.slug, s.slug));
      return publicShare({ ...s, views: s.views + 1 });
    },
  );

  app.delete<{ Params: { slug: string } }>("/api/shares/:slug", async (req) => {
    const user = await requireUser(req);
    const [s] = await deps.db
      .select()
      .from(shares)
      .where(and(eq(shares.slug, req.params.slug), eq(shares.ownerId, user.id)));
    if (!s) throw new HttpError(404, "Share not found.");
    const filesRows = await deps.db.select().from(shareFiles).where(eq(shareFiles.slug, s.slug));
    await deps.db.delete(shares).where(eq(shares.slug, s.slug));
    await Promise.all(
      filesRows.map((f) => deps.storage.delete(f.storageKey).catch(() => undefined)),
    );
    return { ok: true };
  });

  // ---------- Files ----------
  app.get<{ Params: { "*": string } }>("/files/*", async (req, reply: FastifyReply) => {
    const key = req.params["*"];
    if (!key.startsWith("shares/")) throw new HttpError(404, "Not found.");
    const [row] = await deps.db.select().from(shareFiles).where(eq(shareFiles.storageKey, key));
    if (!row) throw new HttpError(404, "Not found.");
    const obj = await deps.storage.get(key);
    if (!obj) throw new HttpError(404, "Not found.");
    reply.header("Content-Type", row.contentType);
    reply.header("Cache-Control", "public, max-age=31536000, immutable");
    reply.header("Access-Control-Allow-Origin", "*");
    if (obj.size) reply.header("Content-Length", obj.size);
    return reply.send(obj.stream);
  });

  // ---------- Conversion (EPS → PDF via Ghostscript, sandboxed with -dSAFER) ----------
  app.post(
    "/api/convert",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req, reply) => {
      if (!eps)
        throw new HttpError(
          501,
          "EPS conversion is not available on this server (Ghostscript is not installed). Export a PDF instead.",
        );
      const file = await req.file();
      if (!file) throw new HttpError(400, "No file uploaded.");
      const buf = await file.toBuffer();
      const head = buf.subarray(0, 64).toString("latin1");
      if (!head.includes("%!PS") && !(buf[0] === 0xc5 && buf[1] === 0xd0))
        throw new HttpError(400, "Not an EPS/PostScript file.");
      const dir = await mkdtemp(join(tmpdir(), "op3d-"));
      try {
        const input = join(dir, "in.eps");
        const output = join(dir, "out.pdf");
        await writeFile(input, buf);
        await execFileP(
          "gs",
          [
            "-dSAFER",
            "-dBATCH",
            "-dNOPAUSE",
            "-dQUIET",
            "-sDEVICE=pdfwrite",
            "-dEPSCrop",
            `-sOutputFile=${output}`,
            input,
          ],
          { timeout: 60_000 },
        );
        reply.header("Content-Type", "application/pdf");
        return reply.send(await readFile(output));
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(422, "This EPS file could not be converted.");
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  // ---------- Web app (single-container deployments) ----------
  if (deps.webDist && existsSync(deps.webDist)) {
    await app.register(fastifyStatic, {
      root: deps.webDist,
      wildcard: false,
      index: false,
      maxAge: "1h",
    });
    const index = await readFile(join(deps.webDist, "index.html"), "utf8");
    app.setNotFoundHandler((req, reply) => {
      if (
        req.url.startsWith("/api/") ||
        req.url.startsWith("/files/") ||
        (req.method !== "GET" && req.method !== "HEAD")
      )
        return reply.status(404).send({ error: "Not found." });
      return reply.type("text/html").header("Cache-Control", "no-cache").send(index);
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: "Not found." }));
  }

  return app;
}
