import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/auth";
import { requireSameOriginApiRequest } from "@/lib/authorization";
import { prisma } from "@/lib/prisma";
import { readBoundedRequestJson } from "@/lib/bounded-request-body";
import { defaultStudioPreferences, parseStudioPreferences } from "@/lib/portfolio-studio-preferences";

export const dynamic = "force-dynamic";
function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
async function owner() {
  const user = await getCurrentUser();
  return user ? prisma.portfolioSite.findUnique({
    where: { userId: user.id }, select: { id: true, studioPreferences: true, analyticsEnabled: true },
  }) : null;
}

export async function GET() {
  try {
    const portfolio = await owner();
    if (!portfolio) return reply({ success: false, message: "Sign in to access your studio." }, 401);
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 29);
    const views = await prisma.portfolioDailyView.findMany({
      where: { portfolioId: portfolio.id, day: { gte: since.toISOString().slice(0, 10) } },
      select: { day: true, count: true }, orderBy: { day: "desc" },
    });
    return reply({
      success: true, preferences: parseStudioPreferences(portfolio.studioPreferences) ?? defaultStudioPreferences(),
      analyticsEnabled: portfolio.analyticsEnabled, views,
    });
  } catch {
    return reply({ success: false, message: "Unable to load professional studio." }, 500);
  }
}

export async function PUT(request: Request) {
  const originError = requireSameOriginApiRequest(request);
  if (originError) return originError;
  try {
    const portfolio = await owner();
    if (!portfolio) return reply({ success: false, message: "Sign in to access your studio." }, 401);
    let body: unknown;
    try { body = await readBoundedRequestJson(request, 8_000); }
    catch { return reply({ success: false, message: "Invalid studio settings." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ success: false }, 400);
    const input = body as Record<string, unknown>;
    const preferences = parseStudioPreferences(input.preferences);
    if (!preferences || typeof input.analyticsEnabled !== "boolean") {
      return reply({ success: false, message: "Invalid studio settings." }, 400);
    }
    await prisma.portfolioSite.update({
      where: { id: portfolio.id },
      data: { studioPreferences: preferences as Prisma.InputJsonObject, analyticsEnabled: input.analyticsEnabled },
    });
    return reply({ success: true });
  } catch {
    return reply({ success: false, message: "Unable to save studio settings." }, 500);
  }
}
