import test from "node:test";
import assert from "node:assert/strict";
import { summarizeDashboardLeadGroups } from "../src/lib/lead-dashboard-summary.ts";

test("dashboard metrics aggregate every group while keeping recent rows bounded separately", () => {
  assert.deepEqual(
    summarizeDashboardLeadGroups([
      { temperature: "HOT", status: "NEW", count: 2 },
      { temperature: "HOT", status: "QUALIFIED", count: 1 },
      { temperature: "WARM", status: "QUALIFIED", count: 3 },
      { temperature: "COLD", status: "CONVERTED", count: 4 },
    ]),
    { totalLeads: 10, hotLeads: 3, qualifiedLeads: 4, convertedLeads: 4 },
  );
});

test("empty dashboard aggregates are zero", () => {
  assert.deepEqual(summarizeDashboardLeadGroups([]), { totalLeads: 0, hotLeads: 0, qualifiedLeads: 0, convertedLeads: 0 });
});
