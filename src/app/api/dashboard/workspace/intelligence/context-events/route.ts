import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { normalizeIntelligencePermissions } from "@/lib/personal-intelligence-core";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0" };

/** Return only the explicitly requested, bounded greeting events for this account. */
export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;
  try {
    const requested = new URL(request.url).searchParams.get("sources")?.split(",") ?? [];
    if (!requested.length || requested.some(source => !["exams", "achievements", "appointments", "tasks", "projects", "reminders"].includes(source))) {
      return NextResponse.json({ success: false, message: "Choose supported event sources." }, { status: 400, headers });
    }
    const workspace = requested.some(source => source !== "appointments") ? await prisma.personalWorkspace.findUnique({
      where: { userId: auth.user.id }, select: { id: true, intelligencePermissions: true },
    }) : null;
    const permissions = normalizeIntelligencePermissions(workspace?.intelligencePermissions);
    const unavailableSources = [requested.includes("exams") && !permissions.ACADEMICS ? "exams" : "", requested.includes("achievements") && !permissions.PROJECTS ? "achievements" : "",
      requested.includes("tasks") && !permissions.TASKS ? "tasks" : "", requested.includes("projects") && !permissions.PROJECTS ? "projects" : "",
      requested.includes("reminders") && !permissions.CALENDAR_DIARY ? "reminders" : ""].filter(Boolean);
    const now = Date.now();
    const exams = requested.includes("exams") && permissions.ACADEMICS && workspace ? await prisma.academicActivity.findMany({
      where: {
        workspaceId: workspace.id, kind: "EXAM", archivedAt: null, status: { not: "CANCELLED" },
        startsAt: { lte: new Date(now + 48 * 3_600_000) }, endsAt: { gte: new Date(now - 24 * 3_600_000) },
      },
      select: { id: true, title: true, startsAt: true, endsAt: true, timezone: true },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: 20,
    }) : [];
    const milestones = requested.includes("achievements") && permissions.PROJECTS && workspace ? await prisma.workspaceProjectMilestone.findMany({
      where: { workspaceId: workspace.id, completedAt: { gte: new Date(now - 48 * 3_600_000), lte: new Date(now) }, project: { archivedAt: null } },
      select: { id: true, title: true, completedAt: true }, orderBy: [{ completedAt: "desc" }, { id: "asc" }], take: 20,
    }) : [];
    const appointments = requested.includes("appointments") ? await prisma.consultation.findMany({
      where: { portfolio: { userId: auth.user.id }, status: "CONFIRMED", scheduledAt: { gte: new Date(now - 24 * 3_600_000), lte: new Date(now + 3_600_000) } },
      select: { id: true, scheduledAt: true, durationMinutes: true, timezone: true }, orderBy: [{ scheduledAt: "asc" }, { id: "asc" }], take: 20,
    }) : [];
    const upcoming = { gte: new Date(now - 3600000), lte: new Date(now + 3600000) };
    const tasks = requested.includes("tasks") && permissions.TASKS && workspace ? await prisma.workspaceTask.findMany({
      where: { workspaceId: workspace.id, archivedAt: null, status: { notIn: ["COMPLETED", "CANCELLED"] }, dueAt: upcoming },
      select: { id: true, title: true, dueAt: true }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 20,
    }) : [];
    const projects = requested.includes("projects") && permissions.PROJECTS && workspace ? await prisma.workspaceProject.findMany({
      where: { workspaceId: workspace.id, archivedAt: null, status: { in: ["PLANNED", "ACTIVE"] }, targetAt: upcoming },
      select: { id: true, name: true, targetAt: true }, orderBy: [{ targetAt: "asc" }, { id: "asc" }], take: 20,
    }) : [];
    const reminders = requested.includes("reminders") && permissions.CALENDAR_DIARY && workspace ? await prisma.workspaceReminder.findMany({
      where: { workspaceId: workspace.id, status: "SCHEDULED", remindAt: upcoming },
      select: { id: true, remindAt: true, timezone: true }, orderBy: [{ remindAt: "asc" }, { id: "asc" }], take: 20,
    }) : [];
    return NextResponse.json({ success: true, unavailableSources, events: [...exams.flatMap((exam) => exam.startsAt && exam.endsAt ? [{
      sourceType: "EXAM", sourceId: exam.id, title: exam.title.slice(0, 120),
      startAt: exam.startsAt.toISOString(), endAt: exam.endsAt.toISOString(), timezone: exam.timezone,
    }] : []), ...milestones.flatMap(item => item.completedAt ? [{ sourceType: "WORKSPACE_MILESTONE", sourceId: item.id, title: item.title.slice(0, 120), startAt: item.completedAt.toISOString(), status: "COMPLETED" }] : []),
    ...appointments.map(item => ({ sourceType: "CONSULTATION", sourceId: item.id, title: "Appointment", startAt: item.scheduledAt.toISOString(), endAt: new Date(item.scheduledAt.getTime() + item.durationMinutes * 60_000).toISOString(), timezone: item.timezone })),
    ...tasks.flatMap(item => item.dueAt ? [{ sourceType: "GREETING_TASK", sourceId: item.id, title: item.title.slice(0, 120), startAt: item.dueAt.toISOString() }] : []),
    ...projects.flatMap(item => item.targetAt ? [{ sourceType: "GREETING_PROJECT", sourceId: item.id, title: item.name.slice(0, 120), startAt: item.targetAt.toISOString() }] : []),
    ...reminders.map(item => ({ sourceType: "GREETING_REMINDER", sourceId: item.id, title: "Workspace reminder", startAt: item.remindAt.toISOString(), timezone: item.timezone }))] }, { headers });
  } catch {
    return NextResponse.json({ success: false, message: "Context events are temporarily unavailable." }, { status: 503, headers });
  }
}
