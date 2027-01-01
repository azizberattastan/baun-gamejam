"use server";

import { revalidatePath } from "next/cache";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { type ActionState, runAction } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { applicationSchema, fieldErrors } from "@/lib/validation";
import { submitApplication } from "@/server/services/applications";

export async function submitApplicationAction(slug: string, _: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Oturumunuz sona ermiş. Lütfen tekrar giriş yapın." };

  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string"));
  const parsed = applicationSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: "Lütfen işaretli alanları düzeltin.", fieldErrors: fieldErrors(parsed.error) };
  }
  const transcript = formData.get("transcript");

  return runAction(async () => {
    await enforceRateLimit("application", user.id, 10, 3600);
    const { ip } = await clientInfo();
    await submitApplication(user, slug, parsed.data, transcript instanceof File ? transcript : null, ip);
    revalidatePath("/panel");
    revalidatePath(`/etkinlikler/${slug}/basvuru`);
    return { ok: true, message: "Başvurun kaydedildi!" };
  });
}
