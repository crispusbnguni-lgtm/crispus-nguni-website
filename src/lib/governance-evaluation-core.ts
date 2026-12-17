/** Proposed Owner-aware policy helpers. Inactive until a persisted Owner policy is approved. */
import type { AdminPermission } from "./admin-permissions.ts";
import type { ScopedAdminGrant } from "./governance-foundation.ts";

export type AuthorityResolution =
  | { level: "OWNER"; provenance: "TRUSTED_OWNER_DESIGNATION" }
  | { level: "SUPER_ADMIN"; provenance: "EXISTING_ROLE" }
  | { level: "SCOPED_ADMIN"; provenance: "ACTIVE_EXACT_SCOPE_GRANT" }
  | { level: "USER"; provenance: "DEFAULT_USER_ROLE" }
  | { level: "DENIED"; provenance: "INVALID_OR_UNTRUSTED_PRINCIPAL" };

export type GovernancePrincipal = { userId: string; role: unknown };
export type TrustedOwner = { userId: string; state: "ACTIVE" | "PENDING" | "SUSPENDED" } | null;

export function resolveGovernanceAuthority(principal: GovernancePrincipal | null, owner: TrustedOwner): AuthorityResolution {
  if (!principal || !principal.userId.trim()) return { level: "DENIED", provenance: "INVALID_OR_UNTRUSTED_PRINCIPAL" };
  if (owner?.state === "ACTIVE" && owner.userId === principal.userId) return { level: "OWNER", provenance: "TRUSTED_OWNER_DESIGNATION" };
  if (principal.role === "SUPER_ADMIN") return { level: "SUPER_ADMIN", provenance: "EXISTING_ROLE" };
  if (principal.role === "USER") return { level: "USER", provenance: "DEFAULT_USER_ROLE" };
  return { level: "DENIED", provenance: "INVALID_OR_UNTRUSTED_PRINCIPAL" };
}

export function ownerOnlyOperationAllowed(authority: AuthorityResolution, operation: string): boolean {
  return Boolean(operation.trim()) && authority.level === "OWNER";
}

export const SCOPED_GRANT_EXCLUSIONS = [
  "OWNER_IDENTITY", "SUPER_ADMIN_ROLE", "ROLE_ASSIGN", "ROLE_REVOKE", "AUTHENTICATION", "MFA_CONFIGURATION", "SECURITY_VAULT",
] as const;

export type GrantEvaluation = { allowed: boolean; reason: "EXACT_SCOPE_ALLOWED" | "OWNER_ONLY_EXCLUDED" | "PERMISSION_NOT_APPROVED_FOR_DELEGATION" | "GRANT_INVALID_OR_EXPIRED"; provenance: "SCOPED_GRANT" | "OWNER_POLICY" };

/** No permission is delegable unless the Owner policy explicitly supplies it. */
export function evaluateScopedGrant(input: {
  principalUserId: string;
  grant: (ScopedAdminGrant & { grantedByUserId?: string }) | null;
  permission: AdminPermission;
  resource: { type: string; id: string };
  delegablePermissions: ReadonlySet<AdminPermission>;
  now?: Date;
}): GrantEvaluation {
  const excluded = (SCOPED_GRANT_EXCLUSIONS as readonly string[]).includes(input.resource.type) || (SCOPED_GRANT_EXCLUSIONS as readonly string[]).includes(input.permission);
  if (excluded) return { allowed: false, reason: "OWNER_ONLY_EXCLUDED", provenance: "OWNER_POLICY" };
  if (!input.delegablePermissions.has(input.permission)) return { allowed: false, reason: "PERMISSION_NOT_APPROVED_FOR_DELEGATION", provenance: "OWNER_POLICY" };
  const now = input.now ?? new Date();
  const grant = input.grant;
  const valid = Boolean(grant && input.principalUserId && grant.subjectUserId === input.principalUserId && grant.permission === input.permission && grant.scopeType === input.resource.type && grant.scopeId === input.resource.id && grant.scopeId.length > 0 && grant.revokedAt === null && (grant.expiresAt === null || grant.expiresAt.getTime() > now.getTime()));
  return valid
    ? { allowed: true, reason: "EXACT_SCOPE_ALLOWED", provenance: "SCOPED_GRANT" }
    : { allowed: false, reason: "GRANT_INVALID_OR_EXPIRED", provenance: "SCOPED_GRANT" };
}

export type GrantLifecycle = { revokedAt: Date | null; expiresAt: Date | null };
export function revokeScopedGrant<T extends GrantLifecycle>(grant: T, at: Date): T {
  if (!Number.isFinite(at.getTime())) throw new Error("Revocation timestamp is invalid.");
  return grant.revokedAt ? grant : { ...grant, revokedAt: at };
}
export function revokeScopedGrantByOwner<T extends GrantLifecycle>(grant: T, authority: AuthorityResolution, at: Date): T | null {
  return authority.level === "OWNER" ? revokeScopedGrant(grant, at) : null;
}
export function scopedGrantStatus(grant: GrantLifecycle, now = new Date()): "REVOKED" | "EXPIRED" | "ACTIVE" {
  if (grant.revokedAt) return "REVOKED";
  if (grant.expiresAt && grant.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return "ACTIVE";
}

export type ProposedScopedGrant = ScopedAdminGrant & {
  id: string;
  grantedByUserId: string;
  reasonCode: string;
  createdAt: Date;
};

/** Produces a draft only. Persistence and enforcement remain inactive. */
export function createScopedGrantDraft(input: {
  id: string;
  authority: AuthorityResolution;
  grantedByUserId: string;
  subjectUserId: string;
  permission: AdminPermission;
  scopeType: string;
  scopeId: string;
  reasonCode: string;
  expiresAt: Date;
  delegablePermissions: ReadonlySet<AdminPermission>;
  now?: Date;
}): ProposedScopedGrant | null {
  const now = input.now ?? new Date();
  if (input.authority.level !== "OWNER" || !input.delegablePermissions.has(input.permission) || (SCOPED_GRANT_EXCLUSIONS as readonly string[]).includes(input.permission)) return null;
  if (![input.id, input.grantedByUserId, input.subjectUserId, input.scopeType, input.scopeId, input.reasonCode].every((v) => v.trim())) return null;
  if (input.grantedByUserId === input.subjectUserId || input.scopeId === "*" || !Number.isFinite(input.expiresAt.getTime()) || input.expiresAt.getTime() <= now.getTime()) return null;
  return {
    id: input.id,
    grantedByUserId: input.grantedByUserId,
    subjectUserId: input.subjectUserId,
    permission: input.permission,
    scopeType: input.scopeType,
    scopeId: input.scopeId,
    reasonCode: input.reasonCode,
    revokedAt: null,
    expiresAt: input.expiresAt,
    createdAt: now,
  };
}

export function createGovernanceAuditEvent(input: { actorUserId: string; targetUserId: string | null; action: string; outcome: "SUCCEEDED" | "DENIED" | "FAILED"; reasonCode: string; correlationId: string; occurredAt: Date }) {
  if (![input.actorUserId, input.action, input.reasonCode, input.correlationId].every((value) => value.trim()) || !Number.isFinite(input.occurredAt.getTime())) throw new Error("Governance audit identity is invalid.");
  return { actorUserId: input.actorUserId, targetUserId: input.targetUserId, action: input.action, outcome: input.outcome, reasonCode: input.reasonCode, correlationId: input.correlationId, occurredAt: input.occurredAt.toISOString() } as const;
}
