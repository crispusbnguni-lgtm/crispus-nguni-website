export type DashboardLeadGroupCount = Readonly<{
  temperature: string;
  status: string;
  count: number;
}>;

export type DashboardLeadSummary = Readonly<{
  totalLeads: number;
  hotLeads: number;
  qualifiedLeads: number;
  convertedLeads: number;
}>;

/** Aggregate Prisma groupBy counts without loading every lead row into the page. */
export function summarizeDashboardLeadGroups(
  groups: readonly DashboardLeadGroupCount[],
): DashboardLeadSummary {
  return groups.reduce<DashboardLeadSummary>(
    (summary, group) => ({
      totalLeads: summary.totalLeads + group.count,
      hotLeads: summary.hotLeads + (group.temperature === "HOT" ? group.count : 0),
      qualifiedLeads: summary.qualifiedLeads + (group.status === "QUALIFIED" ? group.count : 0),
      convertedLeads: summary.convertedLeads + (group.status === "CONVERTED" ? group.count : 0),
    }),
    { totalLeads: 0, hotLeads: 0, qualifiedLeads: 0, convertedLeads: 0 },
  );
}
