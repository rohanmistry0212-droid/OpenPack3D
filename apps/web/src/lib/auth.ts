import { createAuthClient } from "better-auth/react";

/** Self-hosted auth (Better Auth) served by the OpenPack3D API under /api/auth. */
export const authClient = createAuthClient({
  baseURL: typeof window === "undefined" ? "http://localhost:5173" : window.location.origin,
});

export const useSession = authClient.useSession;
