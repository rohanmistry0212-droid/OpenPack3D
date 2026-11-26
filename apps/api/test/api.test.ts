import { createDocument } from "@openpack3d/document";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { createAuth } from "../src/auth";
import { openDatabase, type Database } from "../src/db";
import { localStorage } from "../src/storage";

const ORIGIN = "http://localhost:5173";
let database: Database;
let app: Awaited<ReturnType<typeof buildApp>>;

const cookieJar = new Map<string, string>();
const remember = (res: { headers: Record<string, unknown> }, who: string) => {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const cookies = list.map((c) => String(c).split(";")[0]).join("; ");
  if (cookies) cookieJar.set(who, cookies);
};
const as = (who: string) => ({ cookie: cookieJar.get(who) ?? "", origin: ORIGIN });

async function signUp(who: string) {
  const res = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    payload: { email: `${who}@example.test`, password: "correct-horse-battery", name: who },
  });
  expect(res.statusCode, res.body).toBe(200);
  remember(res, who);
}

beforeAll(async () => {
  database = await openDatabase({ pgliteDir: "memory://" });
  const auth = createAuth({
    db: database.db,
    secret: "test-secret-test-secret-test-secret-1234",
    baseURL: ORIGIN,
    trustedOrigins: [],
    signupEnabled: true,
    oauth: { github: null, google: null },
  });
  app = await buildApp({
    db: database.db,
    auth,
    storage: localStorage(mkdtempSync(join(tmpdir(), "op3d-test-"))),
    publicUrl: ORIGIN,
    trustedOrigins: [],
    signupEnabled: true,
    oauthProviders: [],
    maxUploadMb: 20,
    maxProjectsPerUser: 5,
    webDist: null,
  });
  await signUp("alice");
  await signUp("bob");
}, 60_000);

afterAll(async () => {
  await app?.close();
  await database?.close();
});

describe("api", () => {
  it("reports health and info", async () => {
    expect((await app.inject("/api/health")).json()).toEqual({ ok: true });
    expect((await app.inject("/api/info")).json()).toMatchObject({
      name: "OpenPack3D",
      signupEnabled: true,
    });
  });

  it("requires a session for projects", async () => {
    const res = await app.inject({ method: "GET", url: "/api/projects" });
    expect(res.statusCode).toBe(401);
  });

  it("creates, updates with versioning, isolates owners and deletes projects", async () => {
    const doc = createDocument("reverse-tuck-end", "Lamp box");
    const created = await app.inject({
      method: "POST",
      url: "/api/projects",
      headers: as("alice"),
      payload: { document: doc, thumbnail: null },
    });
    expect(created.statusCode, created.body).toBe(201);
    const { id, version } = created.json();
    expect(version).toBe(1);

    const updated = await app.inject({
      method: "PUT",
      url: `/api/projects/${id}`,
      headers: as("alice"),
      payload: { document: { ...doc, name: "Lamp box v2" }, baseVersion: 1 },
    });
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json()).toMatchObject({ name: "Lamp box v2", version: 2 });

    const conflict = await app.inject({
      method: "PUT",
      url: `/api/projects/${id}`,
      headers: as("alice"),
      payload: { document: doc, baseVersion: 1 },
    });
    expect(conflict.statusCode).toBe(409);

    const versions = await app.inject({
      method: "GET",
      url: `/api/projects/${id}/versions`,
      headers: as("alice"),
    });
    expect(versions.json()).toHaveLength(1);
    const v1 = await app.inject({
      method: "GET",
      url: `/api/projects/${id}/versions/1`,
      headers: as("alice"),
    });
    expect(v1.json().document.name).toBe("Lamp box");

    expect(
      (await app.inject({ method: "GET", url: `/api/projects/${id}`, headers: as("bob") }))
        .statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "DELETE", url: `/api/projects/${id}`, headers: as("bob") }))
        .statusCode,
    ).toBe(404);

    const list = await app.inject({ method: "GET", url: "/api/projects", headers: as("alice") });
    expect(list.json().map((p: { id: string }) => p.id)).toContain(id);

    expect(
      (await app.inject({ method: "DELETE", url: `/api/projects/${id}`, headers: as("alice") }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: `/api/projects/${id}`, headers: as("alice") }))
        .statusCode,
    ).toBe(404);
  });

  it("rejects invalid documents", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/projects",
      headers: as("alice"),
      payload: { document: { hello: "world" } },
    });
    expect(res.statusCode).toBe(400);
  });

  it("publishes password-protected shares and serves their files", async () => {
    const doc = createDocument("can");
    const boundary = "----op3dtest";
    const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(16)]);
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(16),
    ]);
    const meta = {
      title: "Can",
      password: "s3cret",
      allowDownload: false,
      structure: doc.structure,
      material: doc.material,
      scene: doc.scene,
      units: "mm",
    };
    const part = (name: string, body: Buffer | string, filename?: string) =>
      Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${filename ? `; filename="${filename}"` : ""}\r\n${filename ? "Content-Type: application/octet-stream\r\n" : ""}\r\n`,
        ),
        Buffer.isBuffer(body) ? body : Buffer.from(body),
        Buffer.from("\r\n"),
      ]);
    const payload = Buffer.concat([
      part("meta", JSON.stringify(meta)),
      part("outside.color", png, "c.png"),
      part("model.glb", glb, "m.glb"),
      Buffer.from(`--${boundary}--\r\n`),
    ]);
    const res = await app.inject({
      method: "POST",
      url: "/api/shares",
      headers: { ...as("alice"), "content-type": `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(res.statusCode, res.body).toBe(201);
    const { slug } = res.json();

    expect((await app.inject(`/api/shares/${slug}`)).statusCode).toBe(401);
    const wrong = await app.inject({
      method: "POST",
      url: `/api/shares/${slug}/access`,
      headers: { "content-type": "application/json" },
      payload: { password: "nope" },
    });
    expect(wrong.statusCode).toBe(403);
    const ok = await app.inject({
      method: "POST",
      url: `/api/shares/${slug}/access`,
      headers: { "content-type": "application/json" },
      payload: { password: "s3cret" },
    });
    expect(ok.statusCode).toBe(200);
    const share = ok.json();
    expect(share.structure.id).toBe("can");
    expect(share.passwordProtected).toBe(true);
    const file = await app.inject(share.files["model.glb"]);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("model/gltf-binary");
    expect(file.rawPayload.subarray(0, 4).toString()).toBe("glTF");

    expect(
      (await app.inject({ method: "DELETE", url: `/api/shares/${slug}`, headers: as("bob") }))
        .statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "DELETE", url: `/api/shares/${slug}`, headers: as("alice") }))
        .statusCode,
    ).toBe(200);
    expect((await app.inject(share.files["model.glb"])).statusCode).toBe(404);
  });

  it("rejects share files with the wrong content", async () => {
    const doc = createDocument("can");
    const boundary = "----op3dtest2";
    const meta = {
      title: "Bad",
      allowDownload: true,
      structure: doc.structure,
      material: doc.material,
      scene: doc.scene,
      units: "mm",
    };
    const payload = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Disposition: form-data; name="model.glb"; filename="m.glb"\r\nContent-Type: application/octet-stream\r\n\r\n<script>alert(1)</script>\r\n--${boundary}--\r\n`,
    );
    const res = await app.inject({
      method: "POST",
      url: "/api/shares",
      headers: { ...as("alice"), "content-type": `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(res.statusCode).toBe(400);
  });

  it("blocks path traversal in file URLs", async () => {
    expect((await app.inject("/files/../../etc/passwd")).statusCode).toBe(404);
    expect((await app.inject("/files/shares/..%2F..%2Fsecret")).statusCode).toBe(404);
  });
});
