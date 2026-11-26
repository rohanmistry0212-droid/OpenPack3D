import type { ProjectDocument } from "@openpack3d/document";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...(isForm || !init.body ? {} : { "content-type": "application/json" }),
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  const body = text
    ? (() => {
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      })()
    : null;
  if (!res.ok) {
    const msg =
      (body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : null) ?? res.statusText;
    throw new ApiError(msg || `Request failed (${res.status})`, res.status, body);
  }
  return body as T;
}

export interface CloudProjectSummary {
  id: string;
  name: string;
  structureId: string;
  thumbnail: string | null;
  updatedAt: string;
  version: number;
}

export interface CloudProject extends CloudProjectSummary {
  document: ProjectDocument;
}

export interface ProjectVersion {
  version: number;
  createdAt: string;
  name: string;
}

export interface ShareMeta {
  slug: string;
  title: string;
  createdAt: string;
  expiresAt: string | null;
  allowDownload: boolean;
  passwordProtected: boolean;
  views: number;
  structure: { id: string; params: Record<string, number> };
  material: ProjectDocument["material"];
  scene: ProjectDocument["scene"];
  units: ProjectDocument["units"];
  files: Record<string, string>;
}

export interface ServerInfo {
  name: string;
  version: string;
  signupEnabled: boolean;
  oauth: string[];
  eps: boolean;
}

export const api = {
  info: () => request<ServerInfo>("/info"),
  listProjects: () => request<CloudProjectSummary[]>("/projects"),
  getProject: (id: string) => request<CloudProject>(`/projects/${encodeURIComponent(id)}`),
  createProject: (document: ProjectDocument, thumbnail: string | null) =>
    request<CloudProjectSummary>("/projects", {
      method: "POST",
      body: JSON.stringify({ document, thumbnail }),
    }),
  updateProject: (
    id: string,
    document: ProjectDocument,
    thumbnail: string | null,
    baseVersion?: number,
  ) =>
    request<CloudProjectSummary>(`/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ document, thumbnail, baseVersion }),
    }),
  deleteProject: (id: string) =>
    request<{ ok: true }>(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listVersions: (id: string) =>
    request<ProjectVersion[]>(`/projects/${encodeURIComponent(id)}/versions`),
  getVersion: (id: string, v: number) =>
    request<{ document: ProjectDocument }>(`/projects/${encodeURIComponent(id)}/versions/${v}`),
  createShare: (form: FormData) =>
    request<{ slug: string }>("/shares", { method: "POST", body: form }),
  getShare: (slug: string) => request<ShareMeta>(`/shares/${encodeURIComponent(slug)}`),
  unlockShare: (slug: string, password: string) =>
    request<ShareMeta>(`/shares/${encodeURIComponent(slug)}/access`, {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  listShares: () =>
    request<
      (Omit<ShareMeta, "files" | "structure" | "material" | "scene" | "units"> & {
        projectId: string | null;
      })[]
    >("/shares"),
  deleteShare: (slug: string) =>
    request<{ ok: true }>(`/shares/${encodeURIComponent(slug)}`, { method: "DELETE" }),
};
