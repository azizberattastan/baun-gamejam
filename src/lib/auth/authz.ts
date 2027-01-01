import "server-only";
import type { EventRole } from "@prisma/client";
import type { CurrentUser } from "./session";
import { ForbiddenError } from "@/lib/errors";

/**
 * Sunucu tarafı yetki kontrolü. Arayüzde buton gizlemek güvenlik değildir;
 * her sunucu işlemi bu fonksiyonlarla tekrar kontrol eder.
 */
export function hasEventRole(user: CurrentUser | null, eventId: string, roles: EventRole[]): boolean {
  if (!user) return false;
  if (user.isSystemAdmin) return true;
  return user.memberships.some((m) => m.eventId === eventId && roles.includes(m.role));
}

export function assertEventRole(user: CurrentUser | null, eventId: string, roles: EventRole[]) {
  if (!hasEventRole(user, eventId, roles)) throw new ForbiddenError();
}

export function organizedEventIds(user: CurrentUser): string[] | "ALL" {
  if (user.isSystemAdmin) return "ALL";
  return user.memberships.filter((m) => m.role === "ORGANIZER").map((m) => m.eventId);
}

export const ROLE_LABELS: Record<EventRole | "ADMIN" | "APPLICANT", string> = {
  ADMIN: "Sistem Yöneticisi",
  ORGANIZER: "Organizatör",
  INSTRUCTOR: "Eğitmen",
  ASSISTANT_INSTRUCTOR: "Yardımcı Eğitmen",
  JURY: "Jüri",
  PARTICIPANT: "Katılımcı",
  APPLICANT: "Başvuru Sahibi",
};
