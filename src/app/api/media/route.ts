import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { randomUUID } from "node:crypto";
import { hasPortfolioMediaStructure, portfolioMediaExtension } from "@/lib/portfolio-media-validation";
import { reportOperationalFailure } from "@/lib/observability";

const BUCKET_NAME = "portfolio-media";

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 100 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 20 * 1024 * 1024;
const MAX_MULTIPART_SIZE = MAX_VIDEO_SIZE + 256 * 1024;

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

const ALLOWED_VIDEO_TYPES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
];

const ALLOWED_DOCUMENT_TYPES = [
  "application/pdf",
];

type MediaVisibility = "PRIVATE" | "PUBLIC";

function getMediaType(mimeType: string) {
  if (ALLOWED_IMAGE_TYPES.includes(mimeType)) {
    return "IMAGE" as const;
  }

  if (ALLOWED_VIDEO_TYPES.includes(mimeType)) {
    return "VIDEO" as const;
  }

  if (ALLOWED_DOCUMENT_TYPES.includes(mimeType)) {
    return "DOCUMENT" as const;
  }

  return null;
}

function getMaxSize(
  type: "IMAGE" | "VIDEO" | "DOCUMENT"
) {
  if (type === "IMAGE") {
    return MAX_IMAGE_SIZE;
  }

  if (type === "VIDEO") {
    return MAX_VIDEO_SIZE;
  }

  return MAX_DOCUMENT_SIZE;
}

function sanitizeFileName(fileName: string) {
  return fileName
    .normalize("NFKD")
    .replace(/[^\w.\-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function getVisibility(
  value: FormDataEntryValue | null
): MediaVisibility {
  return value === "PUBLIC" ? "PUBLIC" : "PRIVATE";
}

function isDefinitiveDatabaseRejection(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === "PrismaClientKnownRequestError" &&
    ["P2000", "P2002", "P2003", "P2004", "P2011", "P2012", "P2013", "P2014", "P2016", "P2025"].includes(String(candidate.code));
}

function uploadResponse(media: { id: string; name: string; originalName: string; mimeType: string; size: number; type: string; visibility: MediaVisibility; storagePath: string; altText: string | null }, status = 201) {
  return NextResponse.json({ success: true, message: "File uploaded successfully.", media }, { status });
}

export async function POST(request: Request) {
  const correlationId = randomUUID();
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          message: "You must be logged in.",
        },
        { status: 401 }
      );
    }

    const contentLength = request.headers.get("content-length");
    if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_MULTIPART_SIZE)) {
      return NextResponse.json({ success: false, message: "The upload is larger than the 100 MB application limit." }, { status: 413 });
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ success: false, message: "The upload form could not be read." }, { status: 400 });
    }

    const file = formData.get("file");

    const adminUserId = String(
      formData.get("adminUserId") ?? ""
    ).trim();

    const altText = String(
      formData.get("altText") ?? ""
    ).trim();

    const visibility = getVisibility(
      formData.get("visibility")
    );

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          success: false,
          message: "Please select a file to upload.",
        },
        { status: 400 }
      );
    }

    /*
     * Only SUPER_ADMIN may upload media into
     * another user's portfolio.
     */
    if (
      adminUserId &&
      user.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "You are not authorized to upload media for this user.",
        },
        { status: 403 }
      );
    }

    const targetUserId =
      adminUserId || user.id;

    const portfolio =
      await prisma.portfolioSite.findUnique({
        where: {
          userId: targetUserId,
        },
        select: {
          id: true,
        },
      });

    if (!portfolio) {
      return NextResponse.json(
        {
          success: false,
          message: "Portfolio not found.",
        },
        { status: 404 }
      );
    }

    const mimeType = file.type;

    const mediaType =
      getMediaType(mimeType);

    if (!mediaType) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Unsupported file type. Allowed files are JPG, PNG, WEBP, GIF, MP4, WEBM, MOV, and PDF.",
        },
        { status: 400 }
      );
    }

    const maxSize =
      getMaxSize(mediaType);

    if (file.size < 1 || file.size > maxSize) {
      const limit =
        mediaType === "VIDEO"
          ? "100 MB"
          : mediaType === "IMAGE"
            ? "10 MB"
            : "20 MB";

      return NextResponse.json(
        {
          success: false,
          message: `This file is too large. The maximum size for ${mediaType.toLowerCase()} files is ${limit}.`,
        },
        { status: 400 }
      );
    }

    if (!(await hasPortfolioMediaStructure(file))) {
      return NextResponse.json({ success: false, message: "The file contents do not match a complete supported media format." }, { status: 415 });
    }

    const extension = portfolioMediaExtension(mimeType);
    if (!extension) return NextResponse.json({ success: false, message: "This file type is not supported." }, { status: 400 });
    const safeName = sanitizeFileName(file.name).slice(0, 255) || `file.${extension}`;
    const uniqueName = `${randomUUID()}.${extension}`;

    const storagePath =
      `${portfolio.id}/${mediaType.toLowerCase()}/${uniqueName}`;

    const fileBuffer =
      Buffer.from(
        await file.arrayBuffer()
      );

    const { error: uploadError } = await supabaseAdmin.storage
      .from(BUCKET_NAME)
      .upload(storagePath, fileBuffer, { contentType: mimeType, upsert: false });

    if (uploadError) {
      reportOperationalFailure("PORTFOLIO_MEDIA_UPLOAD_FAILED", { cause: uploadError, correlationId });

      return NextResponse.json(
        {
          success: false,
          message:
            "Unable to upload the file to storage.",
        },
        { status: 500 }
      );
    }

    let media;
    try {
      media = await prisma.media.create({
        data: {
          portfolioId: portfolio.id,
          uploadedById: user.id,
          name: safeName,
          originalName: safeName,
          storagePath,
          mimeType,
          size: file.size,
          type: mediaType,
          visibility,
          altText: altText || null,
        },
      });
      return uploadResponse(media);
    } catch (databaseError) {
      reportOperationalFailure("PORTFOLIO_MEDIA_UPLOAD_FAILED", { cause: databaseError, correlationId });
      if (isDefinitiveDatabaseRejection(databaseError)) {
        try {
          const persisted = await prisma.media.findFirst({ where: { storagePath }, select: { id: true, portfolioId: true, uploadedById: true, name: true, originalName: true, mimeType: true, size: true, type: true, visibility: true, storagePath: true, altText: true } });
          if (persisted && persisted.portfolioId === portfolio.id && persisted.uploadedById === user.id) return uploadResponse(persisted);
          if (!persisted) {
            const { error: cleanupError } = await supabaseAdmin.storage.from(BUCKET_NAME).remove([storagePath]);
            if (cleanupError) reportOperationalFailure("PORTFOLIO_MEDIA_UPLOAD_FAILED", { cause: cleanupError, correlationId });
          }
        } catch (reconciliationError) {
          reportOperationalFailure("PORTFOLIO_MEDIA_UPLOAD_FAILED", { cause: reconciliationError, correlationId });
        }
      }
      return NextResponse.json({ success: false, message: "The file could not be added to your media library. If it does not appear after refreshing, try again later." }, { status: 503 });
    }
  } catch (error) {
    reportOperationalFailure("PORTFOLIO_MEDIA_UPLOAD_FAILED", { cause: error, correlationId });

    return NextResponse.json(
      {
        success: false,
        message:
          "Something went wrong while uploading the file.",
      },
      { status: 500 }
    );
  }
}
