
import { DashboardTopNav } from "@/components/dashboard/DashboardTopNav";
import { getCurrentUser } from "@/lib/auth";
import { PersonalAppearanceProvider } from "@/components/appearance/PersonalAppearanceProvider";
import { DashboardAtmosphere } from "@/components/appearance/DashboardAtmosphere";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();

  const dashboardBackground =
    user?.portfolioSite?.dashboardBackground || "#05070D";

  const isImage = /^https?:\/\//i.test(dashboardBackground);

  const dashboard = (
    <div
      className="relative isolate min-h-screen overflow-clip bg-[#05070D] text-white"
      style={{
        backgroundColor: isImage ? "#05070D" : dashboardBackground,
        ...(isImage
          ? {
              backgroundImage: `url("${dashboardBackground}")`,
              backgroundSize: "cover",
              backgroundPosition: "center",
              backgroundAttachment: "fixed",
            }
          : {}),
      }}
    >
      <DashboardAtmosphere imageBackground={isImage} />

      {/* Shared dashboard navigation */}
      <div className="relative z-50">
        <DashboardTopNav />
      </div>

      {/* Dashboard content */}
      <main className="relative z-0 min-h-[calc(100vh-5rem)]">
        {children}
      </main>
    </div>
  );
  return user ? <PersonalAppearanceProvider accountId={user.id} scope="dashboard">{dashboard}</PersonalAppearanceProvider> : dashboard;
}
