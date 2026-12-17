import "server-only";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type OrderTransaction = Prisma.TransactionClient;
type OrderScope =
  | "education"
  | "experience"
  | "insight"
  | "project"
  | "service"
  | "skill"
  | "testimonial";

/**
 * Serializes order-related writes for one portfolio and one content model.
 * The xact lock is acquired before order reads and released on commit/rollback.
 */
export async function withPortfolioContentOrder<T>(
  portfolioId: string,
  scope: OrderScope,
  operation: (tx: OrderTransaction) => Promise<T>,
): Promise<T> {
  const lockKey = `crispus:portfolio-content-order:${portfolioId}:${scope}`;
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
      `;
      return operation(tx);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 10_000,
    },
  );
}

export type { OrderScope };
