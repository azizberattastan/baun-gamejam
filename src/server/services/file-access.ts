import "server-only";
import { db } from "@/lib/db";
import { hasEventRole } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";

/**
 * Özel dosyaya (transkript) erişim kuralı — kabul testi 06, "başkasının transkripti":
 *  - dosyanın sahibi, veya
 *  - dosyanın bağlı olduğu başvurunun etkinliğinde ORGANİZATÖR olan kişi, veya
 *  - sistem yöneticisi.
 * Diğer herkes için (giriş yapmamış ziyaretçi dahil) dosya "yok"tur: varlığı bile sızdırılmaz.
 * Saklama süresi dolup içeriği silinmiş dosya kimseye sunulmaz.
 */
export async function privateFileFor(user: CurrentUser | null, fileId: string) {
  if (!user) return null;
  const file = await db.storedFile.findUnique({
    where: { id: fileId },
    select: { id: true, ownerId: true, kind: true, storedName: true, mimeType: true, originalName: true, purgedAt: true, application: { select: { eventId: true } } },
  });
  if (!file || file.purgedAt || file.kind !== "transcript") return null;
  const allowed = file.ownerId === user.id || user.isSystemAdmin || (!!file.application && hasEventRole(user, file.application.eventId, ["ORGANIZER"]));
  return allowed ? { ...file, viaOwnership: file.ownerId === user.id } : null;
}
