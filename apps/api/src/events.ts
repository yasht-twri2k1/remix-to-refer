import { randomUUID } from 'node:crypto';
import type { FunnelEvent, Prisma, PrismaClient } from '@prisma/client';
import type { EventName } from '@r2r/shared';

type Tx = Prisma.TransactionClient | PrismaClient;

export interface InsertEventArgs {
  idempotencyKey?: string;
  sessionId: string;
  ocCardId: string;
  experimentKey: string;
  eventName: EventName;
  referralCode?: string | null;
  creditsUsed?: number;
  properties?: Record<string, unknown>;
  createdAt?: Date;
}

/**
 * Insert a funnel event with ON CONFLICT (idempotency_key) DO NOTHING.
 * variant / is_forced / is_synthetic are copied from the stored assignment, never from the caller.
 * Returns { event, deduplicated }. Throws if the session has no assignment.
 */
export async function insertEvent(tx: Tx, a: InsertEventArgs): Promise<{ event: FunnelEvent; deduplicated: boolean }> {
  const key = a.idempotencyKey ?? randomUUID();
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO funnel_event (id, idempotency_key, session_id, oc_card_id, referral_code, experiment_key,
                              variant, event_name, is_forced, is_synthetic, credits_used, properties, created_at)
    SELECT gen_random_uuid(), ${key}, a.session_id, ${a.ocCardId}, ${a.referralCode ?? null}, a.experiment_key,
           a.variant, ${a.eventName}, a.is_forced, a.is_synthetic, ${a.creditsUsed ?? 0},
           ${JSON.stringify(a.properties ?? {})}::jsonb, ${a.createdAt ?? new Date()}
    FROM experiment_assignment a
    WHERE a.session_id = ${a.sessionId} AND a.experiment_key = ${a.experimentKey}
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id`;
  if (rows[0]) {
    const event = await tx.funnelEvent.findUniqueOrThrow({ where: { id: rows[0].id } });
    return { event, deduplicated: false };
  }
  const existing = await tx.funnelEvent.findUnique({ where: { idempotencyKey: key } });
  if (existing) return { event: existing, deduplicated: true };
  throw new NoAssignmentError();
}

export class NoAssignmentError extends Error {
  constructor() {
    super('No experiment assignment for this session. Call assignVariant first.');
  }
}
