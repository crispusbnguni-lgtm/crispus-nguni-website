/**
 * Inactive, additive governance contracts. These types are not connected to
 * authentication or permission enforcement until an Owner designation and
 * scoped-permission policy are approved and persisted.
 */
export const GOVERNANCE_LEVELS = ["OWNER", "SUPER_ADMIN", "SCOPED_ADMIN", "USER"] as const;
export type GovernanceLevel = (typeof GOVERNANCE_LEVELS)[number];

export type OwnerDesignationState = "PENDING" | "ACTIVE" | "SUSPENDED";
export type OwnerDesignation = {
  userId: string;
  state: OwnerDesignationState;
};

export type ScopedAdminGrant = {
  subjectUserId: string;
  permission: string;
  scopeType: string;
  scopeId: string;
  revokedAt: Date | null;
  expiresAt: Date | null;
};

/** The designation must come from trusted server-side storage, never a request. */
export function matchesActiveOwnerDesignation(
  authenticatedUserId: string,
  designation: OwnerDesignation | null,
): boolean {
  return Boolean(
    designation &&
    designation.state === "ACTIVE" &&
    designation.userId === authenticatedUserId,
  );
}

/** Exact scope only; wildcard/global grants are deliberately not supported. */
export function scopedGrantAllows(
  authenticatedUserId: string,
  grant: ScopedAdminGrant | null,
  permission: string,
  resource: { type: string; id: string },
  now = new Date(),
): boolean {
  return Boolean(
    grant &&
    grant.subjectUserId === authenticatedUserId &&
    grant.permission === permission &&
    grant.scopeType === resource.type &&
    grant.scopeId === resource.id &&
    grant.scopeId.length > 0 &&
    grant.revokedAt === null &&
    (grant.expiresAt === null || grant.expiresAt.getTime() > now.getTime()),
  );
}
