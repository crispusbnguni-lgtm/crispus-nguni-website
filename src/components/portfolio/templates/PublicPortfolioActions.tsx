"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { ContactRound, Share2 } from "lucide-react";
import { LensGlass } from "@/components/ui/LensGlass";
import { createPublicPortfolioShareUrl } from "@/lib/product/professional-cv-styles";
import styles from "./ProductPortfolioRenderer.module.css";

const subscribeToShareCapability = () => () => {};
const getShareCapability = () => typeof navigator !== "undefined" && typeof navigator.share === "function";
const getServerShareCapability = () => false;

export function PublicPortfolioActions({
  name,
  title,
  slug,
  contactAvailable,
  publicOrigin,
  professional = false,
}: {
  name: string;
  title: string;
  slug: string;
  contactAvailable: boolean;
  publicOrigin: string | null;
  professional?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");
  const canShare = useSyncExternalStore(subscribeToShareCapability, getShareCapability, getServerShareCapability);
  const shareUrl = createPublicPortfolioShareUrl(useSyncExternalStore(subscribeToShareCapability, () => window.location.origin, () => publicOrigin || "") || publicOrigin || "", slug);

  function openShare() {
    setMessage("");
    if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
  }

  async function copyLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setMessage("Portfolio link copied.");
    } catch {
      setMessage("Copy is unavailable. Select the link above and copy it manually.");
    }
  }

  async function shareNative() {
    if (!shareUrl || !navigator.share) return;
    try {
      await navigator.share({ title: `${name} — ${title}`, text: `View ${name}'s professional portfolio.`, url: shareUrl });
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") setMessage("Device sharing is unavailable. You can copy the link instead.");
    }
  }

  return <LensGlass className={professional ? styles.professionalDock : "mx-auto my-8 w-[calc(100%-2rem)] max-w-6xl"} radius={professional ? 999 : 24} style={professional ? { position: "fixed", overflow: "visible", zIndex: 40 } : undefined}><section aria-label="Public portfolio actions" className={professional ? styles.professionalDockControls : "flex w-full flex-wrap items-center justify-center gap-3 px-4 py-5 sm:px-8"}>
    {contactAvailable && <a href="#contact" aria-label={`Contact ${name.split(" ")[0]}`} title={`Contact ${name.split(" ")[0]}`} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-current/20 px-4 text-sm font-medium transition hover:bg-current/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"><ContactRound aria-hidden="true" size={18}/><span className="sr-only">Contact {name.split(" ")[0]}</span></a>}
    <button type="button" onClick={openShare} disabled={!shareUrl} title={!shareUrl ? "A verified public origin is not configured." : "Share profile"} aria-label="Share profile" className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-[var(--portfolio-accent)] px-4 text-sm font-semibold text-slate-950 transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current disabled:cursor-not-allowed disabled:opacity-50"><Share2 aria-hidden="true" size={18}/><span className="sr-only">Share profile</span></button>
    {!shareUrl && <p className="basis-full text-center text-xs text-current/55">Sharing is unavailable until a verified public application URL is configured.</p>}

    <dialog ref={dialogRef} onClose={() => setMessage("")} aria-labelledby="portfolio-share-title" className="m-0 fixed inset-x-0 bottom-0 top-auto max-h-[90vh] w-full max-w-none overflow-y-auto rounded-t-[28px] border border-white/15 bg-[#0b1420] p-5 text-white shadow-2xl backdrop:bg-black/65 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[min(92vw,34rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[28px] sm:p-7">
      <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#85cde6]">Public profile</p><h2 id="portfolio-share-title" className="mt-1 text-xl font-semibold">Share this portfolio</h2><p className="mt-1 text-sm text-white/60">Choose how you’d like to share {name}’s profile.</p></div><button type="button" autoFocus onClick={() => dialogRef.current?.close()} className="min-h-10 min-w-10 rounded-full border border-white/15 text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6]" aria-label="Close sharing options">×</button></div>
      {shareUrl && <p className="mt-5 break-all rounded-xl border border-white/10 bg-white/[.04] p-3 text-xs text-white/70">{shareUrl}</p>}
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2"><button type="button" onClick={() => void copyLink()} disabled={!shareUrl} className="min-h-11 rounded-xl bg-white/[.08] px-4 text-sm font-medium hover:bg-white/[.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6] disabled:opacity-50">Copy portfolio link</button>{canShare && <button type="button" onClick={() => void shareNative()} disabled={!shareUrl} className="min-h-11 rounded-xl bg-white/[.08] px-4 text-sm font-medium hover:bg-white/[.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#85cde6] disabled:opacity-50">Share with device</button>}</div>
      {message && <p className="mt-4 text-sm text-[#bde9f5]" role="status">{message}</p>}
    </dialog>
  </section></LensGlass>;
}
