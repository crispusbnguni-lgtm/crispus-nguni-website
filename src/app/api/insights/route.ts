import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireSameOriginApiRequest } from "@/lib/authorization";
import { readPortfolioContentBody } from "@/lib/portfolio-content-request";
import { withPortfolioContentOrder } from "@/lib/portfolio-content-order";

function getAdminUserId(request: Request) {
  const url = new URL(request.url);
  return url.searchParams.get("adminUserId")?.trim() || "";
}

async function getTargetPortfolio(request: Request, mutation = false) {
  if (mutation) {
    const originResponse = requireSameOriginApiRequest(request);
    if (originResponse) return { user: null, portfolio: null, error: originResponse };
  }
  const user = await getCurrentUser();

  if (!user) {
    return {
      user: null,
      portfolio: null,
      error: NextResponse.json(
        {
          success: false,
          message: "You must be logged in.",
        },
        { status: 401 }
      ),
    };
  }

  const adminUserId = getAdminUserId(request);

  if (adminUserId && user.role !== "SUPER_ADMIN") {
    return {
      user,
      portfolio: null,
      error: NextResponse.json(
        {
          success: false,
          message: "You are not authorized to manage this portfolio.",
        },
        { status: 403 }
      ),
    };
  }

  const targetUserId = adminUserId || user.id;

  const portfolio = await prisma.portfolioSite.findUnique({
    where: {
      userId: targetUserId,
    },
    select: {
      id: true,
      userId: true,
    },
  });

  if (!portfolio) {
    return {
      user,
      portfolio: null,
      error: NextResponse.json(
        {
          success: false,
          message: "Portfolio not found.",
        },
        { status: 404 }
      ),
    };
  }

  return {
    user,
    portfolio,
    error: null,
  };
}

function createSlug(title: string) {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function GET(request: Request) {
  try {
    const { portfolio, error } =
      await getTargetPortfolio(request);

    if (error || !portfolio) {
      return (
        error ||
        NextResponse.json(
          {
            success: false,
            message: "Unable to determine portfolio.",
          },
          { status: 400 }
        )
      );
    }

    const insights = await prisma.insight.findMany({
      where: {
        portfolioId: portfolio.id,
      },
      orderBy: [
        {
          featured: "desc",
        },
        {
          sortOrder: "asc",
        },
        {
          createdAt: "desc",
        },
      ],
    });

    return NextResponse.json({
      success: true,
      insights,
    });
  } catch (error) {
    console.error("Insights GET error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load insights.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { portfolio, error } =
      await getTargetPortfolio(request, true);

    if (error || !portfolio) {
      return (
        error ||
        NextResponse.json(
          {
            success: false,
            message: "Unable to determine portfolio.",
          },
          { status: 400 }
        )
      );
    }

    const parsedBody = await readPortfolioContentBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.value;

    const title = String(body.title ?? "").trim();
    const excerpt = String(body.excerpt ?? "").trim();
    const content = String(body.content ?? "").trim();
    const coverImage = String(body.coverImage ?? "").trim();
    const category = String(body.category ?? "").trim();
    const published = Boolean(body.published);
    const featured = Boolean(body.featured);
    const publishedAtValue = body.publishedAt;

    if (!title || !content) {
      return NextResponse.json(
        {
          success: false,
          message: "Title and content are required.",
        },
        { status: 400 }
      );
    }

    const baseSlug = createSlug(title) || "insight";

    const publishedAt =
      publishedAtValue &&
      !Number.isNaN(Date.parse(String(publishedAtValue)))
        ? new Date(String(publishedAtValue))
        : published
          ? new Date()
          : null;

    const insight = await withPortfolioContentOrder(
      portfolio.id,
      "insight",
      async (tx) => {
        const existingCount = await tx.insight.count({
          where: { portfolioId: portfolio.id, slug: { startsWith: baseSlug } },
        });
        const slug = existingCount === 0 ? baseSlug : `${baseSlug}-${existingCount + 1}`;
        const lastInsight = await tx.insight.findFirst({
          where: { portfolioId: portfolio.id },
          orderBy: { sortOrder: "desc" },
          select: { sortOrder: true },
        });
        return tx.insight.create({
          data: {
            portfolioId: portfolio.id,
            title,
            slug,
            excerpt: excerpt || null,
            content,
            coverImage: coverImage || null,
            category: category || null,
            published,
            featured,
            publishedAt,
            sortOrder: (lastInsight?.sortOrder ?? -1) + 1,
          },
        });
      },
    );

    return NextResponse.json(
      {
        success: true,
        message: "Insight created successfully.",
        insight,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Insights POST error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to create insight.",
      },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const { portfolio, error } =
      await getTargetPortfolio(request, true);

    if (error || !portfolio) {
      return (
        error ||
        NextResponse.json(
          {
            success: false,
            message: "Unable to determine portfolio.",
          },
          { status: 400 }
        )
      );
    }

    const parsedBody = await readPortfolioContentBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.value;

    const id = String(body.id ?? "").trim();
    const title = String(body.title ?? "").trim();
    const excerpt = String(body.excerpt ?? "").trim();
    const content = String(body.content ?? "").trim();
    const coverImage = String(body.coverImage ?? "").trim();
    const category = String(body.category ?? "").trim();
    const published = Boolean(body.published);
    const featured = Boolean(body.featured);
    const publishedAtValue = body.publishedAt;

    if (!id || !title || !content) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Insight ID, title and content are required.",
        },
        { status: 400 }
      );
    }

    const existingInsight = await prisma.insight.findFirst({
      where: {
        id,
        portfolioId: portfolio.id,
      },
    });

    if (!existingInsight) {
      return NextResponse.json(
        {
          success: false,
          message: "Insight not found.",
        },
        { status: 404 }
      );
    }

    const publishedAt =
      publishedAtValue &&
      !Number.isNaN(Date.parse(String(publishedAtValue)))
        ? new Date(String(publishedAtValue))
        : published
          ? existingInsight.publishedAt || new Date()
          : null;

    const insight = await prisma.insight.update({
      where: {
        id: existingInsight.id,
      },
      data: {
        title,
        excerpt: excerpt || null,
        content,
        coverImage: coverImage || null,
        category: category || null,
        published,
        featured,
        publishedAt,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Insight updated successfully.",
      insight,
    });
  } catch (error) {
    console.error("Insights PUT error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to update insight.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const { portfolio, error } =
      await getTargetPortfolio(request, true);

    if (error || !portfolio) {
      return (
        error ||
        NextResponse.json(
          {
            success: false,
            message: "Unable to determine portfolio.",
          },
          { status: 400 }
        )
      );
    }

    const parsedBody = await readPortfolioContentBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.value;

    const id = String(body.id ?? "").trim();

    if (!id) {
      return NextResponse.json(
        {
          success: false,
          message: "Insight ID is required.",
        },
        { status: 400 }
      );
    }

    const result = await withPortfolioContentOrder(
      portfolio.id,
      "insight",
      async (tx) => {
        const existingInsight = await tx.insight.findFirst({
          where: { id, portfolioId: portfolio.id },
        });
        if (!existingInsight) return { kind: "not-found" as const };

        const data: {
          published?: boolean;
          featured?: boolean;
          sortOrder?: number;
          publishedAt?: Date | null;
        } = {};
        if (typeof body.published === "boolean") {
          data.published = body.published;
          data.publishedAt = body.published
            ? existingInsight.publishedAt || new Date()
            : null;
        }
        if (typeof body.featured === "boolean") data.featured = body.featured;
        if (typeof body.sortOrder === "number") data.sortOrder = body.sortOrder;
        if (Object.keys(data).length === 0) {
          return { kind: "unchanged" as const, insight: existingInsight };
        }
        const insight = await tx.insight.update({
          where: { id: existingInsight.id },
          data,
        });
        return { kind: "updated" as const, insight };
      },
    );

    if (result.kind === "not-found") {
      return NextResponse.json(
        { success: false, message: "Insight not found." },
        { status: 404 },
      );
    }
    const insight = result.insight;

    return NextResponse.json({
      success: true,
      message: result.kind === "unchanged" ? "No changes were requested." : "Insight updated successfully.",
      insight,
    });
  } catch (error) {
    console.error("Insights PATCH error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to update insight.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { portfolio, error } =
      await getTargetPortfolio(request, true);

    if (error || !portfolio) {
      return (
        error ||
        NextResponse.json(
          {
            success: false,
            message: "Unable to determine portfolio.",
          },
          { status: 400 }
        )
      );
    }

    const parsedBody = await readPortfolioContentBody(request);
    if (!parsedBody.success) return parsedBody.response;
    const body = parsedBody.value;

    const id = String(body.id ?? "").trim();

    if (!id) {
      return NextResponse.json(
        {
          success: false,
          message: "Insight ID is required.",
        },
        { status: 400 }
      );
    }

    const existingInsight = await prisma.insight.findFirst({
      where: {
        id,
        portfolioId: portfolio.id,
      },
    });

    if (!existingInsight) {
      return NextResponse.json(
        {
          success: false,
          message: "Insight not found.",
        },
        { status: 404 }
      );
    }

    await prisma.insight.delete({
      where: {
        id: existingInsight.id,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Insight deleted successfully.",
    });
  } catch (error) {
    console.error("Insights DELETE error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to delete insight.",
      },
      { status: 500 }
    );
  }
}
