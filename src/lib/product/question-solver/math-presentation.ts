import katex from "katex";
import { UQS_LIMITS } from "./contracts.ts";

const DISALLOWED_LATEX_COMMANDS = [
  "href", "url", "htmlClass", "htmlId", "htmlStyle", "htmlData",
  "includegraphics", "input", "include", "write", "def", "gdef", "edef", "xdef",
  "newcommand", "renewcommand", "providecommand", "csname", "catcode", "special",
  "openout", "openin", "read", "directlua", "usepackage", "documentclass",
  "style", "class", "color", "textcolor", "colorbox", "fcolorbox",
] as const;

const DISALLOWED_LATEX_PATTERN = new RegExp(`\\\\(?:${DISALLOWED_LATEX_COMMANDS.join("|")})\\b`, "i");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function latexDepthExceeds(source: string): boolean {
  let depth = 0;
  for (const character of source) {
    if (character === "{") {
      depth += 1;
      if (depth > UQS_LIMITS.maxLatexDepth) return true;
    } else if (character === "}") {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

export type SafeMathRenderResult = {
  ok: boolean;
  html: string;
  plainText: string;
};

export function renderSafeMath(input: unknown, options: { displayMode?: boolean } = {}): SafeMathRenderResult {
  if (typeof input !== "string") return { ok: false, html: "", plainText: "" };
  const source = input.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (!source) return { ok: false, html: "", plainText: "" };
  const plainText = source.slice(0, UQS_LIMITS.maxExpressionCharacters);
  if (source.length > UQS_LIMITS.maxSymbolicCharacters || latexDepthExceeds(source) || DISALLOWED_LATEX_PATTERN.test(source)) {
    return { ok: false, html: escapeHtml(plainText), plainText };
  }
  try {
    const html = katex.renderToString(source, {
      displayMode: options.displayMode === true,
      throwOnError: true,
      trust: false,
      strict: "ignore",
      output: "htmlAndMathml",
      maxExpand: 200,
      maxSize: 20,
    });
    return { ok: true, html, plainText };
  } catch {
    return { ok: false, html: escapeHtml(plainText), plainText };
  }
}

export function latexPresentationCapabilities(): readonly string[] {
  return [
    "Fractions and mixed expressions via \\frac",
    "Powers and roots via ^ and \\sqrt",
    "Logarithms and functions via \\ln, \\log, \\sin, \\cos",
    "Equations and inequalities via =, <, >, \\le, \\ge",
    "Matrices and vectors via \\begin{bmatrix} and \\vec",
    "Complex numbers, summations, products, derivatives, integrals and limits",
    "Greek letters and mathematical symbols",
  ];
}
