import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

const dataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
globalThis.__mediaUploadState = {
  user: { id: "user-1", role: "USER" },
  storageUploads: [],
  storageRemovals: [],
  createError: null,
  persisted: null,
  storageError: null,
  createCalls: 0,
};
const state = () => globalThis.__mediaUploadState;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "next/server") return { url: dataModule("export const NextResponse={json:(body,init={})=>({body,status:init.status??200,headers:new Headers(init.headers)})};"), shortCircuit: true };
    if (specifier === "@/lib/auth") return { url: dataModule("export async function getCurrentUser(){return globalThis.__mediaUploadState.user}"), shortCircuit: true };
    if (specifier === "@/lib/prisma") return { url: dataModule(`export const prisma={
      portfolioSite:{async findUnique(){return {id:"portfolio-1"}}},
      media:{
        async create({data}){globalThis.__mediaUploadState.createCalls++; if(globalThis.__mediaUploadState.createError) throw globalThis.__mediaUploadState.createError; return {id:"media-1",...data};},
        async findFirst(){return globalThis.__mediaUploadState.persisted;},
      },
    };`), shortCircuit: true };
    if (specifier === "@/lib/supabase-admin") return { url: dataModule(`export const supabaseAdmin={storage:{from(){return {
      async upload(path){globalThis.__mediaUploadState.storageUploads.push(path); return {error:globalThis.__mediaUploadState.storageError};},
      async remove(paths){globalThis.__mediaUploadState.storageRemovals.push(...paths); return {error:null};},
    }}}};`), shortCircuit: true };
    if (specifier === "@/lib/observability") return { url: dataModule("export function reportOperationalFailure(){}"), shortCircuit: true };
    if (specifier === "@/lib/portfolio-media-validation") return { url: new URL("../src/lib/portfolio-media-validation.ts", import.meta.url).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { POST } = await import("../src/app/api/media/route.ts");
const png = () => {
  const bytes = new Uint8Array(45);
  bytes.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  const view = new DataView(bytes.buffer); view.setUint32(8,13,false); bytes.set(Buffer.from("IHDR"),12); view.setUint32(16,1,false); view.setUint32(20,1,false); bytes.set(Buffer.from("IEND"),37);
  return bytes;
};
function reset() {
  Object.assign(state(), { user: { id: "user-1", role: "USER" }, storageUploads: [], storageRemovals: [], createError: null, persisted: null, storageError: null, createCalls: 0 });
}
function request({ type = "image/png", data = png(), name = "portrait.png", adminUserId = "" } = {}) {
  const body = new FormData();
  body.set("file", new File([data], name, { type }));
  if (adminUserId) body.set("adminUserId", adminUserId);
  return new Request("https://crispus.example/api/media", { method: "POST", body });
}

test("validates the file before Storage and uses a canonical, generated object suffix", async () => {
  reset();
  const response = await POST(request({ name: "..\\private\\portrait.exe" }));
  const body = response.body;
  assert.equal(response.status, 201);
  assert.equal(state().storageUploads.length, 1);
  assert.match(state().storageUploads[0], /^portfolio-1\/image\/[0-9a-f-]+\.png$/);
  assert.equal(body.media.originalName.includes("\\"), false);
  assert.equal(body.media.mimeType, "image/png");
});

test("denies unauthenticated and cross-account upload attempts before Storage", async () => {
  reset(); state().user = null;
  assert.equal((await POST(request())).status, 401);
  reset();
  assert.equal((await POST(request({ adminUserId: "another-user" }))).status, 403);
  assert.equal(state().storageUploads.length, 0);
});

test("rejects spoofed and empty files before Storage", async () => {
  reset();
  assert.equal((await POST(request({ data: Buffer.from("not png") }))).status, 415);
  assert.equal((await POST(request({ data: new Uint8Array(), name: "empty.png" }))).status, 400);
  assert.equal(state().storageUploads.length, 0);
});

test("cleans only the just-uploaded object after a definite rejected database write", async () => {
  reset(); state().createError = { name: "PrismaClientKnownRequestError", code: "P2000" };
  const response = await POST(request());
  assert.equal(response.status, 503);
  assert.equal(state().storageUploads.length, 1);
  assert.deepEqual(state().storageRemovals, state().storageUploads);
});

test("does not delete an uploaded object when the database outcome is uncertain", async () => {
  reset(); state().createError = new Error("connection ended unexpectedly");
  const response = await POST(request());
  assert.equal(response.status, 503);
  assert.equal(state().storageUploads.length, 1);
  assert.deepEqual(state().storageRemovals, []);
});

test("does not attempt cleanup when Storage reports an upload failure", async () => {
  reset(); state().storageError = { name: "StorageError" };
  const response = await POST(request());
  assert.equal(response.status, 500);
  assert.deepEqual(state().storageRemovals, []);
});
