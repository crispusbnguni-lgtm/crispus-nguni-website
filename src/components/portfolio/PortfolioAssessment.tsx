"use client";
import { useState } from "react";

type Recommendation = { id: string; priority: string; section: string; advice: string; reason: string };
type Assessment = { completed: number; total: number; checks: { id: string; label: string; complete: boolean; advice: string }[] };
export function PortfolioAssessment({ adminUserId }: { adminUserId?: string | null }) {
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [result, setResult] = useState<Assessment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function review() {
    setBusy(true);
    setError("");
    try {
      const url = "/api/portfolio-assessment" + (adminUserId ? "?adminUserId=" + encodeURIComponent(adminUserId) : "");
      const response = await fetch(url, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.assessment) throw new Error();
      setResult(data.assessment);
      setRecommendations(Array.isArray(data.recommendations) ? data.recommendations : []);
    } catch { setError("Unable to review the portfolio. Please retry."); }
    finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-white/15 p-5" aria-label="Portfolio completeness review">
    <p className="text-sm text-white/70">Review saved profile content using a transparent checklist. Optional sections are suggestions.</p>
    <button type="button" onClick={() => void review()} disabled={busy} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-white">{busy ? "Reviewing..." : "Review portfolio"}</button>
    {error && <p role="alert" className="mt-3 text-red-300">{error}</p>}
    {result && <div className="mt-4" role="status">
      <p>{result.completed} of {result.total} checklist items present</p>
      <ul className="mt-2 space-y-2">{result.checks.map(check => <li key={check.id}>
        <strong>{check.label}</strong> · {check.complete ? "Present" : check.advice}
      </li>)}</ul>
    </div>}
    {result && <div className="mt-5 space-y-3"><h3 className="font-semibold">Suggested improvements</h3>
      {recommendations.length ? <ul className="space-y-3">{recommendations.map(item => <li key={item.id} className="rounded-xl border border-white/15 p-3">
        <p className="text-xs uppercase text-blue-300">{item.priority} · {item.section}</p><p>{item.advice}</p><p className="text-sm text-white/60">{item.reason}</p>
      </li>)}</ul> : <p>No suggestions from the current rules.</p>}
    </div>}
  </section>;
}
