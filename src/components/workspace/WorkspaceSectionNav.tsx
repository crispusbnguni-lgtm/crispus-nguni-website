import Link from "next/link";
import {
  Apple,
  BookOpenCheck,
  CalendarDays,
  CalendarRange,
  Calculator,
  CheckSquare2,
  ChevronDown,
  Database,
  FolderKanban,
  GraduationCap,
  NotebookPen,
  ShieldCheck,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";

const links = [
  ["Overview", "/dashboard/workspace", "overview", CalendarDays],
  ["Tasks", "/dashboard/workspace/tasks", "tasks", CheckSquare2],
  ["Projects", "/dashboard/workspace/projects", "projects", FolderKanban],
  ["Databases", "/dashboard/workspace/databases", "databases", Database],
  ["Pages", "/dashboard/workspace/pages", "pages", NotebookPen],
  ["Academics", "/dashboard/workspace/academics", "academics", GraduationCap],
  ["Learning tools", "/dashboard/workspace/learning", "learning", BookOpenCheck],
  ["Calculations", "/dashboard/workspace/calculations", "calculations", Calculator],
  ["Calendar", "/dashboard/workspace/calendar", "calendar", CalendarRange],
  ["Finance", "/dashboard/workspace/finance", "finance", WalletCards],
  ["Nutrition", "/dashboard/workspace/nutrition", "nutrition", Apple],
  ["Security", "/dashboard/workspace/security", "security", ShieldCheck],
  ["Intelligence", "/dashboard/workspace/intelligence", "intelligence", Sparkles],
] as const;

type WorkspaceSection = (typeof links)[number][2];

function WorkspaceLinks({ active }: { active: WorkspaceSection }) {
  return <>
    {links.map(([label, href, key, Icon]) => (
      <Link
        key={key}
        href={href}
        aria-current={active === key ? "page" : undefined}
        className={`inline-flex min-h-11 min-w-0 items-center gap-2 rounded-xl border px-3 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441] sm:text-sm ${active === key ? "border-[#D9A441]/40 bg-[#D9A441]/15 text-[#F2CF86]" : "border-white/10 bg-white/[0.03] text-white/65 hover:bg-white/[0.08] hover:text-white"}`}
      >
        <Icon size={15} aria-hidden="true" className="shrink-0" />
        <span className="truncate">{label}</span>
      </Link>
    ))}
  </>;
}

export function WorkspaceSectionNav({ active }: { active: WorkspaceSection }) {
  const activeLabel = links.find(([, , key]) => key === active)?.[0] ?? "Overview";

  return (
    <LiquidLensSurface intensity="subtle" className="min-w-0 p-1.5">
      <nav aria-label="Personal workspace">
        <details className="group xl:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-sm text-white/75 outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-[#D9A441] [&::-webkit-details-marker]:hidden">
            <span className="font-medium">Workspace</span>
            <span className="min-w-0 flex-1 truncate text-xs text-white/45">{activeLabel}</span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-white/45 transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid grid-cols-2 gap-1.5 border-t border-white/[.08] p-2 sm:grid-cols-3">
            <WorkspaceLinks active={active} />
          </div>
        </details>

        <div className="hidden flex-wrap items-center gap-1.5 xl:flex">
          <WorkspaceLinks active={active} />
        </div>
      </nav>
    </LiquidLensSurface>
  );
}
