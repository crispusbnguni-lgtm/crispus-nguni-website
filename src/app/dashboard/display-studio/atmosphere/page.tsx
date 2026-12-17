import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { resolveWelcomePageContent } from "@/lib/welcome-page";
import { PersonalAppearanceProvider } from "@/components/appearance/PersonalAppearanceProvider";
import { DashboardAtmosphereStudio } from "@/components/personalization/ContextualGreeting";
import { accountPersonalizationLocales } from "@/lib/personalization-locale-server";

export default async function DashboardAtmospherePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const locales = await accountPersonalizationLocales(user.id);
  const [workspace, studio] = await Promise.all([
    prisma.personalWorkspace.findUnique({ where: { userId: user.id }, select: { timezone: true } }).catch(() => null),
    prisma.welcomePageSettings.findUnique({ where: { key: "main" }, select: { content: true } })
      .then(settings => resolveWelcomePageContent(settings?.content, false).contextualGreetings).catch(() => undefined),
  ]);
  return <main className="min-h-screen px-4 py-8 md:px-8"><div className="mx-auto max-w-3xl space-y-5">
    <Link href="/dashboard/display-studio" className="text-sm underline underline-offset-4">Back to Display Studio</Link>
    <h1 className="text-2xl font-semibold">Display Studio</h1>
    <PersonalAppearanceProvider accountId={user.id} scope="dashboard">
      <DashboardAtmosphereStudio accountId={user.id} savedTimezone={workspace?.timezone} studio={studio} initialLocale={locales.locale} browserLocale={locales.browserLocale} />
    </PersonalAppearanceProvider>
  </div></main>;
}
