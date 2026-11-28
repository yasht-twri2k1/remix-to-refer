import type { ExperimentAssignment, PrismaClient } from '@prisma/client';
import { VARIANTS, variantFor, type Variant } from '@r2r/shared';

/**
 * Server-side, deterministic, sticky assignment.
 * First call inserts the row; later calls return the stored row, so changing the hash or split
 * later never silently moves existing users. A forced call on an existing auto session is honoured
 * by re-writing the row as forced (and therefore excluded from metrics from then on).
 */
export async function assignVariant(
  prisma: PrismaClient,
  experimentKey: string,
  sessionId: string,
  forceVariant?: string | null,
  isSynthetic = false,
): Promise<ExperimentAssignment> {
  if (forceVariant && !VARIANTS.includes(forceVariant as Variant)) throw new Error(`Unknown variant "${forceVariant}"`);
  const existing = await prisma.experimentAssignment.findUnique({ where: { sessionId_experimentKey: { sessionId, experimentKey } } });
  if (existing) {
    if (forceVariant && (existing.variant !== forceVariant || !existing.isForced)) {
      // Re-forcing contaminates the session, so it is marked forced (excluded) permanently.
      return prisma.experimentAssignment.update({
        where: { sessionId_experimentKey: { sessionId, experimentKey } },
        data: { variant: forceVariant, isForced: true },
      });
    }
    return existing;
  }
  const variant = forceVariant ?? variantFor(experimentKey, sessionId);
  // upsert-like: insert, ignore race, read back
  await prisma.experimentAssignment.createMany({
    data: [{ sessionId, experimentKey, variant, isForced: Boolean(forceVariant), isSynthetic }],
    skipDuplicates: true,
  });
  return prisma.experimentAssignment.findUniqueOrThrow({ where: { sessionId_experimentKey: { sessionId, experimentKey } } });
}
