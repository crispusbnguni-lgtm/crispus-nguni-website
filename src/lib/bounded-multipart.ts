export type BoundedMultipartResult =
  | { ok: true; formData: FormData }
  | { ok: false; reason: "too_large" | "invalid" };

/**
 * Reads a multipart request with a hard cap on the actual streamed bytes
 * before invoking the platform multipart parser. The caller should reserve
 * framing overhead in maxBytes and enforce each uploaded file's own limit
 * after parsing.
 */
export async function readBoundedMultipart(
  request: Request,
  maxBytes: number,
): Promise<BoundedMultipartResult> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new RangeError("A positive safe multipart byte limit is required.");
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) return { ok: false, reason: "invalid" };
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength > maxBytes) {
      return { ok: false, reason: "too_large" };
    }
  }

  const contentType = request.headers.get("content-type");
  if (!contentType || !/^multipart\/form-data\s*;/i.test(contentType)) {
    return { ok: false, reason: "invalid" };
  }

  const reader = request.body?.getReader();
  if (!reader) return { ok: false, reason: "invalid" };

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(Buffer.from(value));
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { ok: false, reason: "invalid" };
  } finally {
    reader.releaseLock();
  }

  try {
    const body = Buffer.concat(chunks, totalBytes);
    const formData = await new Response(body, {
      headers: { "content-type": contentType },
    }).formData();
    return { ok: true, formData };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
