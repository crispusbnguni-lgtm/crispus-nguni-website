
"use client";

import Link from "next/link";
import type {
  CSSProperties,
  KeyboardEvent,
  ReactNode,
} from "react";
import {
  safeWelcomePageHref,
  type WelcomePageContent,
  type WelcomePageGlassSettings,
} from "@/lib/welcome-page";
import { Navbar } from "@/components/navigation/Navbar";
import { LensGlass } from "@/components/ui/LensGlass";
import WelcomePageBackground from "@/components/welcome-page/WelcomePageBackground";
import { useReader } from "@/components/ui/ReaderProvider";

type Props = {
  content: WelcomePageContent;
  preview?: boolean;
  onSelectSection?: (section: string) => void;
};

function LensPanel({
  children,
  className = "",
  style,
  glassConfig,
}: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  glassConfig?: WelcomePageGlassSettings;
}) {
  const panelStyle: CSSProperties = {
    background: "var(--lens-tint, rgba(255,255,255,0.025))",
    border: "1px solid var(--liquid-edge, rgba(255,255,255,0.18))",
    boxShadow:
      "inset 0 1px 0 var(--liquid-highlight, rgba(255,255,255,0.12)), 0 12px 36px rgba(0,0,0,0.10)",
    borderRadius: glassConfig?.radius ?? 24,
    ...style,
  };

  if (glassConfig?.enabled === false) {
    return (
      <div className={className} style={panelStyle}>
        {children}
      </div>
    );
  }

  return (
    <LensGlass
      className={className}
      radius={glassConfig?.radius ?? 24}
      glassConfig={glassConfig}
      style={panelStyle}
    >
      {children}
    </LensGlass>
  );
}

function LensButton({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`site-glass inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl border border-white/20 px-7 py-4 text-sm font-semibold text-white transition duration-300 hover:-translate-y-0.5 hover:bg-white/10 ${className}`}
    >
      {children}
    </span>
  );
}

export default function WelcomePageView({
  content,
  preview = false,
  onSelectSection,
}: Props) {
  const {
    hero,
    features,
    audiences,
    steps,
    cta,
    footer,
    appearance,
  } = content;

  const { preferences } = useReader();

  const accent =
    preferences.appearancePreset === "crystal"
      ? "#67E8F9"
      : preferences.appearancePreset === "emerald"
        ? "#34D399"
        : preferences.appearancePreset === "light"
          ? "#64748B"
          : appearance?.accentColor || "#6366F1";

  const background = appearance?.backgroundColor || "#05070D";
  const glassConfig = appearance?.glass;
  const heroBackground = String(hero.backgroundImage ?? "").trim();

  const jump = (section: string) => {
    onSelectSection?.(section);
  };

  const sectionOrder =
    content.sectionOrder ??
    ["hero", "features", "audiences", "steps", "cta", "footer"];

  const sectionVisibility = content.sectionVisibility ?? {};

  const sectionProps = (section: typeof sectionOrder[number]) => {
    const sectionIndex = sectionOrder.indexOf(section);

    const style: CSSProperties = {
      order: sectionIndex < 0 ? 0 : sectionIndex,
      display: sectionVisibility[section] === false ? "none" : undefined,
    };

    return {
      style,
      ...(preview
        ? {
            role: "button" as const,
            tabIndex: 0,
            onClick: () => jump(section),
            onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                jump(section);
              }
            },
          }
        : {}),
    };
  };

  const pageStyle: CSSProperties = {
    position: "relative",
    minHeight: "100vh",
    backgroundColor: "transparent",
  };

  const primaryButtonStyle: CSSProperties = {
    background: `linear-gradient(135deg, ${accent}, ${accent}CC)`,
    boxShadow: `0 8px 24px ${accent}30`,
  };

  return (
    <main
      className="crispus-public-page welcome-page relative isolate min-h-screen overflow-x-clip text-white"
      style={pageStyle}
    >
      <WelcomePageBackground
        backgroundImage={heroBackground}
        backgroundColor={background}
        backgroundPosition={hero.backgroundPosition}
        contained={preview}
      />

      <div className="relative z-10 flex flex-col">
        <div className={`relative z-50 ${preview ? "pointer-events-none" : ""}`}>
          <Navbar glassConfig={glassConfig} />
        </div>

        {/* HERO */}
        <section
          {...sectionProps("hero")}
          className="relative isolate px-6 pb-24 pt-20 sm:px-10 sm:pt-28 lg:px-16 lg:pb-32 lg:pt-36"
        >
          <div className="reader-content relative z-10 mx-auto grid max-w-7xl min-w-0 items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(20rem,0.9fr)] lg:gap-16">
            <div className="min-w-0">
              <LensPanel
                glassConfig={glassConfig}
                className="mb-8 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-white/90"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: accent }}
                />
                {hero.badge}
              </LensPanel>

              <h1 className="max-w-4xl break-words whitespace-pre-line text-[clamp(2.5rem,6.2vw,4.75rem)] font-semibold leading-[1.06] tracking-[-0.045em]">
                {hero.title}
                <br />
                <span
                  className="bg-clip-text text-transparent"
                  style={{
                    backgroundImage: `linear-gradient(105deg, ${accent}, #7DD3FC 55%, #C4B5FD)`,
                  }}
                >
                  {hero.highlight}
                </span>
              </h1>

              <p className="mt-8 max-w-xl text-lg leading-8 text-white/85 sm:text-xl">
                {hero.description}
              </p>

              <div className="mt-10 flex flex-col gap-4 sm:flex-row">
                <Link
                  onClick={
                    preview ? (event) => event.preventDefault() : undefined
                  }
                  href={safeWelcomePageHref(hero.primaryLink, "/signup")}
                  className="group inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl border border-white/20 px-7 py-4 text-sm font-semibold text-white transition duration-300 hover:-translate-y-0.5 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  style={primaryButtonStyle}
                >
                  {hero.primaryButton}
                  <span
                    aria-hidden="true"
                    className="transition-transform duration-300 group-hover:translate-x-1"
                  >
                    {"\u2192"}
                  </span>
                </Link>

                <Link
                  onClick={
                    preview ? (event) => event.preventDefault() : undefined
                  }
                  href={safeWelcomePageHref(hero.secondaryButton.trim().toLowerCase() === "explore portfolios" && hero.secondaryLink === "/about" ? "/explore" : hero.secondaryLink, "/explore")}
                  className="inline-flex"
                >
                  <LensButton>{hero.secondaryButton}</LensButton>
                </Link>
              </div>

              <p className="mt-5 text-sm text-white/75">{hero.note}</p>
            </div>

            {/* Configured CMS feature card */}
            <div className="relative mx-auto w-full min-w-0 max-w-xl">
              <LensPanel
                glassConfig={glassConfig}
                className="rounded-[32px] p-3 sm:p-5"
              >
                <div className="relative rounded-[25px] border border-white/15 bg-black/10 p-6 sm:p-8">
                  <p
                    className="text-xs font-semibold uppercase tracking-[0.2em]"
                    style={{ color: accent }}
                  >
                    {features.eyebrow}
                  </p>

                  <h2 className="mt-4 max-w-lg text-2xl font-semibold tracking-tight sm:text-3xl">
                    {features.cards[0]?.title || features.title}
                  </h2>

                  <p className="mt-4 max-w-lg text-sm leading-7 text-white/80 sm:text-base">
                    {features.cards[0]?.description || features.description}
                  </p>

                  <div className="mt-7 grid gap-3 sm:grid-cols-2">
                    {features.cards.slice(1, 3).map((card, index) => (
                      <div
                        key={`${card.title}-${index}`}
                        className="rounded-2xl border border-white/15 bg-white/[0.035] p-4"
                      >
                        <span
                          className="text-xs font-semibold"
                          style={{ color: accent }}
                        >
                          {String(index + 2).padStart(2, "0")}
                        </span>

                        <h3 className="mt-3 text-sm font-semibold">
                          {card.title}
                        </h3>

                        <p className="mt-2 text-xs leading-6 text-white/70">
                          {card.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </LensPanel>
            </div>
          </div>
        </section>

        {/* FEATURES */}
        <section
          {...sectionProps("features")}
          className="relative border-y border-white/10 px-6 py-20 sm:px-10 lg:px-16 lg:py-24"
        >
          <div className="reader-content mx-auto max-w-7xl">
            <p
              className="text-xs font-semibold uppercase tracking-[0.25em]"
              style={{ color: accent }}
            >
              {features.eyebrow}
            </p>

            <div className="mt-5 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(18rem,0.95fr)] lg:gap-12">
              <h2 className="min-w-0 max-w-2xl break-words text-3xl font-semibold tracking-tight [text-wrap:balance] sm:text-4xl lg:text-5xl">
                {features.title}
              </h2>

              <p className="min-w-0 max-w-2xl text-base leading-8 text-white/80 sm:text-lg">
                {features.description}
              </p>
            </div>

            <div className="mt-12 grid min-w-0 gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]">
              {features.cards.map((card, index) => (
                <LensPanel
                  glassConfig={glassConfig}
                  key={`${card.title}-${index}`}
                  className="group rounded-3xl p-7 transition duration-300 hover:-translate-y-1 hover:bg-white/[0.07]"
                >
                  <span
                    className="relative text-2xl"
                    style={{ color: accent }}
                  >
                    {["\u2726", "\u25c7", "\u25c9"][index % 3]}
                  </span>

                  <h3 className="relative mt-6 text-xl font-semibold">
                    {card.title}
                  </h3>

                  <p className="relative mt-3 text-sm leading-7 text-white/80">
                    {card.description}
                  </p>
                </LensPanel>
              ))}
            </div>
          </div>
        </section>

        {/* AUDIENCES */}
        <section
          {...sectionProps("audiences")}
          className="relative px-6 py-20 sm:px-10 lg:px-16 lg:py-28"
        >
          <div className="reader-content mx-auto max-w-7xl">
            <div className="min-w-0 max-w-2xl">
              <p
                className="text-xs font-semibold uppercase tracking-[0.25em]"
                style={{ color: accent }}
              >
                {audiences.eyebrow}
              </p>

              <h2 className="mt-5 break-words text-3xl font-semibold tracking-tight [text-wrap:balance] sm:text-5xl">
                {audiences.title}
              </h2>

              <p className="mt-5 text-base leading-8 text-white/80">
                {audiences.description}
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2">
              {audiences.cards.map((card, index) => (
                <LensPanel
                  glassConfig={glassConfig}
                  key={`${card.title}-${index}`}
                  className="group rounded-3xl p-7 transition duration-300 hover:-translate-y-1 hover:bg-white/[0.07] sm:p-9"
                >
                  <span
                    className="relative text-sm font-medium"
                    style={{ color: accent }}
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>

                  <h3 className="relative mt-5 text-xl font-semibold sm:text-2xl">
                    {card.title}
                  </h3>

                  <p className="relative mt-3 max-w-lg text-sm leading-7 text-white/80">
                    {card.description}
                  </p>
                </LensPanel>
              ))}
            </div>
          </div>
        </section>

        {/* STEPS */}
        <section
          {...sectionProps("steps")}
          className="relative border-y border-white/10 px-6 py-20 sm:px-10 lg:px-16 lg:py-24"
        >
          <div className="reader-content mx-auto max-w-7xl">
            <div className="mx-auto max-w-2xl text-center">
              <p
                className="text-xs font-semibold uppercase tracking-[0.25em]"
                style={{ color: accent }}
              >
                {steps.eyebrow}
              </p>

              <h2 className="mt-5 text-3xl font-semibold tracking-tight sm:text-5xl">
                {steps.title}
              </h2>
            </div>

            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {steps.cards.map((step, index) => (
                <LensPanel
                  glassConfig={glassConfig}
                  key={`${step.title}-${index}`}
                  className="rounded-3xl p-7 transition duration-300 hover:bg-white/[0.07] sm:p-8"
                >
                  <span
                    className="flex h-11 w-11 items-center justify-center rounded-2xl border text-sm font-semibold"
                    style={{
                      borderColor: `${accent}90`,
                      color: accent,
                    }}
                  >
                    {step.number || String(index + 1).padStart(2, "0")}
                  </span>

                  <h3 className="mt-6 text-xl font-semibold">
                    {step.title}
                  </h3>

                  <p className="mt-3 text-sm leading-7 text-white/80">
                    {step.description}
                  </p>
                </LensPanel>
              ))}
            </div>
          </div>
        </section>

        {/* CALL TO ACTION */}
        <section
          {...sectionProps("cta")}
          className="relative px-6 py-24 sm:px-10 lg:px-16 lg:py-32"
        >
          <LensPanel
            glassConfig={glassConfig}
            className="reader-content mx-auto max-w-5xl rounded-[36px] px-7 py-14 text-center sm:px-14 sm:py-20"
          >
            <p
              className="text-xs font-semibold uppercase tracking-[0.25em]"
              style={{ color: accent }}
            >
              {cta.eyebrow}
            </p>

            <h2 className="mx-auto mt-5 max-w-3xl text-3xl font-semibold tracking-tight sm:text-5xl">
              {cta.title}
            </h2>

            <p className="mx-auto mt-5 max-w-xl text-base leading-8 text-white/80">
              {cta.description}
            </p>

            <div className="mt-9 flex flex-col justify-center gap-4 sm:flex-row">
              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                href={safeWelcomePageHref(cta.primaryLink, "/signup")}
                className="inline-flex min-h-14 items-center justify-center rounded-2xl border border-white/20 px-7 py-4 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:brightness-110"
                style={primaryButtonStyle}
              >
                {cta.primaryButton}
              </Link>

              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                href={safeWelcomePageHref(cta.secondaryLink, "/login")}
                className="inline-flex"
              >
                <LensButton>{cta.secondaryButton}</LensButton>
              </Link>
            </div>
          </LensPanel>
        </section>

        {/* FOOTER */}
        <footer
          {...sectionProps("footer")}
          className="relative border-t border-white/10 px-6 py-8 sm:px-10 lg:px-16"
        >
          <div className="reader-content mx-auto flex max-w-7xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <Link
              onClick={
                preview ? (event) => event.preventDefault() : undefined
              }
              href="/"
              className="text-lg font-semibold tracking-tight"
            >
              Crispus<span style={{ color: accent }}>.</span>
            </Link>

            <p className="text-sm text-white/75">{footer.description}</p>

            <div className="flex flex-wrap gap-5 text-sm text-white/75">
              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                className="transition hover:text-white"
                href="/about"
              >
                About
              </Link>

              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                className="transition hover:text-white"
                href="/how-it-works"
              >
                How it works
              </Link>

              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                className="transition hover:text-white"
                href="/services"
              >
                Services
              </Link>

              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                className="transition hover:text-white"
                href="/contact"
              >
                Contact
              </Link>

              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                className="transition hover:text-white"
                href="/login"
              >
                Log in
              </Link>

              <Link
                onClick={
                  preview ? (event) => event.preventDefault() : undefined
                }
                className="transition hover:text-white"
                href="/signup"
              >
                Sign up
              </Link>
            </div>

            <p className="text-xs text-white/60">{footer.copyright}</p>
          </div>
        </footer>
      </div>
    </main>
  );
}
