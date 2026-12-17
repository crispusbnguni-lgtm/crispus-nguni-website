export const MAX_PORTFOLIO_CONTENT_REQUEST_BYTES = 64_000;

type PortfolioContentBodyResult =
  | { success: true; value: Record<string, unknown> }
  | { success: false; response: Response };

function failure(message: string, status: 400 | 413): PortfolioContentBodyResult {
  return {
    success: false,
    response: Response.json(
      { success: false, message },
      { status, headers: { "Cache-Control": "no-store, max-age=0" } },
    ),
  };
}

/** Reads a bounded JSON object without trusting Content-Length as the only limit. */
export async function readPortfolioContentBody(
  request: Request,
): Promise<PortfolioContentBodyResult> {
  const declared = request.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) {
      return failure("Request length is invalid.", 400);
    }
    const declaredBytes = Number(declared);
    if (!Number.isSafeInteger(declaredBytes)) {
      return failure("Request length is invalid.", 400);
    }
    if (declaredBytes > MAX_PORTFOLIO_CONTENT_REQUEST_BYTES) {
      return failure("Request is too large.", 413);
    }
  }

  const reader = request.body?.getReader();
  if (!reader) return failure("A JSON request body is required.", 400);

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_PORTFOLIO_CONTENT_REQUEST_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // The size limit remains authoritative if cancellation itself fails.
        }
        return failure("Request is too large.", 413);
      }
      chunks.push(value);
    }
  } catch {
    return failure("The request body could not be read.", 400);
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return failure("The JSON request body is invalid.", 400);
  }

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return failure("The JSON request body must be an object.", 400);
  }

  return { success: true, value: value as Record<string, unknown> };
}
