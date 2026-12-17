export type PersistenceEnvironment = Readonly<Record<string, string | undefined>>;

export type IsolatedTargetCheck =
  | { ok: true; host: "127.0.0.1" | "localhost" | "::1"; port: 55432; databaseName: string }
  | { ok: false; code: "MODE_DISABLED" | "PRODUCTION_DISABLED" | "MARKER_MISSING" | "URL_MISSING" | "URL_INVALID" | "NON_LOOPBACK_HOST" | "PORT_INVALID" | "DATABASE_NAME_INVALID" | "APPLICATION_NAME_INVALID" | "PRODUCTION_URL_REUSE" };

/** Fail-closed target check. It never returns or logs the URL or credentials. */
export function checkIsolatedPersistenceTarget(env: PersistenceEnvironment): IsolatedTargetCheck {
  if (env.CRISPUS_PERSISTENCE_MODE !== "isolated") return { ok: false, code: "MODE_DISABLED" };
  if (env.NODE_ENV === "production") return { ok: false, code: "PRODUCTION_DISABLED" };
  if (env.CRISPUS_ISOLATED_TARGET_MARKER !== "CRISPUS_R07A_DISPOSABLE_ONLY") return { ok: false, code: "MARKER_MISSING" };
  const raw = env.CRISPUS_ISOLATED_DATABASE_URL;
  if (!raw) return { ok: false, code: "URL_MISSING" };
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, code: "URL_INVALID" }; }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") return { ok: false, code: "URL_INVALID" };
  const host = url.hostname.toLowerCase();
  if (!(["127.0.0.1", "localhost", "::1"] as const).includes(host as "127.0.0.1" | "localhost" | "::1")) return { ok: false, code: "NON_LOOPBACK_HOST" };
  if (url.port !== "55432") return { ok: false, code: "PORT_INVALID" };
  let databaseName: string;
  try { databaseName = decodeURIComponent(url.pathname.replace(/^\//, "")); }
  catch { return { ok: false, code: "DATABASE_NAME_INVALID" }; }
  if (!/^crispus_r07a_[a-z0-9_]{1,40}$/i.test(databaseName)) return { ok: false, code: "DATABASE_NAME_INVALID" };
  if (url.searchParams.get("application_name") !== "crispus-r07a-isolated") return { ok: false, code: "APPLICATION_NAME_INVALID" };
  if (raw === env.DATABASE_URL || raw === env.DIRECT_URL) return { ok: false, code: "PRODUCTION_URL_REUSE" };
  return { ok: true, host: host as "127.0.0.1" | "localhost" | "::1", port: 55432, databaseName };
}
