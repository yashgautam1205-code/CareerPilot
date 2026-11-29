import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

const globalForPrisma = globalThis as unknown as { careerPilotPrisma?: PrismaClient };

let prisma: PrismaClient | undefined;

export function getPrismaClient(): PrismaClient | undefined {
  if (!env.databaseUrl) return undefined;
  if (prisma) return prisma;
  if (globalForPrisma.careerPilotPrisma) {
    prisma = globalForPrisma.careerPilotPrisma;
  } else {
    prisma = new PrismaClient();
    globalForPrisma.careerPilotPrisma = prisma;
  }
  return prisma;
}

export async function connectDatabase(): Promise<{ configured: boolean; connected: boolean }> {
  const client = getPrismaClient();
  if (!client) return { configured: false, connected: false };

  try {
    await client.$connect();
    return { configured: true, connected: true };
  } catch (error) {
    console.error('PostgreSQL connection failed.');
    return { configured: true, connected: false };
  }
}

export async function disconnectDatabase(): Promise<void> {
  const client = getPrismaClient();
  if (!client) return;
  await client.$disconnect();
}
