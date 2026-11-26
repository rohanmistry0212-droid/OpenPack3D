import { structures } from "@openpack3d/geometry";
import { Cloud, FolderOpen, HardDrive, LogIn, LogOut, Plus, Trash2, Wand2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { StructurePreview } from "../catalog/StructurePreview";
import { setPendingArtwork } from "../detect/flow";
import { ACCEPT_ATTR } from "../import/importFile";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button, Empty } from "../components/ui";
import { Logo } from "../editor/EditorPage";
import { StructureThumb } from "../editor/panels/ModelsPanel";
import { api } from "../lib/api";
import { authClient, useSession } from "../lib/auth";
import { deleteLocal, listLocal, type ProjectSummary } from "../lib/localProjects";

export function HomePage() {
  const navigate = useNavigate();
  const session = useSession();
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const artworkRef = useRef<HTMLInputElement>(null);
  const [shareList, setShareList] = useState<Awaited<ReturnType<typeof api.listShares>>>([]);

  const refresh = async () => {
    const local = await listLocal().catch(() => []);
    let cloud: ProjectSummary[] = [];
    if (session.data) {
      cloud = (await api.listProjects().catch(() => [])).map((p) => ({
        id: p.id,
        name: p.name,
        structureId: p.structureId,
        thumbnail: p.thumbnail,
        updatedAt: Date.parse(p.updatedAt),
        source: "cloud" as const,
      }));
    }
    setProjects([...cloud, ...local].sort((a, b) => b.updatedAt - a.updatedAt));
    setShareList(session.data ? await api.listShares().catch(() => []) : []);
  };
  useEffect(() => {
    void refresh();
  }, [session.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async (p: ProjectSummary) => {
    if (!confirm(`Delete “${p.name}”? This cannot be undone.`)) return;
    try {
      if (p.source === "cloud") await api.deleteProject(p.id);
      else await deleteLocal(p.id);
      toast.success("Project deleted");
      void refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="min-h-full">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-3">
          <span className="shrink-0">
            <Logo />
          </span>
          <span className="text-lg font-semibold">OpenPack3D</span>
          <div className="flex-1" />
          <Link to="/about" className="shrink-0 text-sm text-slate-600 hover:text-slate-900">
            About
          </Link>
          {session.data ? (
            <>
              <span className="hidden max-w-48 truncate text-sm text-slate-600 md:inline">
                {session.data.user.name || session.data.user.email}
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="shrink-0 whitespace-nowrap"
                icon={<LogOut size={14} />}
                onClick={() => authClient.signOut().then(() => toast.success("Signed out"))}
              >
                Sign out
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              className="shrink-0 whitespace-nowrap"
              icon={<LogIn size={14} />}
              onClick={() => navigate("/login")}
            >
              Sign in
            </Button>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:py-8">
        <section className="mb-10 rounded-3xl bg-gradient-to-br from-brand-700 to-brand-500 px-5 py-8 text-white sm:px-8 sm:py-10">
          <h1 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
            Design packaging in 3D – accurate to the millimetre.
          </h1>
          <p className="mt-3 max-w-2xl text-brand-100">
            Pick a structure, type your dimensions, drop in your artwork (PDF, AI, PSD, SVG or
            images) and see it folded in 3D. Export 8K images, videos, AR models and print-ready
            dielines. No watermarks, no accounts required.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              variant="secondary"
              className="border-0"
              icon={<Plus size={16} />}
              onClick={() => navigate("/editor/new/reverse-tuck-end")}
            >
              New tuck end box
            </Button>
            <Button
              variant="secondary"
              className="border-0"
              icon={<Wand2 size={16} />}
              onClick={() => artworkRef.current?.click()}
            >
              Start from my dieline artwork
            </Button>
            <input
              ref={artworkRef}
              type="file"
              hidden
              accept={ACCEPT_ATTR}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setPendingArtwork(f);
                navigate("/editor/new/auto");
              }}
            />
            <Button
              variant="ghost"
              className="text-white hover:bg-white/10"
              onClick={() =>
                document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" })
              }
            >
              Browse all models
            </Button>
          </div>
        </section>

        <section className="mb-12">
          <h2 className="mb-4 text-lg font-semibold">Your projects</h2>
          {projects === null ? (
            <p className="text-sm text-slate-500">Loading…</p>
          ) : projects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white">
              <Empty
                icon={<FolderOpen className="text-slate-300" size={28} />}
                title="No projects yet"
              >
                Start from a model below. Projects are saved in this browser, or in your account
                when signed in.
              </Empty>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {projects.map((p) => (
                <div
                  key={`${p.source}:${p.id}`}
                  className="group relative animate-rise-in overflow-hidden rounded-2xl border border-slate-200 bg-white transition-[box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <Link to={`/editor/${p.source}/${p.id}`} className="block">
                    <div className="aspect-square bg-slate-100">
                      {p.thumbnail ? (
                        <img src={p.thumbnail} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <div className="h-full p-6">
                          <StructureThumb id={p.structureId} />
                        </div>
                      )}
                    </div>
                    <div className="px-3 py-2">
                      <div className="truncate text-sm font-medium">{p.name}</div>
                      <div className="flex items-center gap-1 text-[11px] text-slate-400">
                        {p.source === "cloud" ? <Cloud size={11} /> : <HardDrive size={11} />}
                        {new Date(p.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  </Link>
                  <button
                    type="button"
                    aria-label={`Delete ${p.name}`}
                    onClick={() => remove(p)}
                    className="absolute top-2 right-2 rounded-lg bg-white/90 p-1.5 text-slate-500 shadow transition-opacity group-hover:opacity-100 hover:text-red-600 focus-visible:opacity-100 pointer-fine:opacity-0"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {shareList.length > 0 && (
          <section className="mb-12">
            <h2 className="mb-4 text-lg font-semibold">Shared links</h2>
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
              {shareList.map((s) => (
                <li
                  key={s.slug}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-sm"
                >
                  <a
                    href={`/s/${s.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="min-w-0 flex-1 basis-40 truncate font-medium text-brand-700"
                  >
                    {s.title}
                  </a>
                  <span className="text-xs text-slate-500">
                    {s.views} view{s.views === 1 ? "" : "s"}
                  </span>
                  {s.passwordProtected && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">password</span>
                  )}
                  {s.expiresAt && (
                    <span className="text-xs text-slate-400">
                      expires {new Date(s.expiresAt).toLocaleDateString()}
                    </span>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(`${window.location.origin}/s/${s.slug}`)
                        .then(() => toast.success("Link copied"))
                    }
                  >
                    Copy
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600"
                    onClick={async () => {
                      if (
                        !confirm(
                          `Delete the share link “${s.title}”? People with the link will no longer be able to open it.`,
                        )
                      )
                        return;
                      await api
                        .deleteShare(s.slug)
                        .then(() => toast.success("Share link deleted"))
                        .catch((e) => toast.error((e as Error).message));
                      void refresh();
                    }}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="catalog">
          <h2 className="mb-4 text-lg font-semibold">Start from a model</h2>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {structures.map((s, i) => (
              <Link
                key={s.id}
                to={`/editor/new/${s.id}`}
                style={{ animationDelay: `${Math.min(i, 10) * 45}ms` }}
                className="flex animate-rise-in flex-col rounded-3xl border border-slate-200 bg-[#f2f2f2] p-4 transition-[border-color,box-shadow,transform] duration-300 hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lg active:translate-y-0"
              >
                <div className="flex justify-end gap-2" aria-hidden="true">
                  {["Printable", "Downloadable"].map((label) => (
                    <span
                      key={label}
                      className="rounded-lg bg-white px-2.5 py-1 text-xs text-slate-500"
                    >
                      {label}
                    </span>
                  ))}
                </div>
                <StructurePreview id={s.id} className="my-3" />
                <div className="mt-auto px-1">
                  <div className="text-sm font-medium">{s.name}</div>
                  <div className="line-clamp-2 text-xs text-slate-500">{s.description}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <footer className="mx-auto max-w-6xl px-4 py-8 text-xs text-slate-400">
        OpenPack3D is free software under the GNU AGPL-3.0. Your designs stay yours.
      </footer>
    </div>
  );
}
