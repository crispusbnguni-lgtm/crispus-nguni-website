import { AcademicGradesTracker } from "@/components/workspace/AcademicGradesTracker";
import { AcademicAppearanceProvider } from "@/components/appearance/AcademicAppearanceProvider";
import { requireUser } from "@/lib/authorization";

export const dynamic = "force-dynamic";

export default async function AcademicGradesPage() {
  const user = await requireUser();
  return <AcademicAppearanceProvider accountId={user.id}><AcademicGradesTracker /></AcademicAppearanceProvider>;
}
