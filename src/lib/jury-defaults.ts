/**
 * Yeni etkinliğe eklenen varsayılan jüri kriterleri ve ödül kategorileri. Yalnızca başlangıç
 * değeridir: organizatör hepsini panelden değiştirebilir; önceki etkinlikten kopyalanırsa onunkiler gelir.
 */
import type { AwardKindRule } from "./jury-rules";

export const DEFAULT_JURY_CRITERIA = [
  { name: "Oynanış ve eğlence", description: "Oyun akıcı mı, tekrar oynama isteği uyandırıyor mu?", weight: 35, minScore: 0, maxScore: 10 },
  { name: "Temaya uyum", description: "Yarışma teması oyunun merkezinde mi?", weight: 25, minScore: 0, maxScore: 10 },
  { name: "Görsel ve işitsel tasarım", description: "Görsel bütünlük, animasyon, ses ve müzik.", weight: 20, minScore: 1, maxScore: 5 },
  { name: "Özgünlük", description: "Fikir ya da mekanik ne kadar yeni?", weight: 10, minScore: 0, maxScore: 10 },
  { name: "Teknik kalite", description: "Hatasızlık, performans ve cila.", weight: 10, minScore: 0, maxScore: 10 },
];

/** `criterion`: kriter birinciliği ödülünün bağlı olduğu kriterin adı. */
export const DEFAULT_AWARD_CATEGORIES: { name: string; description: string; kind: AwardKindRule; criterion?: string; places?: number }[] = [
  { name: "Game Jam Şampiyonları", description: "Jüri puanına göre ilk üç oyun.", kind: "RANKING", places: 3 },
  { name: "En İyi Görsel Tasarım", description: "Görsel ve işitsel tasarım kriterinde en yüksek ortalama.", kind: "CRITERION", criterion: "Görsel ve işitsel tasarım" },
  { name: "En Özgün Fikir", description: "Özgünlük kriterinde en yüksek ortalama.", kind: "CRITERION", criterion: "Özgünlük" },
  { name: "Halkın Favorisi", description: "Ziyaretçi oylamasında en çok oyu alan oyun.", kind: "PUBLIC_VOTE" },
  { name: "Jüri Özel Ödülü", description: "Jürinin sıralamadan bağımsız olarak öne çıkardığı oyun.", kind: "SPECIAL" },
];
