import { parseDocument, type ProjectDocument } from "@openpack3d/document";
import { createStore, del, get, set, values } from "idb-keyval";

/** Projects kept in this browser (guest mode / offline). Nothing leaves the device. */
const store = createStore("openpack3d", "projects");

export interface LocalProjectRecord {
  id: string;
  name: string;
  structureId: string;
  thumbnail: string | null;
  updatedAt: number;
  doc: ProjectDocument;
}

export type ProjectSummary = Omit<LocalProjectRecord, "doc"> & { source: "local" | "cloud" };

export const newLocalId = () =>
  `local_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export async function saveLocal(
  id: string,
  doc: ProjectDocument,
  thumbnail: string | null,
): Promise<void> {
  await set(
    id,
    {
      id,
      name: doc.name,
      structureId: doc.structure.id,
      thumbnail,
      updatedAt: Date.now(),
      doc,
    } satisfies LocalProjectRecord,
    store,
  );
}

export async function loadLocal(id: string): Promise<ProjectDocument | null> {
  const rec = await get<LocalProjectRecord>(id, store);
  return rec ? parseDocument(rec.doc) : null;
}

export async function listLocal(): Promise<ProjectSummary[]> {
  const all = await values<LocalProjectRecord>(store);
  return all
    .map(({ doc: _doc, ...rest }) => ({ ...rest, source: "local" as const }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteLocal(id: string) {
  await del(id, store);
}
