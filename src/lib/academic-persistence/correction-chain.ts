import { canonicalResultIdentityKey, sameResultIdentity, type AcademicResultIdentity, validateResultIdentity } from "./result-identity.ts";

export type ResultRevisionLink = { id: string; identity: AcademicResultIdentity; revision: number; supersedesId: string | null };
export type ResultHeadReference = { id: string; revision: number };

export function validateCorrectionChain(records: readonly ResultRevisionLink[], head: ResultHeadReference): string[] {
  if (!records.length) return ["CHAIN_EMPTY"];
  const errors: string[] = [];
  const ids = new Set<string>();
  const byRevision = new Map<number, ResultRevisionLink>();
  const firstIdentityErrors = validateResultIdentity(records[0].identity);
  if (firstIdentityErrors.length) return [...firstIdentityErrors, "CHAIN_IDENTITY_INVALID"];
  const identityKey = canonicalResultIdentityKey(records[0].identity);
  for (const record of records) {
    const identityErrors = validateResultIdentity(record.identity);
    errors.push(...identityErrors);
    if (!identityErrors.length && canonicalResultIdentityKey(record.identity) !== identityKey) errors.push("CHAIN_IDENTITY_MISMATCH");
    if (!record.id || ids.has(record.id)) errors.push("CHAIN_DUPLICATE_RECORD_ID");
    ids.add(record.id);
    if (!Number.isSafeInteger(record.revision) || record.revision < 1 || byRevision.has(record.revision)) errors.push("CHAIN_INVALID_OR_DUPLICATE_REVISION");
    else byRevision.set(record.revision, record);
  }
  const ordered = [...byRevision.values()].sort((a, b) => a.revision - b.revision);
  if (!ordered.length || ordered[0].revision !== 1 || ordered[0].supersedesId !== null) errors.push("CHAIN_INVALID_ROOT");
  for (let index = 1; index < ordered.length; index++) {
    if (ordered[index].revision !== ordered[index - 1].revision + 1 || ordered[index].supersedesId !== ordered[index - 1].id) errors.push("CHAIN_INVALID_PREDECESSOR");
  }
  const current = ordered.at(-1);
  if (!current || head.id !== current.id || head.revision !== current.revision) errors.push("CHAIN_HEAD_MISMATCH");
  return [...new Set(errors)];
}

export function validateCorrectionAppend(previous: ResultRevisionLink | null, candidate: ResultRevisionLink, expectedRevision: number | null, correctionReasonCode?: string | null): string[] {
  const errors = [...validateResultIdentity(candidate.identity)];
  if (!candidate.id || !Number.isSafeInteger(candidate.revision) || candidate.revision < 1) errors.push("APPEND_INVALID_REVISION");
  if (!previous) {
    if (expectedRevision !== null || candidate.revision !== 1 || candidate.supersedesId !== null) errors.push("APPEND_INITIAL_STATE_CONFLICT");
    return [...new Set(errors)];
  }
  const previousIdentityErrors = validateResultIdentity(previous.identity);
  errors.push(...previousIdentityErrors);
  if (!errors.some((error) => error.startsWith("IDENTITY_")) && !sameResultIdentity(previous.identity, candidate.identity)) errors.push("APPEND_IDENTITY_MISMATCH");
  if (expectedRevision !== previous.revision || candidate.revision !== previous.revision + 1) errors.push("APPEND_REVISION_CONFLICT");
  if (candidate.supersedesId !== previous.id || candidate.id === previous.id) errors.push("APPEND_PREDECESSOR_INVALID");
  if (typeof correctionReasonCode !== "string" || !correctionReasonCode.trim() || correctionReasonCode.length > 80) errors.push("APPEND_CORRECTION_REASON_REQUIRED");
  return [...new Set(errors)];
}
