import { validateAppearanceConfiguration, type AppearanceConfigurationV2 } from "../product/appearance-contract.ts";

export type PortfolioAppearanceSnapshotV1 = { contractVersion: 1; sourcePreferenceRevision: number | null; appearance: AppearanceConfigurationV2 };
export type PublicationValidation = { ok: true; value: PortfolioAppearanceSnapshotV1 } | { ok: false; issues: string[] };
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

export function validatePublishedAppearanceSnapshot(input: unknown): PublicationValidation {
  if (!isRecord(input)) return { ok: false, issues: ["PUBLIC_APPEARANCE_OBJECT_REQUIRED"] };
  const issues: string[] = [];
  if (Object.keys(input).some((key) => !["contractVersion", "sourcePreferenceRevision", "appearance"].includes(key))) issues.push("PUBLIC_APPEARANCE_PRIVATE_OR_UNKNOWN_FIELD");
  if (input.contractVersion !== 1) issues.push("PUBLIC_APPEARANCE_VERSION_UNSUPPORTED");
  if (input.sourcePreferenceRevision !== null && (!Number.isSafeInteger(input.sourcePreferenceRevision) || (input.sourcePreferenceRevision as number) < 0)) issues.push("PUBLIC_APPEARANCE_REVISION_INVALID");
  const checked = validateAppearanceConfiguration(input.appearance);
  if (!checked.ok || !checked.value) issues.push("PUBLIC_APPEARANCE_CONFIGURATION_INVALID");
  if (issues.length) return { ok: false, issues };
  const appearance = { ...checked.value!, scope: "public" as const };
  return { ok: true, value: { contractVersion: 1, sourcePreferenceRevision: input.sourcePreferenceRevision as number | null, appearance } };
}
