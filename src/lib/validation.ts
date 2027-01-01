import { z } from "zod";

// İstemci ve sunucu aynı kuralları kullanır; sunucu her zaman yeniden doğrular.

const trimmed = (max: number) => z.string().trim().max(max, `En fazla ${max} karakter olabilir.`);

export const passwordSchema = z
  .string()
  .min(10, "Şifre en az 10 karakter olmalı.")
  .max(128, "Şifre en fazla 128 karakter olabilir.")
  .regex(/[a-zçğıöşü]/, "En az bir küçük harf içermeli.")
  .regex(/[A-ZÇĞİÖŞÜ]/, "En az bir büyük harf içermeli.")
  .regex(/\d/, "En az bir rakam içermeli.");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Geçerli bir e-posta adresi girin.")
  .max(160);

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Şifre gerekli.").max(128),
});

export const registerSchema = z
  .object({
    firstName: trimmed(60).min(2, "Ad en az 2 karakter olmalı."),
    lastName: trimmed(60).min(2, "Soyad en az 2 karakter olmalı."),
    email: emailSchema,
    password: passwordSchema,
    passwordConfirm: z.string(),
    kvkk: z.literal("on", { errorMap: () => ({ message: "Aydınlatma metnini onaylamalısınız." }) }),
  })
  .refine((d) => d.password === d.passwordConfirm, { path: ["passwordConfirm"], message: "Şifreler eşleşmiyor." });

export const resetRequestSchema = z.object({ email: emailSchema });

export const resetSchema = z
  .object({ token: z.string().min(20).max(100), password: passwordSchema, passwordConfirm: z.string() })
  .refine((d) => d.password === d.passwordConfirm, { path: ["passwordConfirm"], message: "Şifreler eşleşmiyor." });

export const changePasswordSchema = z
  .object({ current: z.string().min(1, "Mevcut şifre gerekli."), password: passwordSchema, passwordConfirm: z.string() })
  .refine((d) => d.password === d.passwordConfirm, { path: ["passwordConfirm"], message: "Şifreler eşleşmiyor." });

const optionalUrl = (host?: RegExp) =>
  z
    .string()
    .trim()
    .max(200)
    .transform((v) => (v === "" ? undefined : v))
    .optional()
    .refine((v) => !v || /^https:\/\/[^\s]+$/i.test(v), "https:// ile başlayan geçerli bir bağlantı girin.")
    .refine((v) => !v || !host || host.test(v), "Geçerli bir GitHub profil bağlantısı girin.");

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `En fazla ${max} karakter olabilir.`)
    .transform((v) => (v === "" ? undefined : v))
    .optional();

export const applicationSchema = z.object({
  fullName: trimmed(120).min(5, "Ad-soyad girin."),
  studentNo: z.string().trim().regex(/^\d{9,12}$/, "Öğrenci numarası 9-12 haneli olmalı."),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s()-]/g, ""))
    .refine((v) => /^(\+90|0)?5\d{9}$/.test(v), "Geçerli bir cep telefonu girin (05xx xxx xx xx)."),
  facultyId: z.string().min(1, "Fakülte/yüksekokul seçin."),
  departmentId: z.string().min(1, "Bölüm seçin."),
  classYear: z.coerce.number().int().min(1, "Sınıf seçin.").max(6),
  gpa: z.coerce
    .number({ invalid_type_error: "Not ortalaması girin." })
    .min(0, "0 ile 4 arasında olmalı.")
    .max(4, "0 ile 4 arasında olmalı."),
  category: z.enum(["PROGRAMMER", "DESIGNER"], { errorMap: () => ({ message: "Kategori seçin." }) }),
  github: optionalUrl(/^https:\/\/(www\.)?github\.com\/[A-Za-z0-9-]{1,39}\/?$/),
  portfolio: optionalUrl(),
  experience: optionalText(1500),
  technologies: optionalText(500),
  motivation: optionalText(1500),
});

export type ApplicationInput = z.infer<typeof applicationSchema>;
export const OPTIONAL_FIELD_KEYS = ["github", "portfolio", "experience", "technologies", "motivation"] as const;
export type OptionalFieldKey = (typeof OPTIONAL_FIELD_KEYS)[number];

export function fieldErrors(err: z.ZodError) {
  return err.flatten().fieldErrors as Record<string, string[] | undefined>;
}
