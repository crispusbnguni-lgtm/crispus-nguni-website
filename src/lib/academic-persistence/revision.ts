export type RevisionCheck = { ok: true; nextRevision: number } | { ok: false; code: "INVALID_EXPECTED_REVISION" | "REVISION_CONFLICT" | "REVISION_OVERFLOW" };

export function checkExpectedRevision(currentRevision: number | null, expectedRevision: number | null): RevisionCheck {
  if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) return { ok: false, code: "INVALID_EXPECTED_REVISION" };
  if (currentRevision !== null && (!Number.isSafeInteger(currentRevision) || currentRevision < 0)) return { ok: false, code: "REVISION_CONFLICT" };
  if (currentRevision !== expectedRevision) return { ok: false, code: "REVISION_CONFLICT" };
  const nextRevision = (currentRevision ?? 0) + 1;
  return Number.isSafeInteger(nextRevision) ? { ok: true, nextRevision } : { ok: false, code: "REVISION_OVERFLOW" };
}
