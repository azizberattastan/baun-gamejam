// Etkinlik aşamaları tarihlerden hesaplanır; hiçbir aşama kodda sabit değildir.

export type PhaseKey = "upcoming" | "applications" | "review" | "training" | "jam" | "judging" | "completed";

type Dates = {
  applicationStart: Date;
  applicationEnd: Date;
  trainingStart: Date | null;
  trainingEnd: Date | null;
  jamStart: Date | null;
  jamEnd: Date | null;
  resultsAt: Date | null;
};

export function currentPhase(e: Dates, now = new Date()): PhaseKey {
  if (now < e.applicationStart) return "upcoming";
  if (now <= e.applicationEnd) return "applications";
  if (e.trainingStart && now < e.trainingStart) return "review";
  if (e.trainingStart && e.trainingEnd && now <= e.trainingEnd) return "training";
  if (e.jamStart && now < e.jamStart) return "training";
  if (e.jamStart && e.jamEnd && now <= e.jamEnd) return "jam";
  if (e.resultsAt && now < e.resultsAt) return "judging";
  return "completed";
}

export const PHASE_META: Record<PhaseKey, { label: string; level: string }> = {
  upcoming: { label: "Yakında", level: "LVL 0" },
  applications: { label: "Başvurular Açık", level: "LVL 1" },
  review: { label: "Değerlendirme", level: "LVL 2" },
  training: { label: "Eğitim Kampı", level: "LVL 3" },
  jam: { label: "Game Jam", level: "LVL 4" },
  judging: { label: "Jüri Değerlendirmesi", level: "LVL 5" },
  completed: { label: "Tamamlandı", level: "GG" },
};

/** Geri sayımın hedefi: sıradaki önemli an. */
export function nextMilestone(e: Dates, now = new Date()): { label: string; at: Date } | null {
  const list: [string, Date | null][] = [
    ["Başvurular açılıyor", e.applicationStart],
    ["Başvurular kapanıyor", e.applicationEnd],
    ["Eğitim kampı başlıyor", e.trainingStart],
    ["Game Jam başlıyor", e.jamStart],
    ["Teslim süresi doluyor", e.jamEnd],
    ["Sonuçlar açıklanıyor", e.resultsAt],
  ];
  for (const [label, at] of list) if (at && at > now) return { label, at };
  return null;
}

export const fmtDate = (d: Date | null | undefined, withTime = false) =>
  d
    ? new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
        ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
        timeZone: "Europe/Istanbul",
      }).format(d)
    : "—";
