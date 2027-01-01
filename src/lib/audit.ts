import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

/** Kritik işlemleri denetim kaydına yazar. Gizli veri (şifre, token, transkript) meta'ya konmaz. */
export async function audit(
  entry: { actorId?: string | null; action: string; entity: string; entityId?: string; meta?: Prisma.InputJsonValue; ip?: string },
  tx: Tx = db,
) {
  await tx.auditLog.create({ data: { ...entry, actorId: entry.actorId ?? null } });
}
