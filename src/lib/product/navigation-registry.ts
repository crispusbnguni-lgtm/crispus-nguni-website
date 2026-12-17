export const DASHBOARD_NAVIGATION = [
  { label: "Overview", href: "/dashboard", number: "01", group: "workspace" },
  { label: "My Workspace", href: "/dashboard/workspace", number: "02", group: "workspace" },
  { label: "Portfolio", href: "/dashboard/portfolio", number: "03", group: "workspace" },
  { label: "Leads", href: "/dashboard/leads", number: "04", group: "workspace" },
  { label: "Consultations", href: "/dashboard/consultations", number: "05", group: "workspace" },
] as const;

export type DashboardNavigationItem = (typeof DASHBOARD_NAVIGATION)[number];

export function isDashboardNavigationItemActive(href: string, pathname: string | null | undefined) {
  if (!pathname || !pathname.startsWith("/")) return false;
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
