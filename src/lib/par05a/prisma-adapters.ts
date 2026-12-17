import { createHash, randomUUID } from "node:crypto";
import { validateGrantDraft, type GrantPolicy, type OwnerGovernancePersistence, type OwnerGovernanceTransaction, type OwnerRecord, type ScopedGrant } from "./governance-services.ts";
import type { AppearancePreference, AppearancePreferenceRepository, AppearanceScope, PortfolioPersistence, PortfolioPersistenceTransaction, PortfolioDraft, PortfolioSnapshot, PortfolioRevision } from "./portfolio-persistence-services.ts";
import { isAllowedMediaDeletionStateTransition, isAllowedMediaOperationStateTransition, isMediaOperationTerminal, MEDIA_DELETION_STATES, type MediaDeletionOperationState, type MediaLifecyclePersistence, type MediaOperationState } from "../media-lifecycle-core.ts";
import type { DurableMediaOperationInput, MediaQuotaPersistence, MediaQuotaTransaction } from "./media-persistence-services.ts";

/** Structural client contracts keep PAR-05A adapters ungenerated and disconnected until schema activation. */
type Delegate = {
  findMany(args: unknown): Promise<unknown[]>; findUnique(args: unknown): Promise<unknown | null>; findFirst(args: unknown): Promise<unknown | null>;
  create(args: unknown): Promise<unknown>; updateMany(args: unknown): Promise<{ count: number }>; deleteMany(args: unknown): Promise<{ count: number }>;
};
type InteractivePrisma<T> = { $transaction<R>(work: (tx: T) => Promise<R>, options: { isolationLevel: "Serializable" }): Promise<R> };

export type GovernancePrismaTransactionClient = {
  $queryRawUnsafe<T = unknown>(sql: string, ...parameters: unknown[]): Promise<T>;
  user: Delegate; ownerDesignation: Delegate; ownerBootstrapReplayToken: Delegate; scopedAdminGrant: Delegate; auditLog: Delegate;
};
export type GovernancePrismaClient = InteractivePrisma<GovernancePrismaTransactionClient>;

export class PrismaOwnerGovernancePersistence implements OwnerGovernancePersistence {
  private readonly prisma: GovernancePrismaClient;
  constructor(prisma: GovernancePrismaClient) { this.prisma = prisma; }
  transaction<T>(work: (tx: OwnerGovernanceTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (db) => work({
      listOwnerRecords: async () => (await db.ownerDesignation.findMany({})).map((raw) => {
        const row = raw as { id: string | number; userId: string; appointedByUserId: string | null; auditReference: string | null; state: OwnerRecord["state"]; version: number };
        return { id: String(row.id), immutableAccountId: row.userId, appointedByAccountId: row.appointedByUserId, auditReference: row.auditReference, state: row.state, version: row.version };
      }),
      accountExists: async (id) => Boolean(await db.user.findUnique({ where: { id }, select: { id: true } })),
      consumeBootstrapReplayToken: async (token, actor) => {
        const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
        try { await db.ownerBootstrapReplayToken.create({ data: { tokenHash, actorUserId: actor } }); return true; }
        catch (error) { if ((error as { code?: string })?.code === "P2002") return false; throw error; }
      },
      insertOwnerDesignation: async (owner) => {
        await db.ownerDesignation.create({ data: { id: 1, userId: owner.immutableAccountId, appointedByUserId: owner.appointedByAccountId, auditReference: owner.auditReference, state: owner.state, version: owner.version } });
      },
      recordAuditEvent: async (event) => {
        const eventId = randomUUID();
        await db.auditLog.create({ data: { eventId, actorUserId: event.actorAccountId === "unknown" ? null : event.actorAccountId, action: event.action, targetType: "OwnerDesignation", targetId: event.targetAccountId, metadata: { outcome: event.outcome, occurredAt: event.at, authorityReference: event.authorityReference ?? null } } });
        return eventId;
      },
    }), { isolationLevel: "Serializable" });
  }
}

export class PrismaScopedGrantRepository {
  private readonly prisma: GovernancePrismaClient;
  private readonly policy: GrantPolicy;
  private readonly clock: () => Date;
  constructor(prisma: GovernancePrismaClient, policy: GrantPolicy, clock: () => Date = () => new Date()) { this.prisma = prisma; this.policy = policy; this.clock = clock; }
  async create(grant: ScopedGrant & { reasonCode: string }): Promise<ScopedGrant | null> {
    const valid = validateGrantDraft({ id: grant.id, subjectAccountId: grant.subjectAccountId, permission: grant.permission, resourceType: grant.resourceType, resourceId: grant.resourceId, grantedByAccountId: grant.grantedByAccountId, createdAt: grant.createdAt, effectiveAt: grant.effectiveAt, expiresAt: grant.expiresAt, auditReference: grant.auditReference, actorLevel: "OWNER", policy: this.policy, now: this.clock() });
    if (!valid || !grant.reasonCode.trim() || grant.revokedAt !== null || grant.version !== 1) return null;
    try {
      const row = await this.prisma.$transaction(async (db) => {
      const owner = await db.ownerDesignation.findFirst({ where: { id: 1, userId: grant.grantedByAccountId, state: "ACTIVE" }, select: { id: true } });
        if (!owner) return null;
        const eventId = randomUUID();
        await db.auditLog.create({ data: { eventId, actorUserId: grant.grantedByAccountId, action: "SCOPED_ADMIN_GRANT_CREATED", targetType: "ScopedAdminGrant", targetId: grant.id, metadata: { permission: grant.permission, scopeType: grant.resourceType, scopeId: grant.resourceId, expiresAt: grant.expiresAt.toISOString(), reasonCode: grant.reasonCode } } });
        return db.scopedAdminGrant.create({ data: {
          id: grant.id, subjectUserId: grant.subjectAccountId, grantedByUserId: grant.grantedByAccountId,
          permission: grant.permission, scopeType: grant.resourceType, scopeId: grant.resourceId,
          reasonCode: grant.reasonCode, createdAt: grant.createdAt, effectiveAt: grant.effectiveAt,
          expiresAt: grant.expiresAt, revokedAt: null, revokedByUserId: null, revokedAuditReference: null, version: 1, auditReference: eventId,
        } });
      }, { isolationLevel: "Serializable" });
      if (!row) return null;
      return this.decode(row);
    } catch (error) { if ((error as { code?: string })?.code === "P2002") return null; throw error; }
  }
  async findActive(subjectAccountId: string, permission: string, resourceType: string, resourceId: string, now: Date): Promise<ScopedGrant | null> {
    const raw = await this.prisma.$transaction((db) => db.scopedAdminGrant.findFirst({ where: { subjectUserId: subjectAccountId, permission, scopeType: resourceType, scopeId: resourceId, revokedAt: null, effectiveAt: { lte: now }, expiresAt: { gt: now } } }), { isolationLevel: "Serializable" });
    return raw ? this.decode(raw) : null;
  }
  async revoke(id: string, expectedVersion: number, actorAccountId: string, at: Date): Promise<boolean> {
    if (!id.trim() || !actorAccountId.trim() || !Number.isFinite(at.getTime())) return false;
    return this.prisma.$transaction(async (db) => {
      const owner = await db.ownerDesignation.findFirst({ where: { id: 1, userId: actorAccountId, state: "ACTIVE" }, select: { id: true } });
      if (!owner) return false;
      const row = await db.scopedAdminGrant.findUnique({ where: { id }, select: { grantedByUserId: true, subjectUserId: true, permission: true, scopeType: true, scopeId: true } }) as { grantedByUserId: string; subjectUserId: string; permission: string; scopeType: string; scopeId: string } | null;
      if (!row || row.subjectUserId === actorAccountId) return false;
      const count = (await db.scopedAdminGrant.updateMany({ where: { id, version: expectedVersion, revokedAt: null }, data: { revokedAt: at, revokedByUserId: actorAccountId, version: { increment: 1 } } })).count;
      if (count !== 1) return false;
      const eventId = randomUUID();
      await db.auditLog.create({ data: { eventId, actorUserId: actorAccountId, action: "SCOPED_ADMIN_GRANT_REVOKED", targetType: "ScopedAdminGrant", targetId: id, metadata: { permission: row.permission, scopeType: row.scopeType, scopeId: row.scopeId, subjectUserId: row.subjectUserId, grantedByUserId: row.grantedByUserId, expectedVersion } } });
      const linked = await db.scopedAdminGrant.updateMany({ where: { id, version: expectedVersion + 1, revokedByUserId: actorAccountId }, data: { revokedAuditReference: eventId } });
      return linked.count === 1;
    }, { isolationLevel: "Serializable" });
  }
  private decode(raw: unknown): ScopedGrant {
    const r = raw as { id: string; subjectUserId: string; permission: string; scopeType: string; scopeId: string; grantedByUserId: string; createdAt: Date; effectiveAt: Date; expiresAt: Date; revokedAt: Date | null; revokedByUserId?: string | null; revokedAuditReference?: string | null; version: number; auditReference: string };
    return { id: r.id, subjectAccountId: r.subjectUserId, permission: r.permission, resourceType: r.scopeType, resourceId: r.scopeId, grantedByAccountId: r.grantedByUserId, createdAt: r.createdAt, effectiveAt: r.effectiveAt, expiresAt: r.expiresAt, revokedAt: r.revokedAt, revokedByAccountId: r.revokedByUserId ?? null, revokedAuditReference: r.revokedAuditReference ?? null, version: r.version, auditReference: r.auditReference };
  }
}

export type PortfolioPrismaTransactionClient = {
  portfolioDraft: Delegate; publishedPortfolioSnapshot: Delegate; portfolioRevision: Delegate; appearancePreference: Delegate;
};
export type PortfolioPrismaClient = InteractivePrisma<PortfolioPrismaTransactionClient>;
export class PrismaPortfolioPersistence implements PortfolioPersistence {
  private readonly prisma: PortfolioPrismaClient;
  constructor(prisma: PortfolioPrismaClient) { this.prisma = prisma; }
  transaction<T>(ownerAccountId: string, work: (tx: PortfolioPersistenceTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (db) => work({
      draft: async (owner) => { const raw = await db.portfolioDraft.findUnique({ where: { ownerUserId: owner } }); return raw ? this.decodeDraft(raw) : null; },
      createDraft: async (draft) => { await db.portfolioDraft.create({ data: { id: draft.id, ownerUserId: draft.ownerAccountId, version: draft.version, document: draft.document, updatedAt: draft.updatedAt } }); },
      updateDraft: async (owner, expected, next) => (await db.portfolioDraft.updateMany({ where: { ownerUserId: owner, version: expected }, data: { document: next.document, version: next.version, updatedAt: next.updatedAt } })).count === 1,
      snapshot: async (owner) => { const raw = await db.publishedPortfolioSnapshot.findUnique({ where: { ownerUserId: owner } }); return raw ? this.decodeSnapshot(raw) : null; },
      publishedByIdempotencyKey: async (owner, key) => { const raw = await db.publishedPortfolioSnapshot.findUnique({ where: { lastPublicationKey: key } }); if (!raw) return null; const decoded = this.decodeSnapshot(raw); return decoded.ownerAccountId === owner ? decoded : null; },
      createRevision: async (revision) => { await db.portfolioRevision.create({ data: { id: revision.id, ownerUserId: revision.ownerAccountId, version: revision.version, createdAt: revision.createdAt, document: revision.document, slug: revision.slug, visibility: revision.visibility } }); },
      publish: async (owner, expected, snapshot, idempotencyKey) => {
        const data = { version: snapshot.version, slug: snapshot.slug, visibility: snapshot.visibility, document: snapshot.document, publishedAt: snapshot.publishedAt, lastPublicationKey: idempotencyKey };
        if (expected === 0) {
          try { await db.publishedPortfolioSnapshot.create({ data: { ownerUserId: owner, ...data } }); return true; }
          catch (error) { if ((error as { code?: string })?.code === "P2002") return false; throw error; }
        }
        return (await db.publishedPortfolioSnapshot.updateMany({ where: { ownerUserId: owner, version: expected }, data })).count === 1;
      },
      revisions: async (owner, limit) => (await db.portfolioRevision.findMany({ where: { ownerUserId: owner }, orderBy: { createdAt: "desc" }, take: limit })).map((raw) => this.decodeRevision(raw)),
    }), { isolationLevel: "Serializable" });
  }
  private decodeDraft(raw: unknown): PortfolioDraft {
    const r = raw as PortfolioDraft & { ownerUserId: string; document: PortfolioDraft["document"] };
    return { id: r.id, ownerAccountId: r.ownerUserId, version: r.version, document: r.document, updatedAt: r.updatedAt };
  }
  private decodeSnapshot(raw: unknown): PortfolioSnapshot {
    const r = raw as PortfolioSnapshot & { ownerUserId: string };
    return { ownerAccountId: r.ownerUserId, version: r.version, slug: r.slug, visibility: r.visibility, document: r.document, publishedAt: r.publishedAt };
  }
  private decodeRevision(raw: unknown): PortfolioRevision {
    const r = raw as PortfolioRevision & { ownerUserId: string };
    return { ...r, ownerAccountId: r.ownerUserId };
  }
}

export type AppearancePrismaClient = InteractivePrisma<{ appearancePreference: Delegate }>;
export class PrismaAppearancePreferenceRepository implements AppearancePreferenceRepository {
  private readonly prisma: AppearancePrismaClient;
  constructor(prisma: AppearancePrismaClient) { this.prisma = prisma; }
  async get(scope: AppearanceScope, ownerAccountId: string | null): Promise<AppearancePreference | null> {
    if ((scope.startsWith("PERSONAL_") && !ownerAccountId) || (scope.startsWith("GLOBAL_") && ownerAccountId !== null)) return null;
    const scopeKey = appearanceScopeKey(scope, ownerAccountId);
    const raw = await this.prisma.$transaction((db) => db.appearancePreference.findUnique({ where: { scopeKey } }), { isolationLevel: "Serializable" });
    if (!raw) return null;
    const row = raw as AppearancePreference & { ownerUserId: string | null; scope: AppearanceScope };
    return { ...row, ownerAccountId: row.ownerUserId };
  }
  async compareAndSet(scope: AppearanceScope, ownerAccountId: string | null, expectedVersion: number, next: AppearancePreference): Promise<boolean> {
    const scopeKey = appearanceScopeKey(scope, ownerAccountId);
    return this.prisma.$transaction(async (db) => {
      if (expectedVersion === 0) {
        try { await db.appearancePreference.create({ data: { scopeKey, scope, ownerUserId: ownerAccountId, presetId: next.presetId, colorMode: next.colorMode, performanceProfile: next.performanceProfile, version: next.version, updatedAt: next.updatedAt } }); return true; }
        catch (error) { if ((error as { code?: string })?.code === "P2002") return false; throw error; }
      }
      return (await db.appearancePreference.updateMany({ where: { scopeKey, version: expectedVersion }, data: { presetId: next.presetId, colorMode: next.colorMode, performanceProfile: next.performanceProfile, version: next.version, updatedAt: next.updatedAt } })).count === 1;
    }, { isolationLevel: "Serializable" });
  }
  async deleteIfVersion(scope: AppearanceScope, ownerAccountId: string, expectedVersion: number): Promise<boolean> {
    return this.prisma.$transaction(async (db) => (await db.appearancePreference.deleteMany({ where: { scopeKey: appearanceScopeKey(scope, ownerAccountId), ownerUserId: ownerAccountId, version: expectedVersion } })).count === 1, { isolationLevel: "Serializable" });
  }
}
function appearanceScopeKey(scope: AppearanceScope, ownerAccountId: string | null) {
  return `${scope}:${ownerAccountId === null ? "global" : encodeURIComponent(ownerAccountId)}`;
}

export type LifecyclePrismaTransactionClient = {
  $queryRawUnsafe<T = unknown>(sql: string, ...parameters: unknown[]): Promise<T>;
  mediaLifecycleOperation: Delegate; mediaLifecycleAttempt: Delegate; storageCleanupTask: Delegate; mediaLifecycleEvidence: Delegate;
};
export type LifecyclePrismaClient = InteractivePrisma<LifecyclePrismaTransactionClient>;
export class PrismaMediaLifecyclePersistence implements MediaLifecyclePersistence<DurableMediaOperationInput & { id: string; version: number }, { observedAt: string; evidenceType: string; referenceState?: string }> {
  private readonly prisma: LifecyclePrismaClient;
  constructor(prisma: LifecyclePrismaClient) { this.prisma = prisma; }
  async createOperation(operation: DurableMediaOperationInput & { id: string; version: number }): Promise<DurableMediaOperationInput & { id: string; version: number }> {
    try {
      const row = await this.prisma.$transaction((db) => db.mediaLifecycleOperation.create({ data: { id: operation.id, operationId: operation.operationId, ownerUserId: operation.ownerAccountId, operationType: operation.operationType, subjectType: operation.subjectType, subjectId: operation.subjectId, bucketName: operation.bucketName, candidateObjectKey: operation.candidateObjectKey, previousObjectKey: operation.previousObjectKey, state: operation.state, version: operation.version } }), { isolationLevel: "Serializable" });
      return this.decodeLifecycleOperation(row);
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002") throw error;
      const row = await this.prisma.$transaction((db) => db.mediaLifecycleOperation.findUnique({ where: { operationId: operation.operationId } }), { isolationLevel: "Serializable" });
      if (!row) throw error;
      const existing = this.decodeLifecycleOperation(row);
      if (existing.bucketName !== operation.bucketName || existing.candidateObjectKey !== operation.candidateObjectKey || existing.previousObjectKey !== operation.previousObjectKey || existing.ownerAccountId !== operation.ownerAccountId || existing.operationType !== operation.operationType || existing.subjectType !== operation.subjectType || existing.subjectId !== operation.subjectId) throw new Error("Media operation identity conflict.");
      return existing;
    }
  }
  async findByOperationId(operationId: string): Promise<(DurableMediaOperationInput & { id: string; version: number }) | null> {
    const raw = await this.prisma.$transaction((db) => db.mediaLifecycleOperation.findUnique({ where: { operationId } }), { isolationLevel: "Serializable" });
    return raw ? this.decodeLifecycleOperation(raw) : null;
  }
  async transitionIfVersion(operationId: string, expectedVersion: number, nextState: MediaOperationState | MediaDeletionOperationState): Promise<boolean> {
    return this.prisma.$transaction(async (db) => {
      const raw = await db.mediaLifecycleOperation.findUnique({ where: { operationId }, select: { state: true, version: true, operationType: true } }) as { state: string; version: number; operationType: string } | null;
      if (!raw || raw.version !== expectedVersion) return false;
      const allowed = raw.operationType === "DELETE" && MEDIA_DELETION_STATES.includes(raw.state as MediaDeletionOperationState)
        ? isAllowedMediaDeletionStateTransition(raw.state, nextState)
        : isAllowedMediaOperationStateTransition(raw.state, nextState);
      if (!allowed) return false;
      const result = await db.mediaLifecycleOperation.updateMany({ where: { operationId, version: expectedVersion }, data: { state: nextState, version: { increment: 1 } } });
      return result.count === 1;
    }, { isolationLevel: "Serializable" });
  }
  async recordAttempt(operationId: string, phase: "UPLOAD" | "METADATA" | "CLEANUP", outcome: "STARTED" | "SUCCEEDED" | "FAILED" | "UNKNOWN"): Promise<void> {
    await this.prisma.$transaction(async (db) => {
      await db.$queryRawUnsafe("SELECT 1 FROM \"MediaLifecycleOperation\" WHERE \"operationId\" = $1 FOR UPDATE", operationId);
      const rows = await db.mediaLifecycleAttempt.findMany({ where: { operationId }, select: { sequence: true } });
      const sequence = rows.reduce<number>((max, row) => Math.max(max, Number((row as { sequence: number }).sequence)), 0) + 1;
      await db.mediaLifecycleAttempt.create({ data: { operationId, sequence, phase, outcome } });
    }, { isolationLevel: "Serializable" });
  }
  async reserveCleanup(operationId: string, objectKey: string): Promise<boolean> {
    const operation = await this.findByOperationId(operationId);
    const eligibleState = operation?.operationType === "DELETE" ? operation.state === "STORAGE_CLEANUP_PENDING" : operation?.state === "OLD_OBJECT_CLEANUP_PENDING";
    if (!operation || !eligibleState || !objectKey.trim() || !operation.previousObjectKey || objectKey !== operation.previousObjectKey || objectKey === operation.candidateObjectKey) return false;
    try {
      await this.prisma.$transaction((db) => db.storageCleanupTask.create({ data: { operationId, bucketName: operation.bucketName, objectKey, state: "PENDING" } }), { isolationLevel: "Serializable" });
      return true;
    } catch (error) {
      if ((error as { code?: string })?.code !== "P2002") throw error;
      return false;
    }
  }
  async recordReconciliationEvidence(operationId: string, evidence: { observedAt: string; evidenceType: string; referenceState?: string }): Promise<void> {
    if (!Number.isFinite(Date.parse(evidence.observedAt)) || !evidence.evidenceType.trim() || /content|password|token|secret|credential/i.test(evidence.evidenceType)) throw new Error("Reconciliation evidence must be safe metadata.");
    await this.prisma.$transaction((db) => db.mediaLifecycleEvidence.create({ data: { operationId, observedAt: new Date(evidence.observedAt), evidenceType: evidence.evidenceType, referenceState: evidence.referenceState ?? null } }), { isolationLevel: "Serializable" });
  }
  async completeOperation(operationId: string, result: "SUCCEEDED" | "FAILED"): Promise<void> {
    const state = result === "FAILED" ? "DEFINITIVE_FAILURE" : "CLEANUP_COMPLETED";
    await this.prisma.$transaction(async (db) => {
      const row = await db.mediaLifecycleOperation.findUnique({ where: { operationId }, select: { version: true, state: true, operationType: true } }) as { version: number; state: string; operationType: string } | null;
      if (!row) throw new Error("Media operation was not found.");
      const terminalState = result === "SUCCEEDED" && row.operationType === "DELETE" ? "DEFINITIVE_DELETION_COMPLETE" : state;
      if (row.state === terminalState) return;
      if (!isMediaOperationTerminal(row.state, result)) throw new Error("Media operation has not reached a verified terminal state.");
      const changed = await db.mediaLifecycleOperation.updateMany({ where: { operationId, version: row.version }, data: { state: terminalState, version: { increment: 1 } } });
      if (changed.count !== 1) throw new Error("Media operation version conflict.");
    }, { isolationLevel: "Serializable" });
  }
  private decodeLifecycleOperation(raw: unknown): DurableMediaOperationInput & { id: string; version: number } {
    const r = raw as { id: string; operationId: string; ownerUserId: string | null; operationType: "UPLOAD" | "REPLACE" | "DELETE"; subjectType: string; subjectId: string; bucketName: string; candidateObjectKey: string; previousObjectKey: string | null; state: MediaOperationState | MediaDeletionOperationState; version: number };
    return { id: r.id, operationId: r.operationId, ownerAccountId: r.ownerUserId, operationType: r.operationType, subjectType: r.subjectType, subjectId: r.subjectId, bucketName: r.bucketName, candidateObjectKey: r.candidateObjectKey, previousObjectKey: r.previousObjectKey, state: r.state, version: r.version };
  }
}
