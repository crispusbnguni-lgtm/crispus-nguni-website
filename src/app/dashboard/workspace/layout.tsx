import { PersonalAppearanceProvider } from "@/components/appearance/PersonalAppearanceProvider";
import { requireUser } from "@/lib/authorization";

export default async function PersonalWorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await requireUser();
  return (
    <PersonalAppearanceProvider accountId={user.id} scope="dashboard">
      {children}
    </PersonalAppearanceProvider>
  );
}
