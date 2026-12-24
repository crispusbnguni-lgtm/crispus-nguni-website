import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

const dataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

globalThis.__portfolioApi = {
  user: { id: "owner-id", role: "USER" },
  updateCalls: [],
  lookupCalls: [],
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@prisma/client") {
      return { url: dataModule("export const Prisma = { DbNull: null };"), shortCircuit: true };
    }
    if (specifier === "@/lib/portfolio-profile-draft") {
      return { url: new URL("../src/lib/portfolio-profile-draft.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "next/server") {
      return {
        url: dataModule(`export const NextResponse = { json(body, init = {}) { return { body, status: init.status ?? 200, headers: new Headers(init.headers) }; } };`),
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/auth") {
      return { url: dataModule("export async function getCurrentUser() { return globalThis.__portfolioApi.user; }"), shortCircuit: true };
    }
    if (specifier === "@/lib/authorization") {
      return {
        url: dataModule(`export function requireSameOriginApiRequest(request) {
          const origin = request.headers.get("origin");
          if (origin && origin === new URL(request.url).origin) return null;
          return Response.json({ success: false }, { status: 403 });
        }`),
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/prisma") {
      return {
        url: dataModule(`export const prisma = {
          portfolioSite: {
            async findUnique(args) {
              globalThis.__portfolioApi.lookupCalls.push(args);
              return { id: "portfolio-id", userId: args.where.userId, slug: "owner-profile", published: false, visibility: "PUBLIC", profileDraft: null, profileDraftRevision: 0, timezoneReviewRequired: false, ...globalThis.__portfolioApi.current };
            }
          },
          async $transaction(fn) {
            return fn({ async $queryRaw() { return [{ saved: true }]; }, portfolioSite: {
              async updateMany(args) {
                globalThis.__portfolioApi.updateCalls.push(args);
                return { count: 1 };
              },
              async findUnique(args) {
                const last = globalThis.__portfolioApi.updateCalls.at(-1);
                return { id: "portfolio-id", slug: "owner-profile", published: false, visibility: "PUBLIC", profileDraft: null, profileDraftRevision: 1, ...last.data };
              }
            } });
          }
        };`),
        shortCircuit: true,
      };
    }
    if (specifier === "@/lib/bounded-request-body") {
      return { url: new URL("../src/lib/bounded-request-body.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "@/lib/portfolio-public") {
      return { url: new URL("../src/lib/portfolio-public.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "@/lib/consultations/availability") {
      return { url: new URL("../src/lib/consultations/availability.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "@/lib/product/portfolio-templates") {
      return { url: new URL("../src/lib/product/portfolio-templates.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "@/lib/product/social-profiles") {
      return { url: new URL("../src/lib/product/social-profiles.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "./timezone-core") {
      return { url: new URL("../src/lib/consultations/timezone-core.ts", import.meta.url).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { GET, PUT } = await import("../src/app/api/portfolio/route.ts");

function request(method, body, options = {}) {
  const hasBody = body !== undefined;
  return new Request("https://crispus.example/api/portfolio", {
    method,
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(options.origin !== undefined ? { Origin: options.origin } : {}),
    },
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
  });
}

test("portfolio GET uses server identity and denies ordinary users selecting another account", async () => {
  globalThis.__portfolioApi = { user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [] };
  const own = await GET(request("GET", undefined));
  assert.equal(own.status, 200);
  assert.deepEqual(globalThis.__portfolioApi.lookupCalls[0].where, { userId: "owner-id" });

  globalThis.__portfolioApi.lookupCalls = [];
  const forged = await GET(new Request("https://crispus.example/api/portfolio?adminUserId=victim-id"));
  assert.equal(forged.status, 403);
  assert.equal(globalThis.__portfolioApi.lookupCalls.length, 0);
});

test("portfolio mutations reject cross-origin requests before mutation", async () => {
  globalThis.__portfolioApi = { user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [] };
  const response = await PUT(request("PUT", { name: "Owner", title: "Designer" }, { origin: "https://attacker.example" }));
  assert.equal(response.status, 403);
  assert.equal(globalThis.__portfolioApi.updateCalls.length, 0);
});

test("unsafe links, background values and malformed bodies are rejected", async () => {
  globalThis.__portfolioApi = { user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [] };
  const origin = "https://crispus.example";
  const base = { name: "Owner", title: "Designer" };

  for (const body of [
    null,
    { ...base, website: "javascript:alert(1)" },
    { ...base, instagram: "https://example.invalid/profile" },
    { ...base, youtube: "http://youtube.com/@sample" },
    { ...base, profileImage: "data:image/svg+xml,<svg/>" },
    { ...base, websiteBackground: "url(javascript:alert(1))" },
  ]) {
    const response = await PUT(request("PUT", body, { origin }));
    assert.equal(response.status, 400);
  }

  assert.equal(globalThis.__portfolioApi.updateCalls.length, 0);
});

test("valid owner update saves public state without trusting forged identity or role fields", async () => {
  globalThis.__portfolioApi = { user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [] };
  const response = await PUT(request("PUT", {
    name: "Owner",
    title: "Designer",
    visibility: "UNLISTED",
    published: true,
    website: "https://owner.example",
    websiteBackground: "#112233",
    userId: "victim-id",
    role: "SUPER_ADMIN",
  }, { origin: "https://crispus.example" }));

  assert.equal(response.status, 200);
  assert.deepEqual(globalThis.__portfolioApi.updateCalls[0].where, { userId: "owner-id", profileDraftRevision: 0 });
  assert.equal(globalThis.__portfolioApi.updateCalls[0].data.visibility, "UNLISTED");
  assert.equal("userId" in globalThis.__portfolioApi.updateCalls[0].data, false);
  assert.equal("role" in globalThis.__portfolioApi.updateCalls[0].data, false);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("only the fourteen registered template IDs can be saved", async () => {
  const { PORTFOLIO_TEMPLATES } = await import("../src/lib/product/portfolio-templates.ts");
  const origin = "https://crispus.example";
  for (const { id } of PORTFOLIO_TEMPLATES) {
    globalThis.__portfolioApi = { user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [] };
    const response = await PUT(request("PUT", { name: "Owner", title: "Designer", template: id }, { origin }));
    assert.equal(response.status, 200, id);
    assert.equal(globalThis.__portfolioApi.updateCalls[0].data.template, id);
  }
  globalThis.__portfolioApi = { user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [] };
  const invalid = await PUT(request("PUT", { name: "Owner", title: "Designer", template: "unregistered-layout" }, { origin }));
  assert.equal(invalid.status, 400);
  assert.equal(globalThis.__portfolioApi.updateCalls.length, 0);
});

test("saving a published profile writes only a draft and rejects stale revisions", async () => {
  globalThis.__portfolioApi = {
    user: { id: "owner-id", role: "USER" }, updateCalls: [], lookupCalls: [],
    current: { published: true, profileDraftRevision: 4 },
  };
  const origin = "https://crispus.example";
  const stale = await PUT(request("PUT", { name: "Owner", title: "Designer", profileDraftRevision: 3 }, { origin }));
  assert.equal(stale.status, 409);
  assert.equal(globalThis.__portfolioApi.updateCalls.length, 0);
  const saved = await PUT(request("PUT", { name: "Owner", title: "Draft title", profileDraftRevision: 4, showEducation: false }, { origin }));
  assert.equal(saved.status, 200);
  const update = globalThis.__portfolioApi.updateCalls[0];
  assert.deepEqual(update.where, { userId: "owner-id", profileDraftRevision: 4 });
  assert.equal(update.data.profileDraft.title, "Draft title");
  assert.equal(update.data.profileDraft.showEducation, false);
  assert.equal("title" in update.data, false);
  assert.equal("published" in update.data, false);
});
