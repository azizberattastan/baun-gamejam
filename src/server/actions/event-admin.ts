"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { emailSchema, fieldErrors, OPTIONAL_FIELD_KEYS } from "@/lib/validation";
import { LAYOUT_SECTIONS, layoutFromForm, parseMoney } from "@/lib/event-layout";
import { deleteFaq, deleteSponsor, saveFaq, saveSponsor, setStudentVerified } from "@/server/services/event-content";
import { sendAbsenceWarnings } from "@/server/services/training";
import {
  activateTheme, addMember, createEvent, parseLocal, removeMember, saveCriteria, saveFields, saveTheme, updateGeneral, updateSchedule,
  type CriterionInput,
} from "@/server/services/event-admin";

const expired: ActionState = { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };
async function actor() {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || undefined).optional();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Geçerli bir renk seçin.");

function done(eventId: string, message: string): ActionState {
  revalidatePath(`/panel/etkinlikler/${eventId}`);
  revalidatePath("/", "layout"); // genel sayfalar da yeni ayarları görsün
  return { ok: true, message };
}

const createSchema = z.object({
  name: text(100).min(4, "Etkinlik adı en az 4 karakter olmalı."),
  year: z.coerce.number().int().min(2020).max(2100),
  copyFromId: optional(40),
});
export async function createEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = createSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: Object.values(fieldErrors(p.error)).flat()[0] ?? "Geçersiz bilgi." };
  let id = "";
  const res = await runAction(async () => {
    const { ip } = await clientInfo();
    id = (await createEvent(user, p.data, ip)).id;
    return { ok: true };
  });
  if (!res.ok) return res;
  redirect(`/panel/etkinlikler/${id}`);
}

const generalSchema = z.object({
  name: text(100).min(4, "Etkinlik adı en az 4 karakter olmalı."),
  year: z.coerce.number().int().min(2020).max(2100),
  tagline: optional(140),
  description: text(3000).min(10, "Açıklama en az 10 karakter olmalı."),
  location: text(200).min(3, "Konum girin."),
  contactEmail: emailSchema,
  contactPhone: optional(30),
  rules: optional(5000),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
});
export async function updateGeneralAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = generalSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: Object.values(fieldErrors(p.error)).flat()[0] ?? "Geçersiz bilgi." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await updateGeneral(user, eventId, p.data, ip);
    return done(eventId, "Genel bilgiler kaydedildi.");
  });
}

const date = (label: string, required = false) =>
  z.string().transform((v, ctx) => {
    const d = parseLocal(v);
    if (!d && (required || v)) ctx.addIssue({ code: "custom", message: `${label} tarihi geçersiz.` });
    return d;
  });
const scheduleSchema = z.object({
  applicationStart: date("Başvuru başlangıç", true),
  applicationEnd: date("Başvuru bitiş", true),
  trainingStart: date("Eğitim başlangıç"), trainingEnd: date("Eğitim bitiş"),
  jamStart: date("Game Jam başlangıç"), jamEnd: date("Game Jam bitiş"),
  resultsAt: date("Sonuç"), themeRevealAt: date("Tema açıklama"),
  jamTheme: optional(120),
  quotaProgrammer: z.coerce.number().int().min(0).max(500),
  quotaDesigner: z.coerce.number().int().min(0).max(500),
  confirmDays: z.coerce.number().int().min(1, "Onay süresi en az 1 gün olmalı.").max(60),
  priorityClassBonus: z.coerce.number().min(0).max(50),
  priorityRejectedBonus: z.coerce.number().min(0).max(50),
  attendanceThreshold: z.coerce.number().int().min(0, "Devam eşiği 0-100 arasında olmalı.").max(100, "Devam eşiği 0-100 arasında olmalı."),
  lateAfterMinutes: z.coerce.number().int().min(0).max(240),
});
export async function updateScheduleAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = scheduleSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: Object.values(fieldErrors(p.error)).flat()[0] ?? "Geçersiz bilgi." };
  const years = fd.getAll("priorityClassYears").map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 6);
  return runAction(async () => {
    const { ip } = await clientInfo();
    await updateSchedule(user, eventId, { ...p.data, applicationStart: p.data.applicationStart!, applicationEnd: p.data.applicationEnd!, priorityClassYears: years, lateCountsAsPresent: fd.get("lateCountsAsPresent") === "on" }, ip);
    return done(eventId, "Takvim, kontenjan ve öncelik ayarları kaydedildi.");
  });
}

const themeSchema = z.object({
  primaryColor: hex, accentColor: hex,
  backgroundStyle: z.enum(["grid", "stars", "plain"]),
  fontFamily: z.enum(["chakra", "grotesk", "pixel"]),
});
export async function saveThemeAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = themeSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: "Tema değerleri geçersiz." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    const file = (name: string) => {
      const f = fd.get(name);
      return f instanceof File && f.size > 0 ? f : null;
    };
    const layout = layoutFromForm(LAYOUT_SECTIONS.map((sec, i) => ({ key: sec.key, position: Number(fd.get(`pos_${sec.key}`) ?? i + 1), visible: fd.get(`show_${sec.key}`) === "on" })));
    await saveTheme(user, eventId, p.data, ip, {
      // Düzen alanları formda yoksa (eski form) etkin temanın düzeni korunur.
      layout: fd.has("layoutForm") ? layout : undefined,
      logo: file("logo"), cover: file("cover"), removeLogo: fd.get("removeLogo") === "on", removeCover: fd.get("removeCover") === "on",
    });
    return done(eventId, "Yeni tema sürümü kaydedildi ve etkinleştirildi.");
  });
}
export async function activateThemeAction(eventId: string, themeId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await activateTheme(user, eventId, themeId, ip);
    return done(eventId, "Tema etkinleştirildi.");
  });
}

export async function saveFieldsAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const fields = OPTIONAL_FIELD_KEYS.map((key) => ({ key, visible: fd.get(`visible:${key}`) === "on", required: fd.get(`required:${key}`) === "on" }));
  return runAction(async () => {
    const { ip } = await clientInfo();
    await saveFields(user, eventId, fields, ip);
    return done(eventId, "Başvuru formu alanları güncellendi.");
  });
}

const criterionSchema = z.object({
  id: optional(40),
  name: text(80).min(2, "Kriter adı en az 2 karakter olmalı."),
  weight: z.coerce.number().min(0).max(100),
  maxScore: z.coerce.number().int().min(1, "En yüksek puan en az 1 olmalı.").max(100),
  remove: z.boolean(),
});
export async function saveCriteriaAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const names = fd.getAll("name").map(String);
  const items: CriterionInput[] = [];
  for (let i = 0; i < names.length; i++) {
    if (!names[i].trim() && !fd.getAll("id")[i]) continue; // boş bırakılan "yeni kriter" satırı
    const p = criterionSchema.safeParse({
      id: String(fd.getAll("id")[i] ?? ""), name: names[i], weight: fd.getAll("weight")[i], maxScore: fd.getAll("maxScore")[i],
      remove: fd.getAll("remove").includes(String(fd.getAll("id")[i] ?? "")) && !!fd.getAll("id")[i],
    });
    if (!p.success) return { ok: false, message: Object.values(fieldErrors(p.error)).flat()[0] ?? "Kriter bilgisi geçersiz." };
    items.push(p.data);
  }
  return runAction(async () => {
    const { ip } = await clientInfo();
    await saveCriteria(user, eventId, items, ip);
    return done(eventId, "Kriterler kaydedildi; puanlar yeniden hesaplandı.");
  });
}

const memberSchema = z.object({
  email: emailSchema,
  firstName: optional(60), lastName: optional(60), title: optional(80),
  role: z.enum(["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY"]),
});
export async function addMemberAction(eventId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  const p = memberSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { ok: false, message: Object.values(fieldErrors(p.error)).flat()[0] ?? "Geçersiz bilgi." };
  return runAction(async () => {
    const { ip } = await clientInfo();
    await addMember(user, eventId, p.data, ip);
    return done(eventId, "Üye eklendi ve e-postayla bilgilendirildi.");
  });
}
export async function removeMemberAction(eventId: string, memberId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await removeMember(user, eventId, memberId, ip);
    return done(eventId, "Üye çıkarıldı.");
  });
}

// ─────────────────────────── Sponsorlar ve SSS ───────────────────────────

const fstr = (fd: FormData, name: string, max: number) => String(fd.get(name) ?? "").trim().slice(0, max);

export async function saveSponsorAction(eventId: string, sponsorId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const cashRaw = fstr(fd, "cashAmount", 20), kindRaw = fstr(fd, "inKindValue", 20);
    const cash = parseMoney(cashRaw), kind = parseMoney(kindRaw);
    if ((cashRaw && cash === null) || (kindRaw && kind === null)) return { ok: false, message: "Tutarı 1250 ya da 1.250,50 biçiminde gir." };
    const logo = fd.get("logo");
    await saveSponsor(user, eventId, sponsorId, {
      name: fstr(fd, "name", 120), tier: fstr(fd, "tier", 60) || "Destekçi", url: fstr(fd, "url", 200) || null,
      sortOrder: Number(fstr(fd, "sortOrder", 5) || 0), isPublic: fd.get("isPublic") === "on",
      cashAmount: cash, inKindNote: fstr(fd, "inKindNote", 300) || null, inKindValue: kind,
    }, logo instanceof File && logo.size > 0 ? logo : null, fd.get("removeLogo") === "on", ip);
    revalidatePath("/panel/butce");
    return done(eventId, sponsorId ? "Sponsor güncellendi." : "Sponsor eklendi.");
  });
}

export async function deleteSponsorAction(eventId: string, sponsorId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await deleteSponsor(user, eventId, sponsorId, ip);
    revalidatePath("/panel/butce");
    return done(eventId, "Sponsor silindi.");
  });
}

export async function saveFaqAction(eventId: string, faqId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await saveFaq(user, eventId, faqId, { question: fstr(fd, "question", 250), answer: fstr(fd, "answer", 1600), sortOrder: Number(fstr(fd, "sortOrder", 5) || 0) }, ip);
    return done(eventId, faqId ? "Soru güncellendi." : "Soru eklendi.");
  });
}

export async function deleteFaqAction(eventId: string, faqId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await deleteFaq(user, eventId, faqId, ip);
    return done(eventId, "Soru silindi.");
  });
}

export async function setStudentVerifiedAction(applicationId: string, verified: boolean, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    await setStudentVerified(user, applicationId, verified, ip);
    revalidatePath("/panel/basvurular");
    revalidatePath("/panel/secim");
    return { ok: true, message: verified ? "Öğrencilik doğrulandı olarak işaretlendi." : "Doğrulama işareti kaldırıldı." };
  });
}

export async function sendAbsenceWarningsAction(eventId: string, _: ActionState, __: FormData): Promise<ActionState> {
  const user = await actor();
  if (!user) return expired;
  return runAction(async () => {
    const { ip } = await clientInfo();
    const n = await sendAbsenceWarnings(user, eventId, ip);
    return { ok: true, message: n ? `${n} katılımcıya devamsızlık uyarısı gönderildi.` : "Yeni uyarı gerektiren katılımcı yok." };
  });
}
