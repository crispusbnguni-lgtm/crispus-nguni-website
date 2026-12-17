import {
  sanitizeDisplayStudioPreferences,
  type DisplayStudioPreferences,
} from "@/lib/display-studio-preferences";

export type GlobalDisplayStudioDefaults = {
  preferences: DisplayStudioPreferences;
  configured: boolean;
};

type ResponseLike = {
  ok: boolean;
  json(): Promise<unknown>;
};

type DefaultsFetcher = (
  input: string,
  init: RequestInit,
) => Promise<ResponseLike>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createDisplayStudioDefaultsLoader(
  fetcher: DefaultsFetcher,
  cacheDurationMs = 1_000,
  now: () => number = Date.now,
) {
  let cached: { value: GlobalDisplayStudioDefaults; expiresAt: number } | null = null;
  let inFlight: Promise<GlobalDisplayStudioDefaults> | null = null;
  let refreshInFlight: Promise<GlobalDisplayStudioDefaults> | null = null;
  let generation = 0;

  const request = async (requestGeneration: number) => {
    const response = await fetcher("/api/display-studio/defaults", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!response.ok) {
      throw new Error("Global appearance defaults are unavailable.");
    }

    const data = await response.json();
    if (!isRecord(data) || !isRecord(data.preferences)) {
      throw new Error("Global appearance defaults were not returned.");
    }

    const value = {
      preferences: sanitizeDisplayStudioPreferences(data.preferences),
      configured: data.configured === true,
    };
    if (generation === requestGeneration) {
      cached = { value, expiresAt: now() + Math.max(0, cacheDurationMs) };
    }
    return value;
  };

  const startRequest = (isRefresh: boolean) => {
    const requestGeneration = generation;
    const pending = request(requestGeneration);
    inFlight = pending;
    if (isRefresh) refreshInFlight = pending;
    void pending.finally(() => {
      if (inFlight === pending) inFlight = null;
      if (refreshInFlight === pending) refreshInFlight = null;
    }).catch(() => undefined);
    return pending;
  };

  return {
    load(): Promise<GlobalDisplayStudioDefaults> {
      if (cached && cached.expiresAt > now()) {
        return Promise.resolve(cached.value);
      }
      if (inFlight) return inFlight;
      return startRequest(false);
    },

    refresh(): Promise<GlobalDisplayStudioDefaults> {
      if (refreshInFlight) return refreshInFlight;
      generation += 1;
      cached = null;
      inFlight = null;
      return startRequest(true);
    },

    invalidate() {
      generation += 1;
      cached = null;
      inFlight = null;
      refreshInFlight = null;
    },
  };
}

const displayStudioDefaultsLoader = createDisplayStudioDefaultsLoader(
  (input, init) => fetch(input, init),
);

export const loadGlobalDisplayStudioDefaults = () =>
  displayStudioDefaultsLoader.load();

export const refreshGlobalDisplayStudioDefaults = () =>
  displayStudioDefaultsLoader.refresh();

export const invalidateGlobalDisplayStudioDefaults = () =>
  displayStudioDefaultsLoader.invalidate();
