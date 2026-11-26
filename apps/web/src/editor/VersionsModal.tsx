import { History } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Empty, Modal } from "../components/ui";
import { api, type ProjectVersion } from "../lib/api";
import { useEditor } from "../lib/store";

/** Lists server-side snapshots of a cloud project and restores one into the editor. */
export function VersionsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useEditor((s) => s.project);
  const commit = useEditor((s) => s.commit);
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null);
  useEffect(() => {
    if (!open || project?.source !== "cloud") return;
    setVersions(null);
    api
      .listVersions(project.id)
      .then(setVersions)
      .catch((err) => {
        toast.error((err as Error).message);
        setVersions([]);
      });
  }, [open, project]);

  const restore = async (v: number) => {
    if (!project) return;
    try {
      const { document } = await api.getVersion(project.id, v);
      commit(document);
      toast.success(`Restored version ${v}. Save to keep it.`);
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Version history">
      {project?.source !== "cloud" ? (
        <p className="text-sm text-slate-600">
          Version history is kept for projects saved to your account.
        </p>
      ) : versions === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : versions.length === 0 ? (
        <Empty icon={<History className="text-slate-300" />} title="No earlier versions yet">
          A version is kept every time you save (the last 30).
        </Empty>
      ) : (
        <ul className="divide-y divide-slate-100">
          {versions.map((v) => (
            <li key={v.version} className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">
                  Version {v.version} · {v.name}
                </div>
                <div className="text-xs text-slate-500">
                  {new Date(v.createdAt).toLocaleString()}
                </div>
              </div>
              <Button size="sm" onClick={() => restore(v.version)}>
                Restore
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
