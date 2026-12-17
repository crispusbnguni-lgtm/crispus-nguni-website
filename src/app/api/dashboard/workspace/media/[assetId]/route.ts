import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, requireSameOriginApiRequest } from "@/lib/authorization";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { hasAllowedBackgroundMediaSignature } from "@/lib/background-media";
import { readBoundedMultipart } from "@/lib/bounded-multipart";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_MULTIPART_SIZE = MAX_IMAGE_SIZE + 64 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
type Context = { params: Promise<{ assetId: string }> };
function response(data: unknown, status = 200) { return NextResponse.json(data, { status, headers: NO_STORE }); }
function declaredTooLarge(request: Request) {
  const value = request.headers.get("content-length");
  return value !== null && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > MAX_MULTIPART_SIZE);
}
function durableMediaLifecycleWritesActive() {
  // The verified deployed schema has no MediaLifecycleOperation table. Keep
  // destructive replacement disabled until its additive migration is approved
  // and activated, so cleanup failures cannot become untracked Storage files.
  return false;
}
async function removeObject(bucket: string, objectKey: string) {
  try {
    const { error } = await supabaseAdmin.storage.from(bucket).remove([objectKey]);
    return !error;
  } catch {
    return false;
  }
}
async function privateBucket() {
  try {
    const name = process.env.WORKSPACE_PRIVATE_MEDIA_BUCKET;
    if (!name || !/^[a-zA-Z0-9._-]{3,100}$/.test(name)) return null;
    const { data, error } = await supabaseAdmin.storage.getBucket(name);
    return !error && data && !data.public ? name : null;
  } catch { return null; }
}
async function validUpload(request: Request) {
  const parsed = await readBoundedMultipart(request, MAX_MULTIPART_SIZE);
  if (!parsed.ok) return { error: response({ success: false, message: parsed.reason === "too_large" ? "The upload request is larger than the allowed limit." : "Choose a valid image file." }, parsed.reason === "too_large" ? 413 : 400) } as const;
  const form = parsed.formData;
  const file = form.get("file");
  if (!(file instanceof File)) return { error: response({ success: false, message: "Choose an image file." }, 400) } as const;
  const extension = TYPES[file.type];
  if (!extension) return { error: response({ success: false, message: "Choose a JPG, PNG, or WebP image." }, 415) } as const;
  if (file.size < 1 || file.size > MAX_IMAGE_SIZE) return { error: response({ success: false, message: "Images must be 5 MB or smaller." }, 413) } as const;
  if (!await hasAllowedBackgroundMediaSignature(file, Object.keys(TYPES))) return { error: response({ success: false, message: "The file contents do not match its image type." }, 415) } as const;
  return { file, extension } as const;
}

export async function GET(_request: Request, context: Context) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const { assetId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(assetId)) return response({ success: false }, 404);
  try {
    const asset = await prisma.workspaceMediaAsset.findFirst({ where: { id: assetId, workspace: { userId: auth.user.id } }, select: { objectKey: true, mimeType: true } });
    if (!asset || !Object.hasOwn(TYPES, asset.mimeType)) return response({ success: false }, 404);
    const bucket = await privateBucket();
    if (!bucket) return response({ success: false, message: "Private media storage is unavailable." }, 503);
    const { data, error } = await supabaseAdmin.storage.from(bucket).download(asset.objectKey);
    if (error || !data) return response({ success: false, message: "Private media is unavailable." }, 404);
    return new Response(data, { headers: { ...NO_STORE, "Content-Type": asset.mimeType, "Content-Disposition": asset.mimeType === "application/pdf" ? "attachment; filename=academic-resource.pdf" : "inline" } });
  } catch { return response({ success: false, message: "Private media is temporarily unavailable." }, 503); }
}

export async function PUT(request: Request, context: Context) {
  const originFailure = requireSameOriginApiRequest(request);
  if (originFailure) return originFailure;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  if (declaredTooLarge(request)) return response({ success: false, message: "The upload request is larger than the allowed limit." }, 413);
  const { assetId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(assetId)) return response({ success: false, message: "Asset was not found." }, 404);
  const validation = await validUpload(request);
  if ("error" in validation) return validation.error;
  if (!durableMediaLifecycleWritesActive()) return response({ success: false, code: "MEDIA_REPLACEMENT_UNAVAILABLE", message: "Replacement is temporarily unavailable until durable Storage cleanup tracking is active. The existing file and all workspace references are unchanged." }, 503);
  const bucket = await privateBucket();
  if (!bucket) return response({ success: false, message: "Private media storage is not configured or is not private." }, 503);
  const upload = validation;
  let newKey: string | null = null;
  let oldKey: string | null = null;
  let workspaceId: string | null = null;
  let uploadAttempted = false;
  let metadataUpdateAttempted = false;
  try {
    const existing = await prisma.workspaceMediaAsset.findFirst({ where: { id: assetId, workspace: { userId: auth.user.id } }, select: { id: true, workspaceId: true, objectKey: true } });
    if (!existing) return response({ success: false, message: "Asset was not found." }, 404);
    oldKey = existing.objectKey;
    workspaceId = existing.workspaceId;
    newKey = `${existing.workspaceId}/${randomUUID()}.${upload.extension}`;
    uploadAttempted = true;
    const stored = await supabaseAdmin.storage.from(bucket).upload(newKey, await upload.file.arrayBuffer(), { contentType: upload.file.type, cacheControl: "3600", upsert: false });
    if (stored.error) {
      const cleanupPending = !(await removeObject(bucket, newKey));
      return response({ success: false, code: "MEDIA_REPLACEMENT_UPLOAD_FAILED", cleanupPending, message: "Replacement upload failed." }, 502);
    }
    metadataUpdateAttempted = true;
    const updated = await prisma.workspaceMediaAsset.updateMany({ where: { id: assetId, workspaceId: existing.workspaceId, objectKey: existing.objectKey }, data: { objectKey: newKey, mimeType: upload.file.type, byteSize: upload.file.size, width: null, height: null } });
    if (updated.count !== 1) {
      const cleanupPending = !(await removeObject(bucket, newKey));
      return response({ success: false, code: "MEDIA_REPLACEMENT_CONFLICT", cleanupPending, message: "Asset changed concurrently. Refresh the library and retry." }, 409);
    }
    const removed = await supabaseAdmin.storage.from(bucket).remove([existing.objectKey]);
    const cleanupPending = Boolean(removed.error);
    return response({ success: true, replaced: true, storageCleanupPending: cleanupPending });
  } catch {
    if (newKey && metadataUpdateAttempted && workspaceId) {
      // A thrown database call may have committed. Never delete the candidate
      // object until the authoritative reference has been read successfully.
      try {
        const current = await prisma.workspaceMediaAsset.findFirst({ where: { id: assetId, workspaceId }, select: { objectKey: true } });
        if (current?.objectKey === newKey) {
          try {
            const removed = await supabaseAdmin.storage.from(bucket).remove([oldKey!]);
            return response({ success: true, replaced: true, storageCleanupPending: Boolean(removed.error) });
          } catch {
            return response({ success: true, replaced: true, storageCleanupPending: true });
          }
        }
        if (current?.objectKey === oldKey) {
          // A single read of the old pointer cannot prove that an in-flight
          // transaction will not commit immediately afterward. Preserve the
          // candidate and require reconciliation rather than deleting it.
          return response({ success: false, code: "MEDIA_REPLACEMENT_OUTCOME_UNKNOWN", message: "Replacement outcome could not be confirmed. Reconcile the current media state before retrying." }, 503);
        }
      } catch {
        // The commit outcome is unknown. Preserve both objects and the current
        // database state for later reconciliation.
      }
      return response({ success: false, code: "MEDIA_REPLACEMENT_OUTCOME_UNKNOWN", message: "Replacement outcome could not be confirmed. Reconcile the current media state before retrying." }, 503);
    }
    if (newKey && uploadAttempted) {
      // Storage may have accepted an upload before the request failed. Do not
      // remove an object when its provider outcome is uncertain.
      return response({ success: false, code: "MEDIA_UPLOAD_OUTCOME_UNKNOWN", message: "Upload outcome could not be confirmed. Reconcile the current media state before retrying." }, 503);
    }
    return response({ success: false, message: "Asset replacement could not be completed." }, 503);
  }
}

export async function DELETE(request: Request, context: Context) {
  const originFailure = requireSameOriginApiRequest(request);
  if (originFailure) return originFailure;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  const { assetId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(assetId)) return response({ success: false, message: "Asset was not found." }, 404);
  // The verified Prisma schema has no durable Storage cleanup ledger. Keep
  // metadata and quota references intact until one is approved and deployed.
  return response({ success: false, code: "MEDIA_DELETION_UNAVAILABLE", message: "Deletion is temporarily unavailable while safe Storage cleanup tracking is prepared. Your file and its references are unchanged." }, 503);
}
