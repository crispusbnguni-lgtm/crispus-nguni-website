"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MediaUploadField } from "@/components/dashboard/MediaUploadField";
import { PORTFOLIO_ENTRY_KINDS, PORTFOLIO_ENTRY_LABELS, type PortfolioEntryKind } from "@/lib/portfolio-entry-contract";

type Entry = {
  id: string;
  kind: PortfolioEntryKind;
  title: string;
  organization: string | null;
  description: string | null;
  date: string | null;
  url: string | null;
  imageUrl: string | null;
  altText: string | null;
  projectId: string | null;
  visible: boolean;
  sortOrder: number;
  verificationStatus: string;
};
type Project = { id: string; title: string };
type Form = Omit<Entry, "verificationStatus" | "id" | "organization" | "description" | "date" | "url" | "imageUrl" | "altText" | "projectId"> & {
  id?: string; organization: string; description: string; date: string; url: string;
  imageUrl: string; altText: string; projectId: string;
};
const empty = (kind: PortfolioEntryKind): Form => ({
  kind, title: "", organization: "", description: "", date: "", url: "",
  imageUrl: "", altText: "", projectId: "", visible: false, sortOrder: 0,
});

export function PortfolioAdditionalContentManager({ adminUserId = "" }: { adminUserId?: string | null }) {
  const endpoint = adminUserId ? "/api/portfolio-entries?adminUserId=" + encodeURIComponent(adminUserId) : "/api/portfolio-entries";
  const [entries, setEntries] = useState<Entry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [form, setForm] = useState<Form>(empty("CERTIFICATION"));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to load content.");
      setEntries(data.entries ?? []);
      setProjects(data.projects ?? []);
    } catch {
      setFailed(true);
      setMessage("Unable to load portfolio content. Please retry.");
    } finally { setLoading(false); }
  }, [endpoint]);

  useEffect(() => { void load(); }, [load]);

  async function mutate(method: "POST" | "PUT" | "DELETE", body: unknown) {
    setBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const response = await fetch(endpoint, {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to save content.");
      setForm(empty(form.kind));
      setMessage(method === "DELETE" ? "Content deleted." : "Content saved.");
      await load();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "Unable to connect.");
    } finally { setBusy(false); }
  }

  function edit(entry: Entry) {
    const { verificationStatus: _verificationStatus, ...editable } = entry;
    setForm({
      ...editable, organization: entry.organization ?? "", description: entry.description ?? "",
      date: entry.date?.slice(0, 10) ?? "", url: entry.url ?? "", imageUrl: entry.imageUrl ?? "",
      altText: entry.altText ?? "", projectId: entry.projectId ?? "",
    });
    setMessage("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void mutate(form.id ? "PUT" : "POST", form);
  }

  async function requestVerification(id: string) {
    setBusy(true); setMessage(""); setFailed(false);
    try {
      const response = await fetch("/api/portfolio-credential-review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "request", entryId: id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to request review.");
      setMessage("Verification requested."); await load();
    } catch (error) { setFailed(true); setMessage(error instanceof Error ? error.message : "Unable to request review."); }
    finally { setBusy(false); }
  }

  const inputClass = "mt-1 w-full rounded-lg border border-white/20 bg-black/25 px-3 py-2 text-white";
  return <section aria-label="Additional portfolio content" className="space-y-5 rounded-2xl border border-white/15 p-4 sm:p-6">
    <p className="text-sm text-white/70">Save changes here, then publish saved sections in the publication panel. Uploaded images are public. Certification verification requires an independent reviewer.</p>
    {message && <p role={failed ? "alert" : "status"} className={failed ? "text-red-300" : "text-emerald-300"}>{message}</p>}
    {failed && <button type="button" onClick={() => { setFailed(false); setMessage(""); void load(); }}>Retry loading</button>}
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-sm">Content type
        <select className={inputClass} value={form.kind} disabled={Boolean(form.id)} onChange={event => setForm(empty(event.target.value as PortfolioEntryKind))}>
          {PORTFOLIO_ENTRY_KINDS.map(kind => <option key={kind} value={kind}>{PORTFOLIO_ENTRY_LABELS[kind]}</option>)}
        </select>
      </label>
      {form.kind === "PROJECT_GALLERY" && <label className="block text-sm">Project
        <select required className={inputClass} value={form.projectId} onChange={event => setForm({ ...form, projectId: event.target.value })}>
          <option value="">Select a project</option>
          {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
        </select>
      </label>}
      <label className="block text-sm">Title
        <input required maxLength={160} className={inputClass} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} />
      </label>
      <label className="block text-sm">Organization or issuer
        <input maxLength={160} className={inputClass} value={form.organization} onChange={event => setForm({ ...form, organization: event.target.value })} />
      </label>
      <label className="block text-sm">Description
        <textarea maxLength={10000} rows={4} className={inputClass} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm">Date
          <input type="date" className={inputClass} value={form.date} onChange={event => setForm({ ...form, date: event.target.value })} />
        </label>
        <label className="block text-sm">Display order
          <input type="number" min={0} max={9999} step={1} required className={inputClass} value={form.sortOrder} onChange={event => setForm({ ...form, sortOrder: Number(event.target.value) })} />
        </label>
      </div>
      <label className="block text-sm">Public source or verification link
        <input type="url" placeholder="https://" maxLength={2048} className={inputClass} value={form.url} onChange={event => setForm({ ...form, url: event.target.value })} />
      </label>
      <MediaUploadField label="Image" value={form.imageUrl} altText={form.altText} onChange={imageUrl => setForm({ ...form, imageUrl })} />
      {form.imageUrl && <label className="block text-sm">Image description
        <input required maxLength={300} className={inputClass} value={form.altText} onChange={event => setForm({ ...form, altText: event.target.value })} />
      </label>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.visible} onChange={event => setForm({ ...form, visible: event.target.checked })} /> Show on public portfolio</label>
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy || loading} className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50">{form.id ? "Save changes" : "Add content"}</button>
        {form.id && <button type="button" onClick={() => setForm(empty(form.kind))}>Cancel edit</button>}
      </div>
    </form>
    {loading ? <p role="status">Loading content...</p> : <div className="space-y-3">
      {entries.length === 0 && <p className="text-sm text-white/60">No additional content yet.</p>}
      {entries.map(entry => <article key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3">
        <div><p className="font-medium">{entry.title}</p><p className="text-xs text-white/60">{PORTFOLIO_ENTRY_LABELS[entry.kind] ?? entry.kind} · {entry.visible ? "Public when published" : "Private"}{entry.kind === "CERTIFICATION" ? ` · ${entry.verificationStatus}` : ""}</p></div>
        <div className="flex gap-3">
          {entry.kind === "CERTIFICATION" && !adminUserId && entry.verificationStatus !== "PENDING" && entry.verificationStatus !== "VERIFIED" && <button type="button" disabled={busy} onClick={() => void requestVerification(entry.id)}>Request verification</button>}
          <button type="button" disabled={busy} onClick={() => edit(entry)}>Edit</button>
          <button type="button" disabled={busy} onClick={() => { if (window.confirm("Delete this content permanently?")) void mutate("DELETE", { id: entry.id }); }}>Delete</button>
        </div>
      </article>)}
    </div>}
  </section>;
}
