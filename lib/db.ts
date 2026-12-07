import { PrismaClient } from "@prisma/client";

/**
 * One Prisma client per server process. Caching it on `globalThis` survives
 * Next.js hot reloads in development and module re-evaluation on Vercel's
 * serverless runtime, so invocations reuse a pool instead of opening new ones.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

globalForPrisma.prisma = prisma;
