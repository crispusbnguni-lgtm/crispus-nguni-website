"use client";

import { createElement, useEffect, useRef, useState } from "react";
import { UQS_LIMITS } from "@/lib/product/question-solver/contracts";

type MathFieldLike = HTMLElement & {
  value: string;
  mathVirtualKeyboardPolicy?: string;
  smartFence?: boolean;
};

export function MathLiveQuestionInput({
  value,
  onChange,
  ariaDescribedBy,
}: {
  value: string;
  onChange: (next: string) => void;
  ariaDescribedBy?: string;
}) {
  const fieldRef = useRef<MathFieldLike | null>(null);
  const onChangeRef = useRef(onChange);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  onChangeRef.current = onChange;

  useEffect(() => {
    let cancelled = false;
    let removeListener: (() => void) | undefined;
    (async () => {
      try {
        const mathlive = await import("mathlive");
        if (cancelled) return;
        await customElements.whenDefined("math-field");
        const field = fieldRef.current;
        if (!field) return;
        field.mathVirtualKeyboardPolicy = "manual";
        field.smartFence = true;
        if (field.value !== value) field.value = value;
        const handleInput = () => {
          const raw = field.value ?? "";
          let converted = raw;
          try {
            converted = mathlive.convertLatexToAsciiMath(raw, "math");
          } catch {
            converted = raw;
          }
          onChangeRef.current(converted.slice(0, UQS_LIMITS.maxQuestionCharacters));
        };
        field.addEventListener("input", handleInput);
        removeListener = () => field.removeEventListener("input", handleInput);
        if (!cancelled) setStatus("ready");
      } catch {
        if (!cancelled) setStatus("unavailable");
      }
    })();
    return () => {
      cancelled = true;
      removeListener?.();
    };
    // Load MathLive only once when the optional rich input is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const field = fieldRef.current;
    if (status === "ready" && field && field.value !== value) field.value = value;
  }, [status, value]);

  if (status === "unavailable") {
    return (
      <div className="rounded-2xl border border-amber-300/25 bg-amber-300/[.05] p-3 text-xs leading-5 text-amber-50/80">
        The optional MathLive input could not load in this browser. Continue using the standard question box; it remains fully available.
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/45">
        <span>Optional textbook input (MathLive, loaded only on request). It writes plain notation into the same question field.</span>
        <span>{status === "loading" ? "Loading math input…" : "Math input ready"}</span>
      </div>
      <div className="min-h-16 rounded-2xl border border-white/15 bg-black/25 px-3 py-2 focus-within:ring-2 focus-within:ring-[#85cde6]">
        {createElement("math-field", {
          ref: (element: MathFieldLike | null) => { fieldRef.current = element; },
          "aria-label": "Textbook math input",
          "aria-describedby": ariaDescribedBy,
          style: {
            display: "block",
            width: "100%",
            minHeight: "2.75rem",
            fontSize: "1.125rem",
            color: "inherit",
            background: "transparent",
            border: "none",
            outline: "none",
          },
        })}
      </div>
    </div>
  );
}
