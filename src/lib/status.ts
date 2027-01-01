import type { ApplicationStatus } from "@prisma/client";

type Tone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger";

/** Başvuru durumlarının etiketi, rengi ve katılımcı ilerleme çubuğundaki adımı (1-3). */
export const STATUS_META: Record<ApplicationStatus, { label: string; tone: Tone; step: number }> = {
  SUBMITTED: { label: "Gönderildi", tone: "accent", step: 1 },
  UNDER_REVIEW: { label: "İnceleniyor", tone: "warning", step: 2 },
  ACCEPTED: { label: "Kabul edildi · onay bekliyor", tone: "success", step: 3 },
  CONFIRMED: { label: "Katılım onaylandı", tone: "success", step: 3 },
  DECLINED: { label: "Davet reddedildi", tone: "neutral", step: 3 },
  EXPIRED: { label: "Onay süresi doldu", tone: "danger", step: 3 },
  WAITLISTED: { label: "Yedek listede", tone: "warning", step: 3 },
  REJECTED: { label: "Kabul edilmedi", tone: "danger", step: 3 },
  WITHDRAWN: { label: "Geri çekildi", tone: "neutral", step: 3 },
};
