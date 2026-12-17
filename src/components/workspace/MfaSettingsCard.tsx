"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clipboard, LoaderCircle, ShieldCheck } from "lucide-react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";

type AccountRole = "USER" | "SUPER_ADMIN";
export type MfaSettingsStatus = {
  enabled: boolean;
  setupPending: boolean;
  setupExpiresAt: string | null;
  recoveryCodesRemaining: number;
};
type Enrollment = {
  qrCodeDataUrl: string;
  manualSetupKey: string;
  expiresAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMfaStatus(value: unknown): value is MfaSettingsStatus {
  return isRecord(value) &&
    typeof value.enabled === "boolean" &&
    typeof value.setupPending === "boolean" &&
    (typeof value.setupExpiresAt === "string" || value.setupExpiresAt === null) &&
    Number.isSafeInteger(value.recoveryCodesRemaining) &&
    Number(value.recoveryCodesRemaining) >= 0;
}

function isEnrollment(value: unknown): value is Enrollment {
  return isRecord(value) &&
    typeof value.qrCodeDataUrl === "string" &&
    value.qrCodeDataUrl.startsWith("data:image/png;base64,") &&
    typeof value.manualSetupKey === "string" &&
    value.manualSetupKey.length > 0 &&
    typeof value.expiresAt === "string" &&
    Number.isFinite(Date.parse(value.expiresAt));
}

export function MfaSettingsCard({ role, initialStatus }: { role: AccountRole; initialStatus: MfaSettingsStatus | null }) {
  const router = useRouter();
  const [status, setStatus] = useState<MfaSettingsStatus | null>(initialStatus);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [factorProof, setFactorProof] = useState("");
  const [code, setCode] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState(initialStatus === null
    ? "MFA status is temporarily unavailable. Try again."
    : "");
  const [error, setError] = useState(initialStatus === null);
  const [showDisableConfirmation, setShowDisableConfirmation] = useState(false);

  async function refreshStatus() {
    try {
      const response = await fetch("/api/dashboard/workspace/security/mfa", {
        cache: "no-store",
      });
      const data: unknown = await response.json();
      if (!response.ok || !isRecord(data) || !isMfaStatus(data.status)) {
        throw new Error("MFA settings unavailable.");
      }
      setStatus(data.status);
      setError(false);
    } catch {
      setError(true);
      setMessage("MFA status is temporarily unavailable. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function loadStatus() {
    setLoading(true);
    await refreshStatus();
  }

  useEffect(() => {
    if (!enrollment) return;
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, Math.floor((Date.parse(enrollment.expiresAt) - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [enrollment]);

  async function postAction(action: string, values: Record<string, string> = {}) {
    const response = await fetch("/api/dashboard/workspace/security/mfa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ action, ...values }),
    });
    const data: unknown = await response.json();
    return { response, data: isRecord(data) ? data : {} };
  }

  async function startEnrollment() {
    setBusy(true);
    setMessage("");
    try {
      const values: Record<string, string> = status?.enabled
        ? { currentFactorProof: factorProof }
        : {};
      if (status?.enabled && !factorProof.trim()) {
        setMessage("Enter a current authenticator or recovery code to replace the factor.");
        return;
      }
      const { response, data } = await postAction("start", values);
      if (!response.ok || !isEnrollment(data.enrollment)) {
        setMessage(typeof data.message === "string" ? data.message : "Secure setup is unavailable. Try again.");
        return;
      }
      setEnrollment(data.enrollment);
      setRemaining(Math.max(0, Math.floor((Date.parse(data.enrollment.expiresAt) - Date.now()) / 1000)));
      setFactorProof("");
      setCode("");
      setMessage("");
    } catch {
      setMessage("We could not start secure setup. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnrollment() {
    if (!enrollment || remaining <= 0 || !code.trim()) return;
    setBusy(true);
    setMessage("");
    try {
      const { response, data } = await postAction("confirm", { code: code.trim() });
      if (!response.ok || data.success !== true) {
        setMessage(typeof data.message === "string" ? data.message : "That code was not accepted.");
        return;
      }
      const nextCodes = Array.isArray(data.recoveryCodes) &&
        data.recoveryCodes.every((value) => typeof value === "string")
        ? data.recoveryCodes as string[]
        : null;
      setRecoveryCodes(nextCodes);
      setStatus((current) => current ? {
        ...current,
        enabled: true,
        setupPending: false,
        setupExpiresAt: null,
        recoveryCodesRemaining: nextCodes?.length ?? current.recoveryCodesRemaining,
      } : current);
      setEnrollment(null);
      setCode("");
      setMessage(data.replaced === true
        ? "Your authenticator was replaced. Existing recovery codes remain available."
        : "MFA is enabled. Save your recovery codes somewhere private.");
    } catch {
      setMessage("We could not confirm setup. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function rotateCodes() {
    if (!factorProof.trim()) {
      setMessage("Enter a current authenticator or recovery code to rotate recovery codes.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { response, data } = await postAction("rotate-recovery-codes", { code: factorProof });
      if (!response.ok || data.success !== true || !Array.isArray(data.recoveryCodes) || !data.recoveryCodes.every((value) => typeof value === "string")) {
        setMessage(typeof data.message === "string" ? data.message : "Recovery codes could not be rotated.");
        return;
      }
      const codes = data.recoveryCodes as string[];
      setRecoveryCodes(codes);
      setStatus((current) => current ? { ...current, recoveryCodesRemaining: codes.length } : current);
      setFactorProof("");
      setMessage("New recovery codes are ready. Previous unused codes have been revoked.");
    } catch {
      setMessage("Recovery codes are temporarily unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function disableMfa() {
    if (!factorProof.trim()) {
      setMessage("Enter a current authenticator or recovery code to turn off MFA.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/dashboard/workspace/security/mfa", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ code: factorProof }),
      });
      const data: unknown = await response.json();
      if (!response.ok || !isRecord(data) || data.success !== true) {
        setMessage(isRecord(data) && typeof data.message === "string" ? data.message : "MFA could not be turned off.");
        return;
      }
      setStatus((current) => current ? { ...current, enabled: false, recoveryCodesRemaining: 0 } : current);
      setRecoveryCodes(null);
      setShowDisableConfirmation(false);
      setFactorProof("");
      setMessage("MFA is off. For your security, your other active sessions were signed out.");
      window.setTimeout(() => router.replace("/login"), 800);
    } catch {
      setMessage("MFA is temporarily unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyRecoveryCodes() {
    if (!recoveryCodes) return;
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setMessage("Recovery codes copied. Keep them somewhere private.");
    } catch {
      setMessage("Copy was unavailable. Select and copy the codes manually.");
    }
  }

  function finishRecoveryCodes() {
    setRecoveryCodes(null);
    void loadStatus();
  }

  return (
    <LiquidLensSurface radius={26} className="p-5 sm:p-7 motion-reduce:transition-none">
      <section id="mfa-settings" aria-labelledby="mfa-settings-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.16em] text-[#F2CF86]">Account protection</p>
            <h2 id="mfa-settings-heading" className="mt-2 text-xl font-semibold">Authenticator MFA</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/55">
              {role === "SUPER_ADMIN"
                ? "Optional for Super Admin. You can sign in without setting this up; if enabled, you can replace or turn it off with a current factor."
                : "An optional extra sign-in check. Once enabled, it will be required on future sign-ins."}
            </p>
          </div>
          <span className={`rounded-full border px-3 py-1.5 text-xs ${status?.enabled ? "border-emerald-200/20 bg-emerald-200/[.06] text-emerald-100" : "border-white/10 bg-white/[.03] text-white/60"}`}>
            {loading ? "Checking status" : status?.enabled ? "Enabled" : "Off"}
          </span>
        </div>

        {loading && <p className="mt-5 inline-flex items-center gap-2 text-sm text-white/55" role="status"><LoaderCircle className="animate-spin motion-reduce:animate-none" size={16}/>Checking your account settings…</p>}
        {!loading && error && <button type="button" onClick={() => void loadStatus()} className="mt-5 min-h-11 rounded-full border border-white/15 px-4 text-sm hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]">Retry status</button>}
        {!loading && status?.setupPending && !enrollment && <p className="mt-4 rounded-xl border border-amber-200/15 bg-amber-100/[.04] p-3 text-sm text-amber-100/75" role="status">An earlier setup was interrupted. Start again to replace the pending setup key.</p>}

        {!loading && status && !enrollment && !recoveryCodes && !showDisableConfirmation && (
          <div className="mt-5 grid gap-4">
            {status.enabled ? (
              <>
                <p className="text-sm text-white/65">{status.recoveryCodesRemaining} unused recovery code{status.recoveryCodesRemaining === 1 ? "" : "s"} remain.</p>
                <label className="grid gap-2 text-sm text-white/75" htmlFor="mfa-current-proof">
                  Current authenticator or recovery code
                  <input id="mfa-current-proof" autoComplete="one-time-code" value={factorProof} onChange={(event) => setFactorProof(event.target.value.slice(0, 64))} className="min-h-11 w-full rounded-xl border border-white/15 bg-black/20 px-3 text-white outline-none focus-visible:ring-2 focus-visible:ring-[#126BFF]" />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => void startEnrollment()} className="min-h-11 rounded-full border border-white/15 px-4 text-sm text-white/85 transition hover:bg-white/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441] motion-reduce:transition-none">Replace authenticator</button>
                  <button type="button" disabled={busy} onClick={() => void rotateCodes()} className="min-h-11 rounded-full border border-white/15 px-4 text-sm text-white/85 transition hover:bg-white/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441] motion-reduce:transition-none">Rotate recovery codes</button>
                  <button type="button" disabled={busy} onClick={() => setShowDisableConfirmation(true)} className="min-h-11 rounded-full border border-rose-200/20 px-4 text-sm text-rose-100 transition hover:bg-rose-200/[.08] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 motion-reduce:transition-none">Turn off MFA</button>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy} onClick={() => void startEnrollment()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#D9A441] px-5 text-sm font-semibold text-[#17130b] transition hover:bg-[#e8bc64] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none">
                  <ShieldCheck size={17} aria-hidden="true"/>Set up authenticator
                </button>
                <p className="text-xs text-white/45">Setup codes expire after 10 minutes. Your MFA key is shown only during setup.</p>
              </div>
            )}
          </div>
        )}

        {showDisableConfirmation && status?.enabled && (
          <div className="mt-5 rounded-2xl border border-rose-200/20 bg-rose-200/[.04] p-4" role="group" aria-labelledby="mfa-disable-confirmation">
            <h3 id="mfa-disable-confirmation" className="font-medium text-rose-100">Turn off authenticator MFA?</h3>
            <p className="mt-2 text-sm leading-6 text-white/65">A current factor is required. Unused recovery codes will be revoked, and all active sessions will be signed out.</p>
            <label className="mt-4 grid gap-2 text-sm text-white/75" htmlFor="mfa-disable-proof">Current authenticator or recovery code
              <input id="mfa-disable-proof" autoComplete="one-time-code" value={factorProof} onChange={(event) => setFactorProof(event.target.value.slice(0, 64))} className="min-h-11 w-full rounded-xl border border-white/15 bg-black/20 px-3 text-white outline-none focus-visible:ring-2 focus-visible:ring-rose-200" />
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void disableMfa()} className="min-h-11 rounded-full bg-rose-200 px-4 text-sm font-semibold text-[#251014] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">Confirm and turn off</button>
              <button type="button" disabled={busy} onClick={() => { setShowDisableConfirmation(false); setFactorProof(""); }} className="min-h-11 rounded-full border border-white/15 px-4 text-sm text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]">Cancel</button>
            </div>
          </div>
        )}

        {enrollment && (
          <div className="mt-5 grid gap-5 rounded-2xl border border-white/10 bg-black/15 p-4 sm:grid-cols-[auto_1fr] sm:p-5">
            <div className="mx-auto w-fit rounded-2xl bg-white p-3">
              <Image src={enrollment.qrCodeDataUrl} alt="Authenticator setup QR code" width={176} height={176} unoptimized className="h-44 w-44" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white">Scan the code with your authenticator app</p>
              <p className="mt-1 text-xs text-white/50">Setup expires in {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}.</p>
              <details className="mt-3">
                <summary className="min-h-10 cursor-pointer py-2 text-sm text-[#F2CF86] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]">Use the setup key manually</summary>
                <p className="break-all rounded-xl border border-white/10 bg-black/20 p-3 font-mono text-sm text-white/80">{enrollment.manualSetupKey}</p>
                <p className="mt-2 text-xs leading-5 text-amber-100/70">Keep this key private. Anyone who has it can generate authenticator codes for your account.</p>
              </details>
              <label className="mt-4 grid gap-2 text-sm text-white/75" htmlFor="mfa-confirm-code">Current authenticator code
                <input id="mfa-confirm-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.slice(0, 16))} className="min-h-11 w-full rounded-xl border border-white/15 bg-black/20 px-3 font-mono tracking-widest text-white outline-none focus-visible:ring-2 focus-visible:ring-[#126BFF]" />
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={busy || remaining <= 0 || !code.trim()} onClick={() => void confirmEnrollment()} className="min-h-11 rounded-full bg-[#D9A441] px-4 text-sm font-semibold text-[#17130b] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">{busy ? "Verifying…" : "Verify and enable"}</button>
                {remaining <= 0 && <button type="button" disabled={busy} onClick={() => { setEnrollment(null); setCode(""); }} className="min-h-11 rounded-full border border-white/15 px-4 text-sm text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]">Return to setup options</button>}
              </div>
            </div>
          </div>
        )}

        {recoveryCodes && (
          <div className="mt-5 rounded-2xl border border-emerald-200/20 bg-emerald-200/[.04] p-4 sm:p-5" aria-labelledby="mfa-recovery-heading">
            <h3 id="mfa-recovery-heading" className="flex items-center gap-2 font-semibold text-emerald-100"><CheckCircle2 size={18} aria-hidden="true"/>Save your recovery codes</h3>
            <p className="mt-2 text-sm leading-6 text-white/65">Each code works once. They are displayed only now; we store hashes, not these codes.</p>
            <ol className="mt-4 grid grid-cols-1 gap-2 font-mono text-sm text-white/85 sm:grid-cols-2">
              {recoveryCodes.map((value, index) => <li key={`${index}-${value}`} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">{value}</li>)}
            </ol>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => void copyRecoveryCodes()} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/15 px-4 text-sm hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"><Clipboard size={16} aria-hidden="true"/>Copy codes</button>
              <button type="button" onClick={finishRecoveryCodes} className="min-h-11 rounded-full bg-emerald-200 px-4 text-sm font-semibold text-[#0c211b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">I saved these codes</button>
            </div>
          </div>
        )}

        {message && <p className={`mt-4 text-sm leading-6 ${error ? "text-amber-100" : "text-white/70"}`} role="status" aria-live="polite">{message}</p>}
      </section>
    </LiquidLensSurface>
  );
}
