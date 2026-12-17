/**
 * PAR-05A additive governance services. These dependency-injected services are
 * deliberately not imported by the active authentication or API guard paths.
 */

export const PAR05A_ADMIN_PERMISSIONS = [
  "ACCOUNT_VIEW", "ACCOUNT_VERIFY", "ACCOUNT_SUSPEND", "ACCOUNT_BAN", "ACCOUNT_REINSTATE",
  "SESSION_VIEW", "SESSION_REVOKE", "ROLE_VIEW", "ROLE_ASSIGN", "ROLE_REVOKE", "AUDIT_VIEW",
  "CONTENT_MODERATE", "CMS_MANAGE", "CRM_MANAGE", "ANALYTICS_VIEW", "SYSTEM_CONFIGURE",
  "PRIVACY_MANAGE", "BACKUP_MANAGE",
] as const;
export type Par05aAdminPermission = (typeof PAR05A_ADMIN_PERMISSIONS)[number];
const KNOWN_PERMISSIONS: ReadonlySet<string> = new Set(PAR05A_ADMIN_PERMISSIONS);
const RESERVED_PERMISSIONS = new Set(["ROLE_ASSIGN", "ROLE_REVOKE", "SYSTEM_CONFIGURE", "PRIVACY_MANAGE", "BACKUP_MANAGE"]);
const SENSITIVE_RESOURCE_TYPES = new Set(["OWNER_IDENTITY", "SUPER_ADMIN_ROLE", "AUTHENTICATION", "MFA_CONFIGURATION", "SECURITY_VAULT", "CREDENTIALS", "AUDIT_EVIDENCE"]);

export type OwnerRecord = { id: string; immutableAccountId: string; appointedByAccountId: string | null; auditReference: string | null; state: "PENDING" | "ACTIVE" | "SUSPENDED"; version: number };
export type OwnerBootstrapRequest = {
  targetAccountId: string;
  explicitConfirmation: boolean;
  replayToken: string;
  now: Date;
};
export type VerifiedBootstrapOperator = { immutableAccountId: string; recentAuthenticationAt: Date | null };
export interface OwnerBootstrapControls {
  /** Must resolve a session-authenticated internal account ID, never a request role claim. */
  resolveAuthenticatedOperator(): Promise<VerifiedBootstrapOperator | null>;
  /** A separately governed trust anchor; implementation intentionally remains deployment-specific. */
  verifyTrustedOperatorAuthority(actorAccountId: string, request: OwnerBootstrapRequest): Promise<{ allowed: boolean; authorityReference: string | null }>;
  /** Resolve/verify the target account from trusted server-side identity data. */
  verifyTargetAccount(requestedAccountId: string): Promise<{ immutableAccountId: string } | null>;
  recentAuthenticationMaxAgeMs: number | null;
}
export interface OwnerGovernanceTransaction {
  listOwnerRecords(): Promise<OwnerRecord[]>;
  accountExists(immutableAccountId: string): Promise<boolean>;
  consumeBootstrapReplayToken(token: string, actorAccountId: string): Promise<boolean>;
  insertOwnerDesignation(record: OwnerRecord): Promise<void>;
  recordAuditEvent(event: { actorAccountId: string; targetAccountId: string; action: string; outcome: string; at: string; authorityReference?: string }): Promise<string>;
}
export interface OwnerGovernancePersistence {
  transaction<T>(work: (tx: OwnerGovernanceTransaction) => Promise<T>): Promise<T>;
}
export type OwnerOperation = "DESIGNATE" | "TRANSFER" | "RECOVER" | "REVOKE";
export type OwnerResult =
  | { ok: true; code: "OWNER_FOUND"; owner: OwnerRecord }
  | { ok: true; code: "BOOTSTRAPPED"; owner: OwnerRecord }
  | { ok: false; code: "OWNER_MISSING" | "OWNER_INCONSISTENT" | "OWNER_IDENTITY_MISMATCH" | "BOOTSTRAP_DENIED" | "BOOTSTRAP_REPLAYED" | "TRANSFER_DISABLED" | "RECOVERY_AUTHORITY_UNAVAILABLE" };

function recentAuthValid(value: Date | null, now: Date, maxAgeMs: number): boolean {
  return Boolean(value && Number.isFinite(value.getTime()) && Number.isFinite(now.getTime()) && maxAgeMs > 0 && value.getTime() <= now.getTime() && now.getTime() - value.getTime() <= maxAgeMs);
}

/** Multiple active records fail closed. Account IDs are immutable internal IDs, never email/display names. */
export async function lookupOwner(persistence: OwnerGovernancePersistence, authenticatedAccountId: string): Promise<OwnerResult> {
  if (!authenticatedAccountId.trim()) return { ok: false, code: "OWNER_IDENTITY_MISMATCH" };
  const records = await persistence.transaction((tx) => tx.listOwnerRecords());
  if (records.length === 0) return { ok: false, code: "OWNER_MISSING" };
  if (records.length !== 1) return { ok: false, code: "OWNER_INCONSISTENT" };
  const owner = records[0];
  if (owner.id !== "1" || !owner.immutableAccountId.trim() || !owner.appointedByAccountId?.trim() || !owner.auditReference?.trim()) return { ok: false, code: "OWNER_INCONSISTENT" };
  if (owner.state !== "ACTIVE") return { ok: false, code: "OWNER_MISSING" };
  return owner.immutableAccountId === authenticatedAccountId
    ? { ok: true, code: "OWNER_FOUND", owner }
    : { ok: false, code: "OWNER_IDENTITY_MISMATCH" };
}

/** One-time bootstrap only; the caller supplies independently verified operator evidence. */
export async function bootstrapOwner(
  persistence: OwnerGovernancePersistence,
  request: OwnerBootstrapRequest,
  controls: OwnerBootstrapControls,
  options: { audit: (event: { action: string; actor: string; target: string; outcome: string; at: string }) => Promise<void> },
): Promise<OwnerResult> {
  const actor = await controls.resolveAuthenticatedOperator();
  const target = request.targetAccountId.trim() ? await controls.verifyTargetAccount(request.targetAccountId) : null;
  const authority = actor ? await controls.verifyTrustedOperatorAuthority(actor.immutableAccountId, request) : { allowed: false, authorityReference: null };
  const maxAgeMs = controls.recentAuthenticationMaxAgeMs;
  const valid = Boolean(actor && target && authority.allowed && authority.authorityReference?.trim() && request.explicitConfirmation &&
    actor.immutableAccountId.trim() && request.targetAccountId.trim() && request.replayToken.trim() && request.replayToken.length <= 512 &&
    actor.immutableAccountId !== target.immutableAccountId && target.immutableAccountId === request.targetAccountId &&
    maxAgeMs && recentAuthValid(actor.recentAuthenticationAt, request.now, maxAgeMs));
  const actorAccountId = actor?.immutableAccountId ?? "unknown";
  const targetAccountId = target?.immutableAccountId ?? request.targetAccountId;
  if (!valid || !actor || !target || !authority.authorityReference) {
    await options.audit({ action: "OWNER_BOOTSTRAP", actor: actorAccountId, target: targetAccountId, outcome: "DENIED", at: request.now.toISOString() });
    return { ok: false, code: "BOOTSTRAP_DENIED" };
  }
  try {
    const result = await persistence.transaction(async (tx): Promise<OwnerResult> => {
      const current = await tx.listOwnerRecords();
      if (current.length > 0) {
        await tx.recordAuditEvent({ actorAccountId, targetAccountId, action: "OWNER_BOOTSTRAP", outcome: "DENIED", at: request.now.toISOString(), authorityReference: authority.authorityReference! });
        return { ok: false, code: current.length === 1 ? "BOOTSTRAP_DENIED" : "OWNER_INCONSISTENT" };
      }
      if (!(await tx.accountExists(targetAccountId))) {
        await tx.recordAuditEvent({ actorAccountId, targetAccountId, action: "OWNER_BOOTSTRAP", outcome: "DENIED", at: request.now.toISOString(), authorityReference: authority.authorityReference! });
        return { ok: false, code: "BOOTSTRAP_DENIED" };
      }
      if (!(await tx.consumeBootstrapReplayToken(request.replayToken, actorAccountId))) {
        await tx.recordAuditEvent({ actorAccountId, targetAccountId, action: "OWNER_BOOTSTRAP", outcome: "REPLAYED", at: request.now.toISOString(), authorityReference: authority.authorityReference! });
        return { ok: false, code: "BOOTSTRAP_REPLAYED" };
      }
      const auditReference = await tx.recordAuditEvent({ actorAccountId, targetAccountId, action: "OWNER_BOOTSTRAP", outcome: "SUCCEEDED", at: request.now.toISOString(), authorityReference: authority.authorityReference! });
      const owner: OwnerRecord = { id: "1", immutableAccountId: targetAccountId, appointedByAccountId: actorAccountId, auditReference, state: "ACTIVE", version: 1 };
      await tx.insertOwnerDesignation(owner);
      return { ok: true, code: "BOOTSTRAPPED", owner };
    });
    return result;
  } catch {
    // A transaction error is not proof the commit failed. Keep the result ambiguous and require lookup/reconciliation.
    await options.audit({ action: "OWNER_BOOTSTRAP", actor: actorAccountId, target: targetAccountId, outcome: "UNKNOWN", at: request.now.toISOString() });
    return { ok: false, code: "OWNER_INCONSISTENT" };
  }
}

export function evaluateOwnerOperation(level: "OWNER" | "SUPER_ADMIN" | "SCOPED_ADMIN" | "USER" | "DENIED", operation: OwnerOperation): boolean {
  if (operation === "TRANSFER" || operation === "RECOVER" || operation === "REVOKE") return false;
  return level === "OWNER";
}

export type ScopedGrant = {
  id: string; subjectAccountId: string; permission: string; resourceType: string; resourceId: string;
  grantedByAccountId: string; createdAt: Date; effectiveAt: Date; expiresAt: Date;
  revokedAt: Date | null; revokedByAccountId: string | null; revokedAuditReference: string | null; version: number; auditReference: string;
};
export type GrantPolicy = { delegablePermissions: ReadonlySet<string>; supportedResourceTypes: ReadonlySet<string> };
export type GrantResult = { allowed: boolean; code: "ALLOW" | "NO_GRANT" | "INVALID_GRANT" | "UNKNOWN_PERMISSION" | "UNSUPPORTED_RESOURCE" | "RESERVED" | "SELF_ESCALATION" | "SENSITIVE_RESOURCE" };

export function evaluateScopedPermission(input: {
  accountId: string; permission: string; resource: { type: string; id: string };
  grant: ScopedGrant | null; policy: GrantPolicy; now: Date;
}): GrantResult {
  if (!KNOWN_PERMISSIONS.has(input.permission)) return { allowed: false, code: "UNKNOWN_PERMISSION" };
  if (!input.policy.supportedResourceTypes.has(input.resource.type)) return { allowed: false, code: "UNSUPPORTED_RESOURCE" };
  if (SENSITIVE_RESOURCE_TYPES.has(input.resource.type)) return { allowed: false, code: "SENSITIVE_RESOURCE" };
  if (RESERVED_PERMISSIONS.has(input.permission) || !input.policy.delegablePermissions.has(input.permission)) return { allowed: false, code: "RESERVED" };
  const g = input.grant;
  if (!g) return { allowed: false, code: "NO_GRANT" };
  if (g.grantedByAccountId === g.subjectAccountId) return { allowed: false, code: "SELF_ESCALATION" };
  const validDates = [g.createdAt, g.effectiveAt, g.expiresAt, input.now].every((d) => d instanceof Date && Number.isFinite(d.getTime()));
  if (!validDates || !g.id || !g.auditReference || !g.subjectAccountId || !g.resourceId || g.resourceId === "*" || g.version < 1 ||
      g.subjectAccountId !== input.accountId || g.permission !== input.permission || g.resourceType !== input.resource.type || g.resourceId !== input.resource.id ||
      g.revokedAt !== null || g.revokedAuditReference !== null || g.effectiveAt.getTime() > input.now.getTime() || g.expiresAt.getTime() <= input.now.getTime()) return { allowed: false, code: "INVALID_GRANT" };
  return { allowed: true, code: "ALLOW" };
}

export function validateGrantDraft(input: Omit<ScopedGrant, "revokedAt" | "revokedByAccountId" | "revokedAuditReference" | "version"> & { actorLevel: string; policy: GrantPolicy; now: Date }): Omit<ScopedGrant, "revokedAt" | "revokedByAccountId" | "revokedAuditReference" | "version"> | null {
  if (input.actorLevel !== "OWNER" || !KNOWN_PERMISSIONS.has(input.permission) || !input.policy.delegablePermissions.has(input.permission) || RESERVED_PERMISSIONS.has(input.permission)) return null;
  if (!input.policy.supportedResourceTypes.has(input.resourceType) || SENSITIVE_RESOURCE_TYPES.has(input.resourceType)) return null;
  if (!input.subjectAccountId.trim() || !input.grantedByAccountId.trim() || input.subjectAccountId === input.grantedByAccountId || !input.resourceId.trim() || input.resourceId === "*" || !input.auditReference.trim()) return null;
  if (![input.createdAt, input.effectiveAt, input.expiresAt, input.now].every((d) => Number.isFinite(d.getTime())) || input.expiresAt <= input.now || input.effectiveAt > input.expiresAt) return null;
  const { actorLevel: _actorLevel, policy: _policy, now: _now, ...grant } = input;
  return grant;
}

export function revokeGrant(grant: ScopedGrant, actorLevel: string, actorAccountId: string, at: Date, auditReference: string): ScopedGrant | null {
  if (actorLevel !== "OWNER" || !actorAccountId.trim() || !Number.isFinite(at.getTime()) || !auditReference.trim()) return null;
  if (grant.revokedAt) return grant.revokedByAccountId === actorAccountId ? grant : null;
  return { ...grant, revokedAt: at, revokedByAccountId: actorAccountId, revokedAuditReference: auditReference, version: grant.version + 1 };
}

const INSPECTION_SAFE_FIELDS = ["id", "displayName", "createdAt", "updatedAt", "portfolioTitle", "portfolioSlug", "published", "visibility"] as const;
const FORBIDDEN_FIELD_PATTERN = /password|secret|token|credential|private.?key|recovery|vault|mfa|totp|encrypted/i;
export type InspectionRecord = Record<string, unknown>;
export type InspectionScope = { targetAccountId: string; workspaceId: string; resourceType: string; resourceId: string };
export interface InspectionRepository {
  recordAudit(event: { actorAccountId: string; targetAccountId: string; purpose: string; justification: string; scope: InspectionScope; outcome: string; correlationId: string; at: string }): Promise<void>;
  readAllowlistedProjection(scope: InspectionScope): Promise<InspectionRecord | null>;
}
export type InspectionAuthorization = {
  targetAccountId: string; workspaceId: string; resourceType: string; resourceId: string;
  purpose: string; justification: string; correlationId: string; now: Date;
  requestedDurationMs: number; maxJustificationLength?: number;
};
export interface InspectionControls {
  resolveAuthenticatedActor(): Promise<{ immutableAccountId: string; lastAuthenticatedAt: Date | null } | null>;
  verifyExistingSuperAdmin(actorAccountId: string): Promise<boolean>;
  verifyWorkspaceScope(actorAccountId: string, targetAccountId: string, workspaceId: string, resourceType: string, resourceId: string): Promise<boolean>;
  isApprovedPurpose(purpose: string): Promise<boolean>;
  maximumDurationMs: number | null;
  maximumRecentAuthenticationAgeMs: number | null;
}
export type InspectionResult = { allowed: true; expiresAt: string; record: InspectionRecord | null } | { allowed: false; code: "DENIED" | "AUDIT_UNAVAILABLE" };

function sanitizeInspectionRecord(record: InspectionRecord | null): InspectionRecord | null {
  if (!record) return null;
  const safe: InspectionRecord = {};
  for (const field of INSPECTION_SAFE_FIELDS) {
    if (Object.hasOwn(record, field) && !FORBIDDEN_FIELD_PATTERN.test(field)) safe[field] = record[field];
  }
  return safe;
}

/** Read-only, purpose-bound inspection. No arbitrary query or mutation handle is returned. */
export async function inspectWorkspaceReadOnly(input: InspectionAuthorization, controls: InspectionControls, repo: InspectionRepository): Promise<InspectionResult> {
  const actor = await controls.resolveAuthenticatedActor();
  const maxReason = input.maxJustificationLength ?? 1000;
  const recent = actor && controls.maximumRecentAuthenticationAgeMs && recentAuthValid(actor.lastAuthenticatedAt, input.now, controls.maximumRecentAuthenticationAgeMs);
  const privileged = actor ? await controls.verifyExistingSuperAdmin(actor.immutableAccountId) : false;
  const approvedPurpose = input.purpose.trim() ? await controls.isApprovedPurpose(input.purpose.trim()) : false;
  const inScope = actor && input.targetAccountId.trim() && input.workspaceId.trim() && input.resourceId.trim()
    ? await controls.verifyWorkspaceScope(actor.immutableAccountId, input.targetAccountId, input.workspaceId, input.resourceType, input.resourceId)
    : false;
  const valid = Boolean(privileged && inScope && recent && actor?.immutableAccountId.trim() && input.targetAccountId.trim() && input.workspaceId.trim() && input.resourceId.trim() &&
    approvedPurpose && input.justification.trim() && input.justification.length <= maxReason && input.correlationId.trim() &&
    controls.maximumDurationMs && Number.isSafeInteger(controls.maximumDurationMs) && controls.maximumDurationMs > 0 &&
    Number.isSafeInteger(input.requestedDurationMs) && input.requestedDurationMs > 0 && input.requestedDurationMs <= controls.maximumDurationMs &&
    !SENSITIVE_RESOURCE_TYPES.has(input.resourceType));
  if (!valid) return { allowed: false, code: "DENIED" };
  const expiresAt = new Date(input.now.getTime() + input.requestedDurationMs).toISOString();
  const audit = { actorAccountId: actor!.immutableAccountId, targetAccountId: input.targetAccountId, purpose: input.purpose.trim(), justification: input.justification.trim(), scope: { targetAccountId: input.targetAccountId, workspaceId: input.workspaceId, resourceType: input.resourceType, resourceId: input.resourceId }, outcome: "STARTED", correlationId: input.correlationId, at: input.now.toISOString() };
  try { await repo.recordAudit(audit); } catch { return { allowed: false, code: "AUDIT_UNAVAILABLE" }; }
  try {
    const record = await repo.readAllowlistedProjection(audit.scope);
    try { await repo.recordAudit({ ...audit, outcome: "SUCCEEDED" }); } catch { return { allowed: false, code: "AUDIT_UNAVAILABLE" }; }
    return { allowed: true, expiresAt, record: sanitizeInspectionRecord(record) };
  } catch {
    try { await repo.recordAudit({ ...audit, outcome: "READ_FAILED" }); } catch { /* fail closed already */ }
    return { allowed: false, code: "DENIED" };
  }
}

export type MediaAttribution =
  | { category: "PERSONAL_USER_MEDIA" | "ADMIN_UPLOADED_USER_MEDIA"; ownerAccountId: string; quotaBytes: 52_428_800n }
  | { category: "GLOBAL_ADMIN_MEDIA"; ownerAccountId: null; quotaBytes: 0n }
  | { category: "UNRESOLVED_OWNERSHIP"; ownerAccountId: null; quotaBytes: 0n };
export function resolveMediaAttribution(input: { uploaderAccountId: string; destinationOwnerAccountId: string | null; authorizedDestination: boolean; isGlobalAdministrativeAsset: boolean }): MediaAttribution {
  if (input.isGlobalAdministrativeAsset) return { category: "GLOBAL_ADMIN_MEDIA", ownerAccountId: null, quotaBytes: 0n };
  if (!input.destinationOwnerAccountId?.trim() || !input.uploaderAccountId.trim() || (input.uploaderAccountId !== input.destinationOwnerAccountId && !input.authorizedDestination)) return { category: "UNRESOLVED_OWNERSHIP", ownerAccountId: null, quotaBytes: 0n };
  return { category: input.uploaderAccountId === input.destinationOwnerAccountId ? "PERSONAL_USER_MEDIA" : "ADMIN_UPLOADED_USER_MEDIA", ownerAccountId: input.destinationOwnerAccountId, quotaBytes: 52_428_800n };
}
