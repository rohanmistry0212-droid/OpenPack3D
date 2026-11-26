import { captureThumbnail } from "../export/image";
import { api, ApiError } from "./api";
import { newLocalId, saveLocal } from "./localProjects";
import { useEditor, type ProjectRef } from "./store";

/**
 * Saves the open project. Cloud projects go to the server (with optimistic concurrency);
 * everything else is kept in this browser. Pass `target: "cloud"` to move a local project
 * to the user's account.
 */
export async function saveProject(target?: "local" | "cloud"): Promise<ProjectRef> {
  const { doc, project, markSaved } = useEditor.getState();
  const thumbnail = await captureThumbnail().catch(() => null);
  const dest = target ?? project?.source ?? "local";
  if (dest === "cloud") {
    let saved;
    if (project?.source === "cloud") {
      try {
        saved = await api.updateProject(project.id, doc, thumbnail, project.version);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          throw new Error(
            "This project was changed somewhere else since you opened it. Reload it, or use “Save a copy”.",
            { cause: err },
          );
        }
        throw err;
      }
    } else {
      saved = await api.createProject(doc, thumbnail);
    }
    const ref: ProjectRef = { id: saved.id, source: "cloud", version: saved.version };
    markSaved(ref);
    return ref;
  }
  const id = project?.source === "local" ? project.id : newLocalId();
  await saveLocal(id, doc, thumbnail);
  const ref: ProjectRef = { id, source: "local" };
  markSaved(ref);
  return ref;
}

export async function saveCopy(target: "local" | "cloud"): Promise<ProjectRef> {
  const s = useEditor.getState();
  useEditor.setState({ project: null, doc: { ...s.doc, name: `${s.doc.name} (copy)` } });
  return saveProject(target);
}
