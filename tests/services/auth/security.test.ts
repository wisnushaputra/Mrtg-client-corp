import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "@/services/auth/crypto";
import { hashPassword, verifyPassword } from "@/services/auth/password";
import { checkRateLimit, resetRateLimit } from "@/services/auth/rate-limit";
import {
  SESSION_COOKIE_NAME,
  createAdminSession,
  createCustomerSession,
  getSessionFromToken,
  hashSessionToken,
  requireAdminSession,
  requireCustomerSession,
  revokeSessionById,
} from "@/services/auth/session";
import { seedAdminUser } from "../../../prisma/seed";

const { mockCookies } = vi.hoisted(() => ({
  mockCookies: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: mockCookies,
}));

const HEX_KEY_64 =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OTHER_HEX_KEY_64 =
  "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const UTF8_KEY_32 = "passnet-super-secret-32-byte-key!";

type StoredSessionRow = {
  id: string;
  tokenHash: string;
  role: "CUSTOMER" | "ADMIN";
  customerId: string | null;
  adminUserId: string | null;
  encryptedCactiCookie: string | null;
  expiresAt: Date;
  createdAt: Date;
  lastSeenAt: Date;
  customer?: {
    id: string;
    cactiUsername: string;
    companyName: string | null;
    picName: string | null;
    picPhone: string | null;
    isActive: boolean;
  } | null;
  adminUser?: {
    id: string;
    email: string;
    name: string;
    isActive: boolean;
  } | null;
};

function createInMemorySessionDb() {
  const rows = new Map<string, StoredSessionRow>();
  let seq = 1;

  const deleteSpy = vi.fn(async ({ where }: { where: { id: string } }) => {
    const existing = rows.get(where.id);
    if (!existing) {
      const err = new Error("Record not found") as Error & { code?: string };
      err.code = "P2025";
      throw err;
    }
    rows.delete(where.id);
    return existing;
  });

  const db = {
    portalSession: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            tokenHash: string;
            role: "CUSTOMER" | "ADMIN";
            customerId?: string | null;
            adminUserId?: string | null;
            encryptedCactiCookie?: string | null;
            expiresAt: Date;
          };
        }) => {
          const id = `sess_${seq++}`;
          const row: StoredSessionRow = {
            id,
            tokenHash: data.tokenHash,
            role: data.role,
            customerId: data.customerId ?? null,
            adminUserId: data.adminUserId ?? null,
            encryptedCactiCookie: data.encryptedCactiCookie ?? null,
            expiresAt: data.expiresAt,
            createdAt: new Date(),
            lastSeenAt: new Date(),
          };
          rows.set(id, row);
          return row;
        }
      ),
      findUnique: vi.fn(
        async ({ where }: { where: { tokenHash: string } }) => {
          for (const row of rows.values()) {
            if (row.tokenHash === where.tokenHash) {
              return { ...row };
            }
          }
          return null;
        }
      ),
      delete: deleteSpy,
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { lastSeenAt: Date };
        }) => {
          const row = rows.get(where.id);
          if (!row) {
            throw new Error("Not found");
          }
          const updated = { ...row, lastSeenAt: data.lastSeenAt };
          rows.set(where.id, updated);
          return updated;
        }
      ),
    },
    _rows: rows,
    _deleteSpy: deleteSpy,
  };

  return db;
}

describe("Security Primitives & Portal Session Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimit("login:10.0.0.1");
    resetRateLimit("login:10.0.0.2");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  describe("AES-256-GCM crypto", () => {
    it("encrypts and decrypts with 64-hex key and >=32-byte UTF-8 key using iv:tag:cipher format", () => {
      const secretCookie = "Cacti=9f8e7d6c5b4a; path=/cacti; HttpOnly";
      const enc1 = encryptSecret(secretCookie, HEX_KEY_64);
      const enc2 = encryptSecret(secretCookie, HEX_KEY_64);

      expect(enc1).not.toBe(enc2);
      expect(enc1.split(":")).toHaveLength(3);
      expect(decryptSecret(enc1, HEX_KEY_64)).toBe(secretCookie);
      expect(decryptSecret(enc2, HEX_KEY_64)).toBe(secretCookie);

      const encUtf8 = encryptSecret(secretCookie, UTF8_KEY_32);
      expect(decryptSecret(encUtf8, UTF8_KEY_32)).toBe(secretCookie);

      const encEmpty = encryptSecret("", HEX_KEY_64);
      expect(decryptSecret(encEmpty, HEX_KEY_64)).toBe("");
    });

    it("rejects tampered ciphertext, authTag, wrong key, malformed payloads, and short keys", () => {
      const encrypted = encryptSecret("Cacti=valid-session", HEX_KEY_64);
      const [ivHex, tagHex, cipherHex] = encrypted.split(":");

      const flippedCipher =
        (cipherHex[0] === "a" ? "b" : "a") + cipherHex.slice(1);
      expect(() =>
        decryptSecret(`${ivHex}:${tagHex}:${flippedCipher}`, HEX_KEY_64)
      ).toThrow();

      const flippedTag = (tagHex[0] === "a" ? "b" : "a") + tagHex.slice(1);
      expect(() =>
        decryptSecret(`${ivHex}:${flippedTag}:${cipherHex}`, HEX_KEY_64)
      ).toThrow();

      expect(() => decryptSecret(encrypted, OTHER_HEX_KEY_64)).toThrow();
      expect(() => decryptSecret("invalid-payload", HEX_KEY_64)).toThrow();
      expect(() => encryptSecret("hello", "too-short")).toThrow();
      expect(() => decryptSecret(encrypted, "too-short")).toThrow();
    });
  });

  describe("scrypt password hashing", () => {
    it("hashes with unique salts and verifies with timingSafeEqual", async () => {
      const hashA = await hashPassword("Passnet-NOC-2026!");
      const hashB = await hashPassword("Passnet-NOC-2026!");

      expect(hashA).not.toBe(hashB);
      expect(await verifyPassword("Passnet-NOC-2026!", hashA)).toBe(true);
      expect(await verifyPassword("Passnet-NOC-2026!", hashB)).toBe(true);
      expect(await verifyPassword("wrong-password", hashA)).toBe(false);
    });

    it("returns false cleanly on malformed hashes and rejects empty passwords on hash", async () => {
      await expect(hashPassword("")).rejects.toThrow();
      expect(await verifyPassword("anything", "")).toBe(false);
      expect(await verifyPassword("anything", "not-a-scrypt-hash")).toBe(false);
      expect(await verifyPassword("anything", "scrypt:abcd:1234")).toBe(false);
    });
  });

  describe("rate limiter (10 attempts per 15 minutes)", () => {
    it("allows 10 attempts, blocks the 11th with retryAfterSec > 0, and resets after 15m or explicit reset", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-11T04:00:00Z"));

      const key = "login:10.0.0.1";
      for (let i = 0; i < 10; i++) {
        const res = checkRateLimit(key);
        expect(res).toEqual({ allowed: true, retryAfterSec: 0 });
      }

      const blocked = checkRateLimit(key);
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSec).toBeGreaterThan(0);
      expect(blocked.retryAfterSec).toBeLessThanOrEqual(900);

      // Separate key stays unaffected
      expect(checkRateLimit("login:10.0.0.2")).toEqual({
        allowed: true,
        retryAfterSec: 0,
      });

      // Advance 14m59s: still blocked
      vi.advanceTimersByTime(14 * 60 * 1000 + 59 * 1000);
      const stillBlocked = checkRateLimit(key);
      expect(stillBlocked.allowed).toBe(false);
      expect(stillBlocked.retryAfterSec).toBe(1);

      // Advance past 15m window: allowed again
      vi.advanceTimersByTime(1000);
      expect(checkRateLimit(key)).toEqual({ allowed: true, retryAfterSec: 0 });

      // Explicit reset clears counter
      for (let i = 0; i < 10; i++) {
        checkRateLimit(key);
      }
      expect(checkRateLimit(key).allowed).toBe(false);
      resetRateLimit(key);
      expect(checkRateLimit(key)).toEqual({ allowed: true, retryAfterSec: 0 });
    });
  });

  describe("portal session service & fail-closed guarantees", () => {
    it("creates customer and admin sessions with SHA-256 tokenHash and AES-256-GCM cookie", async () => {
      const db = createInMemorySessionDb();

      const created = await createCustomerSession({
        customerId: "cust_1",
        cactiCookie: "Cacti=secret123",
        ttlHours: 8,
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });

      expect(SESSION_COOKIE_NAME).toBe("passnet_session");
      expect(created.rawToken).toHaveLength(64);
      expect(created.session.tokenHash).toBe(hashSessionToken(created.rawToken));
      expect(created.session.tokenHash).not.toBe(created.rawToken);
      expect(created.session.encryptedCactiCookie).not.toContain("secret123");

      const resolved = await getSessionFromToken(created.rawToken, {
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(resolved).toMatchObject({
        id: created.session.id,
        role: "CUSTOMER",
        customerId: "cust_1",
        cactiCookie: "Cacti=secret123",
      });

      const adminCreated = await createAdminSession({
        adminUserId: "admin_1",
        ttlHours: 8,
        db: db as never,
      });
      const adminResolved = await getSessionFromToken(adminCreated.rawToken, {
        db: db as never,
      });
      expect(adminResolved).toMatchObject({
        id: adminCreated.session.id,
        role: "ADMIN",
        adminUserId: "admin_1",
      });
    });

    it("fails closed and deletes the PortalSession row when encryptedCactiCookie decryption fails", async () => {
      const db = createInMemorySessionDb();
      const created = await createCustomerSession({
        customerId: "cust_tamper",
        cactiCookie: "Cacti=will-be-tampered",
        ttlHours: 8,
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });

      // Tamper encryptedCactiCookie in storage
      const stored = db._rows.get(created.session.id)!;
      db._rows.set(created.session.id, {
        ...stored,
        encryptedCactiCookie: `${stored.encryptedCactiCookie!.slice(0, -4)}ffff`,
      });

      const resolved = await getSessionFromToken(created.rawToken, {
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });

      expect(resolved).toBeNull();
      expect(db._deleteSpy).toHaveBeenCalledTimes(1);
      expect(db._deleteSpy).toHaveBeenCalledWith({
        where: { id: created.session.id },
      });
      expect(db._rows.has(created.session.id)).toBe(false);
    });

    it("surfaces missing/invalid SESSION_ENCRYPTION_KEY config error without deleting valid PortalSession rows", async () => {
      const db = createInMemorySessionDb();
      const created = await createCustomerSession({
        customerId: "cust_env_err",
        cactiCookie: "Cacti=keep-me",
        ttlHours: 8,
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });

      vi.stubEnv("DATABASE_URL", "postgresql://u:p@localhost:5432/db");
      vi.stubEnv("CACTI_BASE_URL", "http://10.10.10.20/cacti");
      vi.stubEnv("SESSION_ENCRYPTION_KEY", "too-short");

      await expect(
        getSessionFromToken(created.rawToken, { db: db as never })
      ).rejects.toThrow();

      expect(db._deleteSpy).not.toHaveBeenCalled();
      expect(db._rows.has(created.session.id)).toBe(true);
    });

    it("deletes expired or inactive sessions and supports idempotent revokeSessionById", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-11T04:00:00Z"));

      const db = createInMemorySessionDb();
      const created = await createCustomerSession({
        customerId: "cust_exp",
        cactiCookie: "Cacti=exp",
        ttlHours: 1,
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });

      vi.advanceTimersByTime(60 * 60 * 1000 + 1);
      const expired = await getSessionFromToken(created.rawToken, {
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(expired).toBeNull();
      expect(db._rows.has(created.session.id)).toBe(false);

      // Inactive customer fails closed and deletes session
      const inactiveCust = await createCustomerSession({
        customerId: "cust_inactive",
        cactiCookie: "Cacti=inactive",
        ttlHours: 4,
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      const inactiveRow = db._rows.get(inactiveCust.session.id)!;
      db._rows.set(inactiveCust.session.id, {
        ...inactiveRow,
        customer: {
          id: "cust_inactive",
          cactiUsername: "cust_inactive",
          companyName: "Inactive Corp",
          picName: null,
          picPhone: null,
          isActive: false,
        },
      });
      const inactiveRes = await getSessionFromToken(inactiveCust.rawToken, {
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(inactiveRes).toBeNull();
      expect(db._rows.has(inactiveCust.session.id)).toBe(false);

      // Active session revoked explicitly + idempotent repeat call
      const adminCreated = await createAdminSession({
        adminUserId: "admin_rev",
        ttlHours: 4,
        db: db as never,
      });
      await revokeSessionById(adminCreated.session.id, db as never);
      expect(db._rows.has(adminCreated.session.id)).toBe(false);
      await expect(
        revokeSessionById(adminCreated.session.id, db as never)
      ).resolves.toBeUndefined();
    });

    it("reads Next.js 15 async cookies() in requireCustomerSession and requireAdminSession and enforces role boundaries", async () => {
      const db = createInMemorySessionDb();
      const cust = await createCustomerSession({
        customerId: "cust_cookie",
        cactiCookie: "Cacti=cookie-val",
        ttlHours: 8,
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      const admin = await createAdminSession({
        adminUserId: "admin_cookie",
        ttlHours: 8,
        db: db as never,
      });

      // Missing cookie -> 401
      mockCookies.mockResolvedValue({
        get: () => undefined,
      });
      const unauthCust = await requireCustomerSession({
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(unauthCust).toMatchObject({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
      });

      // Customer cookie -> allowed on customer, 403 on admin
      mockCookies.mockResolvedValue({
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: cust.rawToken } : undefined,
      });
      const okCust = await requireCustomerSession({
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(okCust.ok).toBe(true);
      if (okCust.ok) {
        expect(okCust.session.customerId).toBe("cust_cookie");
        expect(okCust.session.cactiCookie).toBe("Cacti=cookie-val");
      }

      const custAsAdmin = await requireAdminSession({
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(custAsAdmin).toMatchObject({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
      });

      // Admin cookie -> allowed on admin, 403 on customer
      mockCookies.mockResolvedValue({
        get: (name: string) =>
          name === SESSION_COOKIE_NAME ? { value: admin.rawToken } : undefined,
      });
      const okAdmin = await requireAdminSession({
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(okAdmin.ok).toBe(true);
      if (okAdmin.ok) {
        expect(okAdmin.session.adminUserId).toBe("admin_cookie");
      }

      const adminAsCust = await requireCustomerSession({
        db: db as never,
        encryptionKey: HEX_KEY_64,
      });
      expect(adminAsCust).toMatchObject({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
      });
    });
  });

  describe("prisma/seed.ts", () => {
    it("skips cleanly when SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD is missing and upserts AdminUser with scrypt hash when set", async () => {
      const upsertSpy = vi.fn(
        async ({
          create,
        }: {
          where: { email: string };
          update: { name: string; passwordHash: string; isActive: boolean };
          create: {
            email: string;
            name: string;
            passwordHash: string;
            isActive: boolean;
          };
        }) => ({
          id: "admin_seed_1",
          ...create,
        })
      );
      const mockPrisma = {
        adminUser: {
          upsert: upsertSpy,
        },
      };

      const skipped = await seedAdminUser({
        email: "",
        password: "",
        db: mockPrisma as never,
      });
      expect(skipped).toEqual({ skipped: true });
      expect(upsertSpy).not.toHaveBeenCalled();

      const seeded = await seedAdminUser({
        email: "NOC@Passnet.ID",
        password: "strong-noc-password-123",
        db: mockPrisma as never,
      });
      expect(seeded.skipped).toBe(false);
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      const callArg = upsertSpy.mock.calls[0][0];
      expect(callArg.where.email).toBe("noc@passnet.id");
      expect(
        await verifyPassword(
          "strong-noc-password-123",
          callArg.create.passwordHash
        )
      ).toBe(true);
    });
  });
});
