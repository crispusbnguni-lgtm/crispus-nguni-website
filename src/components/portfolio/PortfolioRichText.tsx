import type { ReactNode } from "react";
import { safePortfolioExternalLink } from "@/lib/portfolio-public";

function inline(text: string, keyPrefix: string): ReactNode[] {
  const token = /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*|_(.+?)_|`([^`]+)`)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = token.exec(text))) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    const key = `${keyPrefix}-${index++}`;
    const href = match[3] ? safePortfolioExternalLink(match[3]) : null;
    if (match[2]) nodes.push(href ? <a key={key} href={href} target="_blank" rel="noopener noreferrer" className="underline decoration-current/40 underline-offset-4">{match[2]}</a> : match[2]);
    else if (match[4] || match[5]) nodes.push(<strong key={key}>{match[4] ?? match[5]}</strong>);
    else if (match[6] || match[7]) nodes.push(<em key={key}>{match[6] ?? match[7]}</em>);
    else nodes.push(<code key={key} className="rounded bg-current/10 px-1 py-0.5 text-[0.92em]">{match[8]}</code>);
    cursor = token.lastIndex;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function PortfolioRichText({ text, className = "" }: { text: string; className?: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; lines: string[] } | null = null;
  const flushParagraph = () => { if (paragraph.length) { blocks.push(<p key={`p-${blocks.length}`}>{paragraph.map((line, i) => <span key={i}>{i > 0 && <br />}{inline(line, `p-${blocks.length}-${i}`)}</span>)}</p>); paragraph = []; } };
  const flushList = () => { if (!list) return; const items = list.lines.map((line, i) => <li key={i}>{inline(line, `l-${blocks.length}-${i}`)}</li>); blocks.push(list.ordered ? <ol key={`ol-${blocks.length}`} className="list-decimal space-y-1 pl-6">{items}</ol> : <ul key={`ul-${blocks.length}`} className="list-disc space-y-1 pl-6">{items}</ul>); list = null; };
  for (const line of lines) {
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    const kind = bullet ? false : numbered ? true : null;
    if (kind !== null) { flushParagraph(); if (list && list.ordered !== kind) flushList(); if (!list) list = { ordered: kind, lines: [] }; list.lines.push((bullet?.[1] ?? numbered?.[1])!); }
    else if (!line.trim()) { flushParagraph(); flushList(); }
    else { flushList(); paragraph.push(line); }
  }
  flushParagraph(); flushList();
  return <div className={`space-y-3 break-words [&_a]:text-[var(--portfolio-accent)] ${className}`}>{blocks}</div>;
}
