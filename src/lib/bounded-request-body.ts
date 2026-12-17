export class BoundedRequestBodyError extends Error {
  readonly reason: "invalid" | "too-large";

  constructor(reason: "invalid" | "too-large") {
    super(reason === "too-large" ? "Request is too large." : "Request body is invalid.");
    this.name = "BoundedRequestBodyError";
    this.reason = reason;
  }
}

export async function readBoundedRequestText(
  request: Request,
  maxBytes: number,
): Promise<string> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError("A non-negative safe request limit is required.");
  }

  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) throw new BoundedRequestBodyError("invalid");
    const declaredBytes = Number(declared);
    if (!Number.isSafeInteger(declaredBytes)) throw new BoundedRequestBodyError("invalid");
    if (declaredBytes > maxBytes) throw new BoundedRequestBodyError("too-large");
  }

  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // Keep the byte cap authoritative if cancellation fails.
        }
        throw new BoundedRequestBodyError("too-large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof BoundedRequestBodyError) throw error;
    throw new BoundedRequestBodyError("invalid");
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new BoundedRequestBodyError("invalid");
  }
}

export async function readBoundedRequestJson(
  request: Request,
  maxBytes: number,
): Promise<unknown> {
  const text = await readBoundedRequestText(request, maxBytes);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new BoundedRequestBodyError("invalid");
  }
}
