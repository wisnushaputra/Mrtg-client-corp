import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../src/lib/prisma";
import { hashPassword } from "../src/services/auth/password";

const seedInputSchema = z.object({
  email: z.string().trim().email("SEED_ADMIN_EMAIL must be a valid email"),
  password: z
    .string()
    .trim()
    .min(8, "SEED_ADMIN_PASSWORD must be at least 8 characters"),
  name: z.string().trim().min(1).default("NOC Admin Passnet"),
});

export type SeedResult =
  | { skipped: true }
  | { skipped: false; adminUserId: string; email: string };

/**
 * Upserts the initial Admin NOC user from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
 * Skips cleanly if either environment variable is unset.
 */
export async function seedAdminUser(options?: {
  email?: string;
  password?: string;
  name?: string;
  db?: PrismaClient;
}): Promise<SeedResult> {
  const rawEmail = (options?.email ?? process.env.SEED_ADMIN_EMAIL)?.trim();
  const rawPassword = (
    options?.password ?? process.env.SEED_ADMIN_PASSWORD
  )?.trim();

  if (!rawEmail || !rawPassword) {
    return { skipped: true };
  }

  const parsed = seedInputSchema.parse({
    email: rawEmail,
    password: rawPassword,
    name: options?.name,
  });

  const normalizedEmail = parsed.email.toLowerCase();
  const passwordHash = await hashPassword(parsed.password);
  const db = options?.db ?? prisma;

  const admin = await db.adminUser.upsert({
    where: { email: normalizedEmail },
    update: {
      name: parsed.name,
      passwordHash,
      isActive: true,
    },
    create: {
      email: normalizedEmail,
      name: parsed.name,
      passwordHash,
      isActive: true,
    },
  });

  return {
    skipped: false,
    adminUserId: admin.id,
    email: admin.email,
  };
}

const isMainEntrypoint = Boolean(
  process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
);

if (isMainEntrypoint) {
  seedAdminUser()
    .then((result) => {
      if (result.skipped) {
        console.info(
          "[seed] SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD not set; skipping AdminUser seed."
        );
      } else {
        console.info(`[seed] Upserted AdminUser ${result.email} (${result.adminUserId}).`);
      }
    })
    .catch((error: unknown) => {
      console.error("[seed] Failed to seed AdminUser:", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
