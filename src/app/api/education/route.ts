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

export async function GET(request: Request) {
  try {
    const { portfolio, error } = await getTargetPortfolio(request);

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

    const education = await prisma.education.findMany({
      where: {
        portfolioId: portfolio.id,
      },
      orderBy: [
        {
          sortOrder: "asc",
        },
        {
          startDate: "desc",
        },
      ],
    });

    return NextResponse.json({
      success: true,
      education,
    });
  } catch (error) {
    console.error("Education GET error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to load education.",
      },
      { status: 500 }
    );
  }
}

function parseEducation(body: Record<string, unknown>) {
  const read = (key: string) => typeof body[key] === "string" ? (body[key] as string).trim() : "";
  const institution = read("institution");
  const degree = read("degree");
  const field = read("field");
  const location = read("location");
  const description = read("description");
  const start = read("startDate");
  const end = read("endDate");
  if (!institution || !degree || institution.length > 160 || degree.length > 160 ||
    field.length > 160 || location.length > 160 || description.length > 10_000 ||
    typeof body.current !== "boolean") return null;
  function date(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const result = new Date(value + "T00:00:00.000Z");
    return !Number.isNaN(result.getTime()) && result.toISOString().slice(0, 10) === value ? result : null;
  }
  const startDate = date(start);
  const endDate = !body.current && end ? date(end) : null;
  if (!startDate || (!body.current && end && !endDate) || (endDate && endDate < startDate)) return null;
  return { institution, degree, field: field || null, location: location || null,
    description: description || null, startDate, endDate, current: body.current };
}

async function saveEducation(request: Request, updating: boolean, portfolioId: string) {
  try {
    const parsed = await readPortfolioContentBody(request);
    if (!parsed.success) return parsed.response;
    const body = parsed.value;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const data = parseEducation(body);
    if (!data || (updating && !id)) {
      return NextResponse.json({ success: false, message: "Check the institution, qualification and dates. The end date must follow the start date." }, { status: 400 });
    }
    const education = await withPortfolioContentOrder(portfolioId, "education", async (tx) => {
      if (updating) {
        const existing = await tx.education.findFirst({ where: { id, portfolioId: portfolioId }, select: { id: true } });
        return existing ? tx.education.update({ where: { id: existing.id }, data }) : null;
      }
      const last = await tx.education.findFirst({ where: { portfolioId: portfolioId }, orderBy: { sortOrder: "desc" }, select: { sortOrder: true } });
      return tx.education.create({ data: { ...data, portfolioId: portfolioId, sortOrder: (last?.sortOrder ?? -1) + 1 } });
    });
    if (!education) return NextResponse.json({ success: false, message: "Education record not found." }, { status: 404 });
    return NextResponse.json({ success: true, education, message: updating ? "Education updated successfully." : "Education added successfully." }, { status: updating ? 200 : 201 });
  } catch (error) {
    console.error("Education save error:", error);
    return NextResponse.json({ success: false, message: "Unable to save education. Please retry." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const { portfolio, error } = await getTargetPortfolio(request, true);
    if (error || !portfolio) return error || NextResponse.json({ success: false }, { status: 404 });
    return saveEducation(request, false, portfolio.id);
  } catch {
    return NextResponse.json({ success: false, message: "Unable to save education." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const { portfolio, error } = await getTargetPortfolio(request, true);
    if (error || !portfolio) return error || NextResponse.json({ success: false }, { status: 404 });
    return saveEducation(request, true, portfolio.id);
  } catch {
    return NextResponse.json({ success: false, message: "Unable to save education." }, { status: 500 });
  }
}


export async function PATCH(request: Request) {
  try {
    const { portfolio, error } = await getTargetPortfolio(request, true);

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

    if (body.orderedIds !== undefined) {
      const ids = body.orderedIds;
      if (!Array.isArray(ids) || ids.length > 500 || ids.some(id => typeof id !== "string" || !id) || new Set(ids).size !== ids.length) {
        return NextResponse.json({ success: false, message: "Invalid education order." }, { status: 400 });
      }
      const orderedIds = ids as string[];
      const saved = await withPortfolioContentOrder(portfolio.id, "education", async (tx) => {
        const records = await tx.education.findMany({ where: { portfolioId: portfolio.id }, select: { id: true } });
        const owned = new Set(records.map(record => record.id));
        if (owned.size !== orderedIds.length || orderedIds.some(id => !owned.has(id))) return false;
        for (const [sortOrder, id] of orderedIds.entries()) {
          await tx.education.update({ where: { id }, data: { sortOrder } });
        }
        return true;
      });
      return saved
        ? NextResponse.json({ success: true, message: "Education order saved." })
        : NextResponse.json({ success: false, message: "Education changed in another session. Reload and retry." }, { status: 409 });
    }

    const id = String(body.id ?? "").trim();

    if (!id) {
      return NextResponse.json(
        {
          success: false,
          message: "Education ID is required.",
        },
        { status: 400 }
      );
    }

    const existingEducation = await prisma.education.findFirst({
      where: {
        id,
        portfolioId: portfolio.id,
      },
    });

    if (!existingEducation) {
      return NextResponse.json(
        {
          success: false,
          message: "Education record not found.",
        },
        { status: 404 }
      );
    }

    if (typeof body.current === "boolean") {
      const education = await prisma.education.update({
        where: {
          id: existingEducation.id,
        },
        data: {
          current: body.current,
          endDate: body.current
            ? null
            : existingEducation.endDate,
        },
      });

      return NextResponse.json({
        success: true,
        message: "Education status updated successfully.",
        education,
      });
    }

    if (typeof body.sortOrder === "number") {
      const education = await withPortfolioContentOrder(
        portfolio.id,
        "education",
        (tx) => tx.education.update({
          where: { id: existingEducation.id },
          data: { sortOrder: body.sortOrder as number },
        }),
      );

      return NextResponse.json({
        success: true,
        message: "Education order updated successfully.",
        education,
      });
    }

    return NextResponse.json({
      success: true,
      message: "No changes were requested.",
      education: existingEducation,
    });
  } catch (error) {
    console.error("Education PATCH error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to update education.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { portfolio, error } = await getTargetPortfolio(request, true);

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
          message: "Education ID is required.",
        },
        { status: 400 }
      );
    }

    const existingEducation = await prisma.education.findFirst({
      where: {
        id,
        portfolioId: portfolio.id,
      },
    });

    if (!existingEducation) {
      return NextResponse.json(
        {
          success: false,
          message: "Education record not found.",
        },
        { status: 404 }
      );
    }

    await prisma.education.delete({
      where: {
        id: existingEducation.id,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Education deleted successfully.",
    });
  } catch (error) {
    console.error("Education DELETE error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Unable to delete education.",
      },
      { status: 500 }
    );
  }
}
