import type {
  ReplyAuthorRole,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from "@prisma/client";

export interface TicketCreatedNotificationPayload {
  ticketId: string;
  ticketCode: string;
  customerId: string;
  circuitId: string | null;
  category: TicketCategory;
  priority: TicketPriority;
  subject: string;
  picContact: string;
  createdAt: Date;
}

export interface TicketRepliedNotificationPayload {
  ticketId: string;
  ticketCode: string;
  customerId: string;
  replyId: string;
  authorRole: ReplyAuthorRole;
  authorName: string;
  message: string;
  status: TicketStatus;
  createdAt: Date;
}

export interface CircuitLinkDownNotificationPayload {
  alertId: string;
  circuitId: string;
  customerId: string;
  cactiGraphId: number;
  displayName: string;
  startedAt: Date;
  triggeredAt: Date;
  message: string;
}

export interface CircuitRecoveredNotificationPayload {
  alertId: string;
  circuitId: string;
  customerId: string;
  cactiGraphId: number;
  displayName: string;
  startedAt: Date;
  resolvedAt: Date;
  message: string;
}

export interface NotificationHooks {
  onTicketCreated(payload: TicketCreatedNotificationPayload): Promise<void>;
  onTicketReplied(payload: TicketRepliedNotificationPayload): Promise<void>;
  onCircuitLinkDown(payload: CircuitLinkDownNotificationPayload): Promise<void>;
  onCircuitRecovered(payload: CircuitRecoveredNotificationPayload): Promise<void>;
}

/**
 * Extension point for future outbound notifications (WhatsApp, Telegram, Email).
 * Default handlers are safe async no-ops that can be overridden per environment.
 */
export const notificationHooks: NotificationHooks = {
  async onTicketCreated() {
    return undefined;
  },
  async onTicketReplied() {
    return undefined;
  },
  async onCircuitLinkDown() {
    return undefined;
  },
  async onCircuitRecovered() {
    return undefined;
  },
};

/**
 * Executes a notification hook safely so downstream transport errors never break core DB writes.
 */
export async function notifySafely<T>(
  hook: (payload: T) => Promise<void>,
  payload: T
): Promise<void> {
  try {
    await hook(payload);
  } catch (error) {
    console.error("[notifications] Hook execution failed:", error);
  }
}
