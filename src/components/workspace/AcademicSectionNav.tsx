import Link from "next/link";
import {
  Activity,
  BookOpen,
  BrainCircuit,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  ClipboardList,
  GraduationCap,
  LayoutDashboard,
  Target,
} from "lucide-react";
import { LiquidLensSurface } from "@/components/ui/LiquidLensSurface";

const academicGroups = [
  {
    label: "Academic Intelligence",
    links: [
      { key: "overview", label: "Academic Overview", href: "/dashboard/workspace/academics", icon: LayoutDashboard },
      { key: "grades", label: "Grades Tracker", href: "/dashboard/workspace/academics/grades", icon: ChartNoAxesColumnIncreasing },
      { key: "targets", label: "Academic Targets", href: "/dashboard/workspace/academics/targets", icon: Target },
      { key: "recovery", label: "Recovery Centre", href: "/dashboard/workspace/academics/recovery", icon: Activity },
    ],
  },
  {
    label: "Academic Management",
    links: [
      { key: "courses", label: "Courses", href: "/dashboard/workspace/academics/courses", icon: BookOpen },
      { key: "assignments", label: "Assignments", href: "/dashboard/workspace/academics/assignments", icon: ClipboardList },
      { key: "exams", label: "Examinations", href: "/dashboard/workspace/academics/exams", icon: GraduationCap },
    ],
  },
  {
    label: "Planning & productivity",
    links: [
      { key: "timetable", label: "Timetable", href: "/dashboard/workspace/academics/timetable", icon: CalendarDays },
      { key: "study", label: "Study Planner", href: "/dashboard/workspace/academics/study", icon: BrainCircuit },
    ],
  },
] as const;

type AcademicLink = (typeof academicGroups)[number]["links"][number];
type AcademicSection = AcademicLink["key"];
const allAcademicLinks: AcademicLink[] = academicGroups.flatMap((group) => group.links as readonly AcademicLink[]);

function AcademicLinks({ active }: { active: AcademicSection }) {
  return <>
    {academicGroups.map((group) => (
      <div key={group.label} role="group" aria-label={group.label} className="min-w-0">
        <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[.12em] text-white/40">
          {group.label}
        </p>
        <div className="flex flex-wrap gap-1">
          {group.links.map((item) => {
            const isActive = active === item.key;
            const Icon = item.icon;

            return (
              <Link
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={[
                  "group relative inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-medium sm:px-3 sm:text-sm",
                  "transition-[background,border-color,color,box-shadow] duration-200",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441] focus-visible:ring-offset-2 focus-visible:ring-offset-[#11131b]",
                  isActive
                    ? "border-[#D9A441]/30 bg-gradient-to-b from-[#D9A441]/20 to-[#D9A441]/[0.07] text-[#F5D795] shadow-[inset_0_1px_0_rgba(255,255,255,0.13),0_3px_14px_rgba(217,164,65,0.08)]"
                    : "border-transparent text-white/55 hover:border-white/[0.09] hover:bg-white/[0.055] hover:text-white",
                ].join(" ")}
              >
                <Icon
                  size={16}
                  strokeWidth={isActive ? 2 : 1.7}
                  aria-hidden="true"
                  className={isActive ? "shrink-0 text-[#E8BD69]" : "shrink-0 text-white/45 transition-colors group-hover:text-white/80"}
                />
                <span className="truncate">{item.label}</span>
                {isActive && <span aria-hidden="true" className="absolute inset-x-4 bottom-0 h-px bg-gradient-to-r from-transparent via-[#E8BD69]/70 to-transparent" />}
              </Link>
            );
          })}
        </div>
      </div>
    ))}
  </>;
}

export function AcademicSectionNav({ active }: { active: AcademicSection }) {
  const activeLabel = allAcademicLinks.find((item) => item.key === active)?.label ?? "Academic Overview";

  return (
    <LiquidLensSurface
      intensity="subtle"
      className="overflow-hidden border border-white/[0.09] p-1.5 sm:p-2"
    >
      <nav aria-label="Academic workspace sections">
        <details className="group lg:hidden">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 text-sm text-white/75 outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-[#D9A441] [&::-webkit-details-marker]:hidden">
            <span className="font-medium">Academic sections</span>
            <span className="min-w-0 flex-1 truncate text-xs text-white/45">{activeLabel}</span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-white/45 transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid gap-2 border-t border-white/[.08] p-2 sm:grid-cols-2">
            <AcademicLinks active={active} />
          </div>
        </details>

        <div className="hidden w-full gap-2 lg:grid lg:grid-cols-[1.45fr_1.25fr_1fr]">
          <AcademicLinks active={active} />
        </div>
      </nav>
    </LiquidLensSurface>
  );
}
