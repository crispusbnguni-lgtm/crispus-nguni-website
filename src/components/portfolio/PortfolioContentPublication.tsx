"use client";
import { useCallback, useEffect, useState } from "react";

type Status = { published: boolean; contentRevision: number; contentDraftDirty: boolean };
export function PortfolioContentPublication({ adminUserId }: { adminUserId?: string | null }) {
  const endpoint = "/api/portfolio-content-publication" + (adminUserId ? "?adminUserId=" + encodeURIComponent(adminUserId) : "");
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || typeof data.contentRevision !== "number") throw new Error();
      setStatus(data); setMessage("");
    } catch { setStatus(null); setMessage("Unable to load publication status."); }
    finally { setBusy(false); }
  }, [endpoint]);
  useEffect(() => { void refresh(); }, [refresh]);
  async function publish() {
    if (!status) return;
    setBusy(true);
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: status.contentRevision }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to publish.");
      await refresh();
      setMessage("Saved content published.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to publish."); }
    finally { setBusy(false); }
  }
  return <section aria-label="Content publication" className="space-y-3 rounded-2xl border border-white/15 p-5">
    <p className="text-sm text-white/70">Section editors save private working content. Publish saved sections here when ready. Profile changes have their own publish control.</p>
    {status && <p className="text-sm">{!status.published ? "Publish your profile to make it available." : status.contentDraftDirty ? "Saved section changes are awaiting publication." : "Published sections are up to date."}</p>}
    <div className="flex flex-wrap gap-3">
      <button type="button" disabled={busy} onClick={() => void refresh()} className="rounded-lg border border-white/30 px-4 py-2">Refresh publication status</button>
      <button type="button" disabled={busy || !status?.published || !status.contentDraftDirty} onClick={() => void publish()} className="rounded-lg bg-blue-600 px-4 py-2 disabled:opacity-50">Publish saved sections</button>
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
