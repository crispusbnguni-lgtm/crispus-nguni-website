import { requireUser } from "@/lib/authorization";
import { WorkspaceSecurity } from "@/components/workspace/WorkspaceSecurity";
import type { MfaSettingsStatus } from "@/components/workspace/MfaSettingsCard";
import { getMfaSettingsStatus } from "@/lib/mfa-security";
import { reportAuthOperationFailure } from "@/lib/auth-diagnostics";

export const dynamic = "force-dynamic";

export default async function WorkspaceSecurityPage() {
  const user = await requireUser();
  let mfaStatus: MfaSettingsStatus | null = null;
  try {
    mfaStatus = await getMfaSettingsStatus(user.id);
  } catch (error) {
    reportAuthOperationFailure("MFA_SETTINGS_READ", error);
  }
  return <WorkspaceSecurity role={user.role} mfaStatus={mfaStatus} />;
}
