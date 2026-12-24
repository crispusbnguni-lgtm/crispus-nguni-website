"use client";
import { useCallback, useEffect, useState } from "react";
type Entry = { id: string; title: string; organization: string | null; url: string | null; portfolio: { name: string } };
export function CredentialReviewQueue() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/portfolio-credential-review", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.entries)) throw new Error();
      setEntries(data.entries);
    } catch { setMessage("Unable to load the review queue."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function review(id: string, decision: "VERIFIED" | "REJECTED") {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/portfolio-credential-review", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review", entryId: id, decision, note: notes[id] || "", checkedIssuer: checked[id] === true }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Review failed.");
      setMessage("Review recorded."); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Review failed."); }
    finally { setBusy(false); }
  }
  return <section className="space-y-4">
    <p>Check the issuer and the credential holder using the public source before recording a decision. You cannot review your own credentials.</p>
    <button type="button" disabled={busy} onClick={() => void load()} className="rounded-lg border border-white/25 px-4 py-2">Refresh queue</button>
    {message && <p role="status">{message}</p>}
    {!entries.length && <p>No pending independent reviews.</p>}
    {entries.map(entry => <article key={entry.id} className="space-y-3 rounded-xl border border-white/20 p-5">
      <h2 className="text-xl font-semibold">{entry.title}</h2><p>{entry.portfolio.name} {entry.organization && "· " + entry.organization}</p>
      {entry.url && <a className="break-all underline" href={entry.url} target="_blank" rel="noopener noreferrer">Inspect issuer source</a>}
      <label className="block">Review evidence and rationale
        <textarea className="mt-1 w-full rounded-lg border border-white/20 bg-black/20 p-3" maxLength={2000} value={notes[entry.id] || ""} onChange={event => setNotes({ ...notes, [entry.id]: event.target.value })} />
      </label>
      <label className="flex gap-2"><input type="checkbox" checked={checked[entry.id] || false} onChange={event => setChecked({ ...checked, [entry.id]: event.target.checked })} /> I checked the issuer source and holder identity.</label>
      <div className="flex gap-3">{(["VERIFIED", "REJECTED"] as const).map(decision => <button key={decision} type="button"
        disabled={busy || !checked[entry.id] || (notes[entry.id] || "").trim().length < 10}
        onClick={() => void review(entry.id, decision)} className="rounded-lg border border-white/30 px-4 py-2 disabled:opacity-40">{decision === "VERIFIED" ? "Verify" : "Reject"}</button>)}</div>
    </article>)}
  </section>;
}
