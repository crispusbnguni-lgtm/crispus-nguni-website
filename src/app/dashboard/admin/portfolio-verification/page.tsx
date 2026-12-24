import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { CredentialReviewQueue } from "@/components/portfolio/CredentialReviewQueue";
export const dynamic = "force-dynamic";
export default async function CredentialReviewPage() {
  const user = await getCurrentUser();
  if (!user || user.role !== "SUPER_ADMIN") notFound();
  return <main className="mx-auto max-w-4xl space-y-5 px-6 py-12 text-white">
    <h1 className="text-3xl font-semibold">Credential verification</h1>
    <CredentialReviewQueue />
  </main>;
}
