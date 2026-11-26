import { parseDocument, SCHEMA_VERSION, type ProjectDocument } from "@openpack3d/document";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

/** `.op3d` = zip { manifest.json, project.json }. Self-contained and human-inspectable. */
export function exportProjectFile(doc: ProjectDocument): Blob {
  const manifest = {
    app: "OpenPack3D",
    format: "op3d",
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
  };
  const zip = zipSync(
    {
      "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
      "project.json": strToU8(JSON.stringify(doc)),
    },
    { level: 6 },
  );
  return new Blob([zip as unknown as BlobPart], { type: "application/zip" });
}

export async function importProjectFile(file: File): Promise<ProjectDocument> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let json: string;
  try {
    const files = unzipSync(bytes);
    const entry = files["project.json"];
    if (!entry) throw new Error("missing project.json");
    json = strFromU8(entry);
  } catch {
    // Also accept a bare JSON document.
    json = strFromU8(bytes);
  }
  return parseDocument(JSON.parse(json));
}
