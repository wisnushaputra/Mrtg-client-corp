import { createHash, randomBytes } from "node:crypto";
import type { PortalSession, PrismaClient } from "@prisma/client";
import { cookies } from "next/headers";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/services/auth/crypto";

export const SESSION_COOKIE_NAME = "passnet_session";

const createCustomerSessionSchema = z.object({
  customerId: z.string().trim().min(1),
  cactiCookie: z.string().min(1),
  ttlHours: z.number().positive().optional(),
  encryptionKey: z.string().min(1).optional(),
});

const createAdminSessionSchema = z.object({
  adminUserId: z.string().trim().min(1),
  ttlHours: z.number().positive().optional(),
});

export interface CustomerSessionSummary {
  id: string;
  cactiUsername: string;
  companyName: string | null;
  picName: string | null;
  picPhone: string | null;
  isActive: boolean;
}

export interface AdminSessionSummary {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
}

export interface CustomerPortalSession {
  id: string;
  role: "CUSTOMER";
  customerId: string;
  cactiCookie: string;
  expiresAt: Date;
  customer: CustomerSessionSummary | null;
}

export interface AdminPortalSession {
  id: string;
  role: "ADMIN";
  adminUserId: string;
  expiresAt: Date;
  adminUser: AdminSessionSummary | null;
}

export type ResolvedPortalSession = CustomerPortalSession | AdminPortalSession;

export interface CreatedSessionResult {
  rawToken: string;
  session: PortalSession;
}

export type SessionGuardResult<TSession> =
  | { ok: true; session: TSession }
  | {
      ok: false;
      status: 401 | 403;
      code: "UNAUTHORIZED" | "FORBIDDEN";
      message: string;
    };

export interface SessionLookupOptions {
  rawToken?: string;
  db?: PrismaClient;
  encryptionKey?: string;
}

function isPrismaNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2025"
  );
}

async function deleteSessionSafely(
  db: PrismaClient,
  id: string
): Promise<void> {
  try {
    await db.portalSession.delete({ where: { id } });
  } catch (error) {
    if (!isPrismaNotFoundError(error)) {
      throw error;
    }
  }
}

/**
 * Computes the SHA-256 hex digest used to store and look up PortalSession tokens.
 */
export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Creates a customer PortalSession with an AES-256-GCM encrypted Cacti cookie.
 */
export async function createCustomerSession(params: {
  customerId: string;
  cactiCookie: string;
  ttlHours?: number;
  db?: PrismaClient;
  encryptionKey?: string;
}): Promise<CreatedSessionResult> {
  const validated = createCustomerSessionSchema.parse({
    customerId: params.customerId,
    cactiCookie: params.cactiCookie,
    ttlHours: params.ttlHours,
    encryptionKey: params.encryptionKey,
  });

  const db = params.db ?? prisma;
  const env =
    validated.ttlHours === undefined || validated.encryptionKey === undefined
      ? getEnv()
      : null;

  const ttlHours = validated.ttlHours ?? env!.SESSION_TTL_HOURS;
  const encryptionKey =
    validated.encryptionKey ?? env!.SESSION_ENCRYPTION_KEY;

  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const encryptedCactiCookie = encryptSecret(
    validated.cactiCookie,
    encryptionKey
  );
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  const session = await db.portalSession.create({
    data: {
      tokenHash,
      role: "CUSTOMER",
      customerId: validated.customerId,
      encryptedCactiCookie,
      expiresAt,
    },
  });

  return { rawToken, session };
}

/**
 * Creates a local Admin NOC PortalSession.
 */
export async function createAdminSession(params: {
  adminUserId: string;
  ttlHours?: number;
  db?: PrismaClient;
}): Promise<CreatedSessionResult> {
  const validated = createAdminSessionSchema.parse({
    adminUserId: params.adminUserId,
    ttlHours: params.ttlHours,
  });

  const db = params.db ?? prisma;
  const ttlHours = validated.ttlHours ?? getEnv().SESSION_TTL_HOURS;
  const rawToken = randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  const session = await db.portalSession.create({
    data: {
      tokenHash,
      role: "ADMIN",
      adminUserId: validated.adminUserId,
      expiresAt,
    },
  });

  return { rawToken, session };
}

/**
 * Resolves and validates a PortalSession from a raw session cookie token.
 * Fails closed: deletes the session row and returns null if expired, inactive,
 * or if encryptedCactiCookie fails AES-256-GCM decryption/authentication.
 */
export async function getSessionFromToken(
  rawToken: string,
  options?: { db?: PrismaClient; encryptionKey?: string }
): Promise<ResolvedPortalSession | null> {
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    return null;
  }

  const db = options?.db ?? prisma;
  const tokenHash = hashSessionToken(rawToken);

  const record = await db.portalSession.findUnique({
    where: { tokenHash },
    include: {
      customer: true,
      adminUser: true,
    },
  });

  if (!record) {
    return null;
  }

  if (record.expiresAt.getTime() <= Date.now()) {
    await deleteSessionSafely(db, record.id);
    return null;
  }

  if (record.role === "CUSTOMER") {
    if (
      !record.customerId ||
      !record.encryptedCactiCookie ||
      (record.customer && !record.customer.isActive)
    ) {
      await deleteSessionSafely(db, record.id);
      return null;
    }

    let cactiCookie: string;
    try {
      const encryptionKey =
        options?.encryptionKey ?? getEnv().SESSION_ENCRYPTION_KEY;
      cactiCookie = decryptSecret(record.encryptedCactiCookie, encryptionKey);
    } catch {
      await deleteSessionSafely(db, record.id);
      return null;
    }

    if (typeof db.portalSession.update === "function") {
      await db.portalSession
        .update({
          where: { id: record.id },
          data: { lastSeenAt: new Date() },
        })
        .catch(() => undefined);
    }

    return {
      id: record.id,
      role: "CUSTOMER",
      customerId: record.customerId,
      cactiCookie,
      expiresAt: record.expiresAt,
      customer: record.customer
        ? {
            id: record.customer.id,
            cactiUsername: record.customer.cactiUsername,
            companyName: record.customer.companyName,
            picName: record.customer.picName,
            picPhone: record.customer.picPhone,
            isActive: record.customer.isActive,
          }
        : null,
    };
  }

  if (!record.adminUserId || (record.adminUser && !record.adminUser.isActive)) {
    await deleteSessionSafely(db, record.id);
    return null;
  }

  if (typeof db.portalSession.update === "function") {
    await db.portalSession
      .update({
        where: { id: record.id },
        data: { lastSeenAt: new Date() },
      })
      .catch(() => undefined);
  }

  return {
    id: record.id,
    role: "ADMIN",
    adminUserId: record.adminUserId,
    expiresAt: record.expiresAt,
    adminUser: record.adminUser
      ? {
          id: record.adminUser.id,
          email: record.adminUser.email,
          name: record.adminUser.name,
          isActive: record.adminUser.isActive,
        }
      : null,
  };
}

/**
 * Revokes a PortalSession by ID. Ignores already-deleted rows.
 */
export async function revokeSessionById(
  id: string,
  db: PrismaClient = prisma
): Promise<void> {
  if (typeof id !== "string" || id.trim().length === 0) {
    return;
  }
  await deleteSessionSafely(db, id);
}

async function resolveCookieToken(
  options?: SessionLookupOptions
): Promise<string | undefined> {
  if (options?.rawToken !== undefined) {
    return options.rawToken;
  }
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value;
}

/**
 * Reads the Next.js 15 async `passnet_session` cookie and requires a CUSTOMER session.
 */
export async function requireCustomerSession(
  options?: SessionLookupOptions
): Promise<SessionGuardResult<CustomerPortalSession>> {
  const rawToken = await resolveCookieToken(options);
  if (!rawToken) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Silakan masuk terlebih dahulu.",
    };
  }

  const session = await getSessionFromToken(rawToken, {
    db: options?.db,
    encryptionKey: options?.encryptionKey,
  });
  if (!session) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Sesi tidak valid atau telah kedaluwarsa.",
    };
  }

  if (session.role !== "CUSTOMER") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Akses ditolak. Khusus akun pelanggan.",
    };
  }

  return { ok: true, session };
}

/**
 * Reads the Next.js 15 async `passnet_session` cookie and requires an ADMIN session.
 */
export async function requireAdminSession(
  options?: SessionLookupOptions
): Promise<SessionGuardResult<AdminPortalSession>> {
  const rawToken = await resolveCookieToken(options);
  if (!rawToken) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Silakan masuk sebagai Admin NOC.",
    };
  }

  const session = await getSessionFromToken(rawToken, {
    db: options?.db,
    encryptionKey: options?.encryptionKey,
  });
  if (!session) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Sesi tidak valid atau telah kedaluwarsa.",
    };
  }

  if (session.role !== "ADMIN") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
    };
  }

  return { ok: true, session };
}
