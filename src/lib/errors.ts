/** Merkezi hata türleri. Kullanıcıya yalnızca `publicMessage` gösterilir; iç ayrıntılar loglanır. */
export class AppError extends Error {
  constructor(public publicMessage: string, public status = 400) {
    super(publicMessage);
  }
}
export class ForbiddenError extends AppError {
  constructor(msg = "Bu işlem için yetkiniz yok.") {
    super(msg, 403);
  }
}
export class NotFoundError extends AppError {
  constructor(msg = "Kayıt bulunamadı.") {
    super(msg, 404);
  }
}

export type ActionState = {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
};

export const initialActionState: ActionState = { ok: false };

/** Server Action gövdesini sarar: beklenen hataları mesaja çevirir, beklenmeyenleri gizler. */
export async function runAction(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (err) {
    // redirect()/notFound() Next.js'in kontrol akışıdır; yutulmamalı.
    if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_")) {
      throw err;
    }
    if (err instanceof AppError) return { ok: false, message: err.publicMessage };
    console.error("[action-error]", err);
    return { ok: false, message: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin." };
  }
}
