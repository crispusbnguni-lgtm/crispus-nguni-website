/** Pure, inactive state model for durable media operation persistence. */
export const MEDIA_OPERATION_STATES = [
  "UPLOAD_INITIATED",
  "UPLOAD_OUTCOME_UNKNOWN",
  "OBJECT_UPLOADED",
  "METADATA_COMMIT_PENDING",
  "METADATA_COMMIT_UNKNOWN",
  "METADATA_COMMITTED",
  "OLD_OBJECT_CLEANUP_PENDING",
  "CLEANUP_ATTEMPTED",
  "CLEANUP_OUTCOME_UNKNOWN",
  "CLEANUP_COMPLETED",
  "RECONCILIATION_REQUIRED",
  "DEFINITIVE_FAILURE",
] as const;

export type MediaOperationState = (typeof MEDIA_OPERATION_STATES)[number];

export type MediaOperationEvent =
  | "UPLOAD_CONFIRMED"
  | "UPLOAD_UNCERTAIN"
  | "UPLOAD_ABSENT_CONFIRMED"
  | "METADATA_COMMIT_STARTED"
  | "METADATA_COMMIT_CONFIRMED"
  | "METADATA_COMMIT_UNCERTAIN"
  | "METADATA_COMMIT_REJECTED"
  | "OLD_OBJECT_CLEANUP_REQUIRED"
  | "CLEANUP_NOT_REQUIRED"
  | "CLEANUP_STARTED"
  | "CLEANUP_CONFIRMED"
  | "CLEANUP_UNCERTAIN"
  | "CLEANUP_RETRY_REQUIRED"
  | "RECONCILIATION_REQUIRED"
  | "RECONCILIATION_CONFIRMED_COMMITTED"
  | "RECONCILIATION_CONFIRMED_ABSENT";

export type MediaOperation = {
  operationId: string;
  accountId: string;
  assetId: string;
  candidateObjectKey: string;
  previousObjectKey: string | null;
  state: MediaOperationState;
  version: number;
};

const TRANSITIONS: Readonly<Record<MediaOperationState, readonly MediaOperationEvent[]>> = {
  UPLOAD_INITIATED: ["UPLOAD_CONFIRMED", "UPLOAD_UNCERTAIN", "UPLOAD_ABSENT_CONFIRMED"],
  UPLOAD_OUTCOME_UNKNOWN: ["UPLOAD_CONFIRMED", "UPLOAD_ABSENT_CONFIRMED", "RECONCILIATION_REQUIRED"],
  OBJECT_UPLOADED: ["METADATA_COMMIT_STARTED"],
  METADATA_COMMIT_PENDING: ["METADATA_COMMIT_CONFIRMED", "METADATA_COMMIT_UNCERTAIN", "METADATA_COMMIT_REJECTED"],
  METADATA_COMMIT_UNKNOWN: ["RECONCILIATION_REQUIRED", "RECONCILIATION_CONFIRMED_COMMITTED", "RECONCILIATION_CONFIRMED_ABSENT"],
  METADATA_COMMITTED: ["OLD_OBJECT_CLEANUP_REQUIRED", "CLEANUP_NOT_REQUIRED"],
  OLD_OBJECT_CLEANUP_PENDING: ["CLEANUP_STARTED", "CLEANUP_CONFIRMED"],
  CLEANUP_ATTEMPTED: ["CLEANUP_CONFIRMED", "CLEANUP_UNCERTAIN", "CLEANUP_RETRY_REQUIRED"],
  CLEANUP_OUTCOME_UNKNOWN: ["RECONCILIATION_REQUIRED", "CLEANUP_CONFIRMED", "CLEANUP_RETRY_REQUIRED"],
  CLEANUP_COMPLETED: [],
  RECONCILIATION_REQUIRED: ["RECONCILIATION_CONFIRMED_COMMITTED", "RECONCILIATION_CONFIRMED_ABSENT", "CLEANUP_CONFIRMED", "CLEANUP_RETRY_REQUIRED"],
  DEFINITIVE_FAILURE: [],
};

const NEXT: Readonly<Partial<Record<MediaOperationEvent, MediaOperationState>>> = {
  UPLOAD_CONFIRMED: "OBJECT_UPLOADED",
  UPLOAD_UNCERTAIN: "UPLOAD_OUTCOME_UNKNOWN",
  UPLOAD_ABSENT_CONFIRMED: "DEFINITIVE_FAILURE",
  METADATA_COMMIT_STARTED: "METADATA_COMMIT_PENDING",
  METADATA_COMMIT_CONFIRMED: "METADATA_COMMITTED",
  METADATA_COMMIT_UNCERTAIN: "METADATA_COMMIT_UNKNOWN",
  METADATA_COMMIT_REJECTED: "DEFINITIVE_FAILURE",
  OLD_OBJECT_CLEANUP_REQUIRED: "OLD_OBJECT_CLEANUP_PENDING",
  CLEANUP_NOT_REQUIRED: "CLEANUP_COMPLETED",
  CLEANUP_STARTED: "CLEANUP_ATTEMPTED",
  CLEANUP_CONFIRMED: "CLEANUP_COMPLETED",
  CLEANUP_UNCERTAIN: "CLEANUP_OUTCOME_UNKNOWN",
  CLEANUP_RETRY_REQUIRED: "OLD_OBJECT_CLEANUP_PENDING",
  RECONCILIATION_REQUIRED: "RECONCILIATION_REQUIRED",
  RECONCILIATION_CONFIRMED_COMMITTED: "METADATA_COMMITTED",
  RECONCILIATION_CONFIRMED_ABSENT: "DEFINITIVE_FAILURE",
};

export function transitionMediaOperation(operation: MediaOperation, event: MediaOperationEvent): MediaOperation {
  if (!operation.operationId.trim() || !operation.accountId.trim() || !operation.assetId.trim() || !operation.candidateObjectKey.trim()) {
    throw new Error("Media operation identity fields must be non-empty.");
  }
  if (!Number.isSafeInteger(operation.version) || operation.version < 0) throw new Error("Media operation version is invalid.");
  if (!TRANSITIONS[operation.state].includes(event)) throw new Error(`Invalid media operation transition: ${operation.state} -> ${event}.`);
  return { ...operation, state: NEXT[event]!, version: operation.version + 1 };
}

export function isAllowedMediaOperationStateTransition(current: string, next: string): boolean {
  if (!Object.hasOwn(TRANSITIONS, current)) return false;
  return TRANSITIONS[current as MediaOperationState].some((event) => NEXT[event] === next);
}

export type MediaReferenceStatus = "ACTIVE_REFERENCE" | "SHARED_REFERENCE" | "UNREFERENCED" | "UNKNOWN";
export type MediaDeletionState = "METADATA_DELETE_PENDING" | "STORAGE_CLEANUP_PENDING" | "DEFINITIVE_DELETION_COMPLETE";
export type MediaDeletionDecision = "REFUSE_DELETE" | "DELETE_METADATA_ONLY" | "CLEANUP_STORAGE" | "REQUIRE_RECONCILIATION" | "DELETION_COMPLETE";

export const MEDIA_DELETION_STATES = [
  "METADATA_DELETE_PENDING",
  "METADATA_DELETE_UNKNOWN",
  "STORAGE_CLEANUP_PENDING",
  "STORAGE_CLEANUP_ATTEMPTED",
  "CLEANUP_OUTCOME_UNKNOWN",
  "RECONCILIATION_REQUIRED",
  "DELETION_BLOCKED_REFERENCE",
  "DEFINITIVE_DELETION_COMPLETE",
  "DEFINITIVE_FAILURE",
] as const;
export type MediaDeletionOperationState = (typeof MEDIA_DELETION_STATES)[number];
export type MediaDeletionEvent = "REFERENCES_CONFIRMED_CLEAR" | "REFERENCES_FOUND" | "METADATA_DELETE_CONFIRMED" | "METADATA_DELETE_UNKNOWN" | "METADATA_DELETE_REJECTED" | "STORAGE_CLEANUP_STARTED" | "STORAGE_CLEANUP_CONFIRMED" | "STORAGE_CLEANUP_UNKNOWN" | "STORAGE_CLEANUP_RETRY_REQUIRED" | "RECONCILIATION_REQUIRED" | "RECONCILIATION_CONFIRMED_DELETED" | "RECONCILIATION_CONFIRMED_PRESENT";
const DELETION_TRANSITIONS: Readonly<Record<MediaDeletionOperationState, readonly MediaDeletionEvent[]>> = {
  METADATA_DELETE_PENDING: ["REFERENCES_CONFIRMED_CLEAR", "REFERENCES_FOUND", "METADATA_DELETE_CONFIRMED", "METADATA_DELETE_UNKNOWN", "METADATA_DELETE_REJECTED"],
  METADATA_DELETE_UNKNOWN: ["RECONCILIATION_REQUIRED", "RECONCILIATION_CONFIRMED_DELETED", "RECONCILIATION_CONFIRMED_PRESENT"],
  STORAGE_CLEANUP_PENDING: ["STORAGE_CLEANUP_STARTED", "STORAGE_CLEANUP_CONFIRMED"],
  STORAGE_CLEANUP_ATTEMPTED: ["STORAGE_CLEANUP_CONFIRMED", "STORAGE_CLEANUP_UNKNOWN", "STORAGE_CLEANUP_RETRY_REQUIRED"],
  CLEANUP_OUTCOME_UNKNOWN: ["RECONCILIATION_REQUIRED", "STORAGE_CLEANUP_CONFIRMED", "STORAGE_CLEANUP_RETRY_REQUIRED"],
  RECONCILIATION_REQUIRED: ["RECONCILIATION_CONFIRMED_DELETED", "RECONCILIATION_CONFIRMED_PRESENT", "STORAGE_CLEANUP_CONFIRMED", "STORAGE_CLEANUP_RETRY_REQUIRED"],
  DELETION_BLOCKED_REFERENCE: ["REFERENCES_CONFIRMED_CLEAR"],
  DEFINITIVE_DELETION_COMPLETE: [],
  DEFINITIVE_FAILURE: [],
};
const DELETION_NEXT: Readonly<Partial<Record<MediaDeletionEvent, MediaDeletionOperationState>>> = {
  REFERENCES_CONFIRMED_CLEAR: "METADATA_DELETE_PENDING",
  REFERENCES_FOUND: "DELETION_BLOCKED_REFERENCE",
  METADATA_DELETE_CONFIRMED: "STORAGE_CLEANUP_PENDING",
  METADATA_DELETE_UNKNOWN: "METADATA_DELETE_UNKNOWN",
  METADATA_DELETE_REJECTED: "DEFINITIVE_FAILURE",
  STORAGE_CLEANUP_STARTED: "STORAGE_CLEANUP_ATTEMPTED",
  STORAGE_CLEANUP_CONFIRMED: "DEFINITIVE_DELETION_COMPLETE",
  STORAGE_CLEANUP_UNKNOWN: "CLEANUP_OUTCOME_UNKNOWN",
  STORAGE_CLEANUP_RETRY_REQUIRED: "STORAGE_CLEANUP_PENDING",
  RECONCILIATION_REQUIRED: "RECONCILIATION_REQUIRED",
  RECONCILIATION_CONFIRMED_DELETED: "STORAGE_CLEANUP_PENDING",
  RECONCILIATION_CONFIRMED_PRESENT: "METADATA_DELETE_PENDING",
};

export function transitionMediaDeletion(state: MediaDeletionOperationState, event: MediaDeletionEvent): MediaDeletionOperationState {
  if (!DELETION_TRANSITIONS[state].includes(event)) throw new Error(`Invalid media deletion transition: ${state} -> ${event}.`);
  return DELETION_NEXT[event]!;
}

export function isAllowedMediaDeletionStateTransition(current: string, next: string): boolean {
  if (!Object.hasOwn(DELETION_TRANSITIONS, current)) return false;
  return DELETION_TRANSITIONS[current as MediaDeletionOperationState].some((event) => DELETION_NEXT[event] === next);
}

export function isMediaOperationTerminal(state: string, result: "SUCCEEDED" | "FAILED"): boolean {
  return result === "SUCCEEDED"
    ? state === "CLEANUP_COMPLETED" || state === "DEFINITIVE_DELETION_COMPLETE"
    : state === "DEFINITIVE_FAILURE";
}

/** Unknown reference state always preserves the object. */
export function decideMediaDeletion(reference: MediaReferenceStatus, state: MediaDeletionState): MediaDeletionDecision {
  if (state === "DEFINITIVE_DELETION_COMPLETE") return "DELETION_COMPLETE";
  if (reference === "UNKNOWN") return "REQUIRE_RECONCILIATION";
  if (reference === "ACTIVE_REFERENCE" || reference === "SHARED_REFERENCE") return "REFUSE_DELETE";
  if (state === "METADATA_DELETE_PENDING") return "DELETE_METADATA_ONLY";
  return "CLEANUP_STORAGE";
}

export type MediaLifecyclePersistence<Operation, Evidence> = {
  createOperation(operation: Operation): Promise<Operation>;
  findByOperationId(operationId: string): Promise<Operation | null>;
  transitionIfVersion(operationId: string, expectedVersion: number, nextState: MediaOperationState | MediaDeletionOperationState): Promise<boolean>;
  recordAttempt(operationId: string, phase: "UPLOAD" | "METADATA" | "CLEANUP", outcome: "STARTED" | "SUCCEEDED" | "FAILED" | "UNKNOWN"): Promise<void>;
  reserveCleanup(operationId: string, objectKey: string): Promise<boolean>;
  recordReconciliationEvidence(operationId: string, evidence: Evidence): Promise<void>;
  completeOperation(operationId: string, result: "SUCCEEDED" | "FAILED"): Promise<void>;
};
