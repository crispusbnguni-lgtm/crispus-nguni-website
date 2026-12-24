"use client";
import { useState } from "react";

type Assessment = { completed: number; total: number; checks: { id: string; label: string; complete: boolean; advice: string }[] };
export function PortfolioAssessment({ adminUserId }: { adminUserId?: string | null }) {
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
  </section>;
}
