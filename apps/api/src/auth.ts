import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { Db } from "./db";
import * as schema from "./db/schema";

export interface AuthOptions {
  db: Db;
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  signupEnabled: boolean;
  oauth: {
    github: { clientId: string; clientSecret: string } | null;
    google: { clientId: string; clientSecret: string } | null;
  };
}

/** Self-hosted authentication: email + password and optional OAuth, sessions in our database. */
export function createAuth(o: AuthOptions) {
  return betterAuth({
    secret: o.secret,
    baseURL: o.baseURL,
    basePath: "/api/auth",
    trustedOrigins: [o.baseURL, ...o.trustedOrigins],
    database: drizzleAdapter(o.db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !o.signupEnabled,
      minPasswordLength: 8,
      maxPasswordLength: 256,
      autoSignIn: true,
    },
    socialProviders: {
      ...(o.oauth.github ? { github: o.oauth.github } : {}),
      ...(o.oauth.google ? { google: o.oauth.google } : {}),
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, window: 60, max: 30 },
    advanced: { useSecureCookies: o.baseURL.startsWith("https://") },
  });
}

export type Auth = ReturnType<typeof createAuth>;
