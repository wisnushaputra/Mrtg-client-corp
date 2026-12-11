import type {
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
  Ticket,
  TicketCategory,
  TicketPriority,
  TicketReply,
  TicketStatus,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCustomerOwnsCircuit } from "@/services/customers/service";
import {
  notificationHooks,
  notifySafely,
} from "@/services/notifications/hooks";

const idSchema = z.string().trim().min(1);

const ticketCategorySchema = z.enum([
  "LINK_DOWN",
  "SLOW_CONNECTION",
  "PACKET_LOSS",
  "GRAPH_ISSUE",
  "OTHER",
]);

const ticketPrioritySchema = z.enum(["NORMAL", "URGENT"]);
const ticketStatusSchema = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]);

const createTicketInputSchema = z.object({
  customerId: idSchema,
  circuitId: idSchema.optional(),
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  subject: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  picContact: z.string().trim().min(1).max(100),
});

const adminReplyInputSchema = z.object({
  ticketId: idSchema,
  adminName: z.string().trim().min(1).max(120),
  message: z.string().trim().min(1).max(5000),
  nextStatus: ticketStatusSchema.optional(),
});

export interface TicketWithRelations extends Ticket {
  circuit?: CustomerCircuit | null;
  customer?: CustomerProfile | null;
  replies: TicketReply[];
}

function isPrismaUniqueError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

function isPrismaNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2025"
  );
}

function formatTicketCode(sequenceNumber: number): string {
  return `TKT-${String(sequenceNumber).padStart(4, "0")}`;
}

async function resolveNextTicketNumber(db: PrismaClient): Promise<number> {
  const latest = await db.ticket.findFirst({
    where: { ticketCode: { startsWith: "TKT-" } },
    orderBy: [{ createdAt: "desc" }, { ticketCode: "desc" }],
    select: { ticketCode: true },
  });
  const match = latest ? /^TKT-(\d+)$/.exec(latest.ticketCode) : null;
  return match ? Number(match[1]) + 1 : 1;
}

function computeResolvedAt(
  status: TicketStatus,
  now: Date = new Date()
): Date | null {
  return status === "RESOLVED" ? now : null;
}

/**
 * Creates a customer support ticket with unique TKT-XXXX code, enforces circuit ownership
 * when circuitId is supplied, and triggers notificationHooks.onTicketCreated safely.
 */
export async function createCustomerTicket(
  input: {
    customerId: string;
    circuitId?: string;
    category: TicketCategory;
    priority: TicketPriority;
    subject: string;
    description: string;
    picContact: string;
  },
  db: PrismaClient = prisma
): Promise<TicketWithRelations> {
  const parsed = createTicketInputSchema.parse(input);

  if (parsed.circuitId !== undefined) {
    await assertCustomerOwnsCircuit(parsed.customerId, parsed.circuitId, db);
  }

  const nextNumber = await resolveNextTicketNumber(db);
  let created: TicketWithRelations | null = null;
  const maxAttempts = 5;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const ticketCode = formatTicketCode(nextNumber + attempt);
    try {
      created = (await db.ticket.create({
        data: {
          ticketCode,
          customerId: parsed.customerId,
          circuitId: parsed.circuitId ?? null,
          category: parsed.category,
          priority: parsed.priority,
          status: "OPEN",
          subject: parsed.subject,
          description: parsed.description,
          picContact: parsed.picContact,
        },
        include: {
          circuit: true,
          replies: { orderBy: { createdAt: "asc" } },
        },
      })) as TicketWithRelations;
      break;
    } catch (error) {
      if (isPrismaUniqueError(error) && attempt < maxAttempts - 1) {
        continue;
      }
      throw error;
    }
  }

  if (!created) {
    throw new Error("TICKET_CODE_GENERATION_FAILED");
  }

  await notifySafely(notificationHooks.onTicketCreated, {
    ticketId: created.id,
    ticketCode: created.ticketCode,
    customerId: created.customerId,
    circuitId: created.circuitId,
    category: created.category,
    priority: created.priority,
    subject: created.subject,
    picContact: created.picContact,
    createdAt: created.createdAt,
  });

  return created;
}

/**
 * Lists tickets owned by a customer, optionally filtered by status.
 */
export async function listCustomerTickets(
  customerId: string,
  status?: TicketStatus,
  db: PrismaClient = prisma
): Promise<TicketWithRelations[]> {
  const validCustomerId = idSchema.parse(customerId);
  const validStatus =
    status !== undefined ? ticketStatusSchema.parse(status) : undefined;

  return (await db.ticket.findMany({
    where: {
      customerId: validCustomerId,
      ...(validStatus ? { status: validStatus } : {}),
    },
    include: {
      circuit: true,
      replies: { orderBy: { createdAt: "asc" } },
    },
    orderBy: [{ createdAt: "desc" }],
  })) as TicketWithRelations[];
}

/**
 * Fetches a single ticket detail for a customer (anti-IDOR: throws TICKET_NOT_FOUND for foreign IDs).
 */
export async function getCustomerTicketDetail(
  customerId: string,
  ticketId: string,
  db: PrismaClient = prisma
): Promise<TicketWithRelations> {
  const validCustomerId = idSchema.safeParse(customerId);
  const validTicketId = idSchema.safeParse(ticketId);
  if (!validCustomerId.success || !validTicketId.success) {
    throw new Error("TICKET_NOT_FOUND");
  }

  const ticket = (await db.ticket.findFirst({
    where: {
      id: validTicketId.data,
      customerId: validCustomerId.data,
    },
    include: {
      circuit: true,
      replies: { orderBy: { createdAt: "asc" } },
    },
  })) as TicketWithRelations | null;

  if (!ticket) {
    throw new Error("TICKET_NOT_FOUND");
  }

  return ticket;
}

/**
 * Lists all customer tickets for the Admin NOC queue, optionally filtered by status.
 */
export async function listAdminTickets(
  status?: TicketStatus,
  db: PrismaClient = prisma
): Promise<TicketWithRelations[]> {
  const validStatus =
    status !== undefined ? ticketStatusSchema.parse(status) : undefined;

  return (await db.ticket.findMany({
    where: validStatus ? { status: validStatus } : undefined,
    include: {
      customer: true,
      circuit: true,
      replies: { orderBy: { createdAt: "asc" } },
    },
    orderBy: [{ createdAt: "desc" }],
  })) as TicketWithRelations[];
}

/**
 * Updates ticket status from Admin NOC, setting resolvedAt on RESOLVED and clearing it if reopened.
 */
export async function updateAdminTicketStatus(
  ticketId: string,
  status: TicketStatus,
  db: PrismaClient = prisma
): Promise<TicketWithRelations> {
  const validTicketId = idSchema.parse(ticketId);
  const validStatus = ticketStatusSchema.parse(status);

  try {
    return (await db.ticket.update({
      where: { id: validTicketId },
      data: {
        status: validStatus,
        resolvedAt: computeResolvedAt(validStatus),
      },
      include: {
        customer: true,
        circuit: true,
        replies: { orderBy: { createdAt: "asc" } },
      },
    })) as TicketWithRelations;
  } catch (error) {
    if (isPrismaNotFoundError(error)) {
      throw new Error("TICKET_NOT_FOUND");
    }
    throw error;
  }
}

/**
 * Appends an Admin NOC reply to a ticket, optionally transitions status/resolvedAt,
 * and invokes notificationHooks.onTicketReplied safely.
 */
export async function addAdminTicketReply(
  ticketId: string,
  adminName: string,
  message: string,
  nextStatus?: TicketStatus,
  db: PrismaClient = prisma
): Promise<TicketWithRelations> {
  const parsed = adminReplyInputSchema.parse({
    ticketId,
    adminName,
    message,
    nextStatus,
  });

  const executeReply = async (tx: PrismaClient) => {
    const existing = await tx.ticket.findUnique({
      where: { id: parsed.ticketId },
    });
    if (!existing) {
      throw new Error("TICKET_NOT_FOUND");
    }

    const reply = await tx.ticketReply.create({
      data: {
        ticketId: parsed.ticketId,
        authorRole: "ADMIN",
        authorName: parsed.adminName,
        message: parsed.message,
      },
    });

    const updatedTicket = parsed.nextStatus
      ? ((await tx.ticket.update({
          where: { id: parsed.ticketId },
          data: {
            status: parsed.nextStatus,
            resolvedAt: computeResolvedAt(parsed.nextStatus),
          },
          include: {
            customer: true,
            circuit: true,
            replies: { orderBy: { createdAt: "asc" } },
          },
        })) as TicketWithRelations)
      : ((await tx.ticket.findUnique({
          where: { id: parsed.ticketId },
          include: {
            customer: true,
            circuit: true,
            replies: { orderBy: { createdAt: "asc" } },
          },
        })) as TicketWithRelations);

    return { reply, updatedTicket };
  };

  const { reply, updatedTicket } =
    typeof db.$transaction === "function"
      ? await db.$transaction((tx) => executeReply(tx as unknown as PrismaClient))
      : await executeReply(db);

  await notifySafely(notificationHooks.onTicketReplied, {
    ticketId: updatedTicket.id,
    ticketCode: updatedTicket.ticketCode,
    customerId: updatedTicket.customerId,
    replyId: reply.id,
    authorRole: reply.authorRole,
    authorName: reply.authorName,
    message: reply.message,
    status: updatedTicket.status,
    createdAt: reply.createdAt,
  });

  return updatedTicket;
}
