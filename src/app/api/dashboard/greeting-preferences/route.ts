import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { requireApiUser, requireSameOriginApiRequest } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { parseGreetingPreferences } from "@/lib/greeting-preference-contract";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store, max-age=0" };
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers });
const select = { greetingPreferences: true, greetingPreferencesRevision: true } as const;
const MAX_BYTES = 65_536;

async function readBody(request: Request): Promise<unknown> {
  if (!request.body) throw new Error("Empty body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) { await reader.cancel(); throw new Error("Body too large"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export async function GET() {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  try {
    const row = await prisma.user.findUnique({ where: { id: auth.user.id }, select });
    if (!row) return reply({ success: false }, 404);
    return reply({ success: true, accountId: auth.user.id, revision: row.greetingPreferencesRevision,
      preferences: parseGreetingPreferences(row.greetingPreferences) });
  } catch { return reply({ success: false }, 503); }
}

export async function PATCH(request: Request) {
  const originFailure = requireSameOriginApiRequest(request);
  if (originFailure) return originFailure;
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  let body: unknown;
  try { body = await readBody(request); } catch { return reply({ success: false }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ success: false }, 400);
  const input = body as Record<string, unknown>;
  if (input.accountId !== auth.user.id) return reply({ success: false }, 403);
  const revision = input.revision;
  const preferences = parseGreetingPreferences(input.preferences);
  if (!preferences || typeof revision !== "number" || !Number.isSafeInteger(revision) ||
    revision < 0 || revision >= 2_147_483_647) return reply({ success: false }, 400);
  try {
    const result = await prisma.user.updateMany({
      where: { id: auth.user.id, greetingPreferencesRevision: revision },
      data: { greetingPreferences: preferences as unknown as Prisma.InputJsonValue,
        greetingPreferencesRevision: { increment: 1 } },
    });
    if (result.count !== 1) return reply({ success: false, conflict: true }, 409);
    return reply({ success: true, accountId: auth.user.id, revision: revision + 1, preferences });
  } catch { return reply({ success: false }, 503); }
}
