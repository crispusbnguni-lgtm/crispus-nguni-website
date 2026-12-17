import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

const dataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const makeState = () => ({
  user: { id: "admin-1", role: "SUPER_ADMIN" },
  calls: [],
  media: { id: "media-1", visibility: "PRIVATE", storagePath: "portfolio-1/private.png", mimeType: "image/png", size: 8, portfolio: { id: "portfolio-1", userId: "owner-1", published: false }, postMedia: [] },
});
globalThis.__privateMediaAdmin = makeState();
const state = () => globalThis.__privateMediaAdmin;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return { url: dataModule("export class NextResponse extends Response { static json(body,init={}) { return Response.json(body,init); } }"), shortCircuit: true };
    if (specifier === "@/lib/authorization") return { url: dataModule("export async function requireApiSuperAdmin(){const user=globalThis.__privateMediaAdmin.user;return user?.role==='SUPER_ADMIN'?{user,response:null}:{user:null,response:Response.json({}, {status:403})};}"), shortCircuit: true };
    if (specifier === "@/lib/auth") return { url: dataModule("export async function getCurrentUser(){return globalThis.__privateMediaAdmin.user;}"), shortCircuit: true };
    if (specifier === "@/lib/admin-audit") return { url: dataModule("export async function resolveAdminAuditActor(){return {id:'admin-1',role:'SUPER_ADMIN'};} export async function writeAdminAudit(){globalThis.__privateMediaAdmin.calls.push('audit');}"), shortCircuit: true };
    if (specifier === "@/lib/prisma") return { url: dataModule(`export const prisma={workspaceMediaAsset:{async findFirst(){globalThis.__privateMediaAdmin.calls.push('workspace-media-read');return {id:'asset-1',workspaceId:'workspace-1',objectKey:'workspace-1/file.png',mimeType:'image/png'};}},media:{async findUnique(){globalThis.__privateMediaAdmin.calls.push('portfolio-media-read');return globalThis.__privateMediaAdmin.media;}}};`), shortCircuit: true };
    if (specifier === "@/lib/supabase-admin") return { url: dataModule("export const supabaseAdmin={storage:{getBucket:async()=>({data:{public:false},error:null}),from:()=>({download:async()=>{globalThis.__privateMediaAdmin.calls.push('storage-download');return {data:new Blob(['file']),error:null};}})}};"), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const adminWorkspaceMedia = await import("../src/app/api/admin/users/[id]/workspace-media/[assetId]/route.ts");
const portfolioMedia = await import("../src/app/api/media/[id]/route.ts");

test.beforeEach(() => { globalThis.__privateMediaAdmin = makeState(); process.env.WORKSPACE_PRIVATE_MEDIA_BUCKET = "workspace-private-test"; });

test("Super Admin cross-account workspace-media requests are denied before database and Storage reads", async () => {
  const response = await adminWorkspaceMedia.GET(new Request("https://app.test?inspectionAuthorization=untrusted-browser-value"), { params: Promise.resolve({ id: "owner-1", assetId: "asset-1" }) });
  assert.equal(response.status, 403);
  assert.deepEqual(state().calls, []);
});

test("ordinary users cannot use the administrative private-media path", async () => {
  state().user = { id: "ordinary-user", role: "USER" };
  const response = await adminWorkspaceMedia.GET(new Request("https://app.test"), { params: Promise.resolve({ id: "owner-1", assetId: "asset-1" }) });
  assert.equal(response.status, 403);
  assert.deepEqual(state().calls, []);
});

test("Super Admin cross-account private portfolio-media requests are denied before Storage", async () => {
  const response = await portfolioMedia.GET(new Request("https://app.test"), { params: Promise.resolve({ id: "media-1" }) });
  assert.equal(response.status, 403);
  assert.equal(state().calls.includes("storage-download"), false);
});

test("ordinary users cannot retrieve another account's private portfolio media", async () => {
  state().user = { id: "ordinary-user", role: "USER" };
  const response = await portfolioMedia.GET(new Request("https://app.test"), { params: Promise.resolve({ id: "media-1" }) });
  assert.equal(response.status, 403);
  assert.equal(state().calls.includes("storage-download"), false);
});

test("portfolio owners retain private-media access", async () => {
  state().user = { id: "owner-1", role: "USER" };
  const response = await portfolioMedia.GET(new Request("https://app.test"), { params: Promise.resolve({ id: "media-1" }) });
  assert.equal(response.status, 200);
  assert.equal(state().calls.includes("storage-download"), true);
});

test("published public-media access remains available without account inspection", async () => {
  state().user = null;
  state().media.visibility = "PUBLIC";
  state().media.portfolio.published = true;
  const response = await portfolioMedia.GET(new Request("https://app.test"), { params: Promise.resolve({ id: "media-1" }) });
  assert.equal(response.status, 200);
  assert.equal(state().calls.includes("storage-download"), true);
});
