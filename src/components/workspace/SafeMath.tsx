"use client";

import { useMemo } from "react";
import { renderSafeMath } from "@/lib/product/question-solver/math-presentation";

export function SafeMath({ latex, displayMode = false, className = "" }: { latex: string; displayMode?: boolean; className?: string }) {
  const rendered = useMemo(() => renderSafeMath(latex, { displayMode }), [latex, displayMode]);
  if (!rendered.ok) {
    return <span className={`break-words font-mono ${className}`}>{rendered.plainText}</span>;
  }
  return (
    <span
      className={`inline-block max-w-full overflow-x-auto align-middle ${className}`}
      aria-label={`Mathematical expression: ${rendered.plainText}`}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
}
