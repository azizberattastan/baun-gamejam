"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { initialActionState, type ActionState } from "@/lib/errors";
import { Alert, cn } from "./primitives";
import { SubmitButton } from "./form";

type Variant = "primary" | "secondary" | "ghost" | "danger";

/**
 * Sunucu işlemi çağıran genel form: sonuç mesajı, yükleniyor durumu ve
 * kritik işlemlerde onay sorusu (`confirm`). Hata olunca yazılanlar silinmez.
 */
export function ActionForm({
  action, children, submitLabel, pendingText, variant = "primary", size = "md", confirm, className, buttonClassName, inline, resetOnSuccess,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: ReactNode | ((fe: Record<string, string[] | undefined>) => ReactNode);
  submitLabel: ReactNode;
  pendingText?: string;
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  confirm?: string;
  className?: string;
  buttonClassName?: string;
  inline?: boolean;
  /** Başarılı gönderimden sonra alanları temizle (mesaj/soru gibi tekrar tekrar gönderilen formlar için). */
  resetOnSuccess?: boolean;
}) {
  const [state, dispatch, pending] = useActionState(action, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.ok) return;
    if (resetOnSuccess) formRef.current?.reset();
    // Yüklenen dosya başarıdan sonra seçili kalmasın (aynı dosya bir sonraki kayıtta yeniden gönderilmesin).
    else formRef.current?.querySelectorAll<HTMLInputElement>('input[type="file"]').forEach((el) => (el.value = ""));
  }, [resetOnSuccess, state]);
  // Izgara/esnek düzen verilen formlarda dikey boşluk eklenmez (yoksa düğme diğer alanlarla hizalanmaz).
  const ownLayout = /(^|\s)(grid|flex)(\s|$)/.test(className ?? "");
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (confirm && !window.confirm(confirm)) return;
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  };
  return (
    <form ref={formRef} action={dispatch} onSubmit={onSubmit} className={cn(inline ? "inline-flex flex-wrap items-center gap-3" : !ownLayout && "space-y-4", className)} noValidate>
      {typeof children === "function" ? children(state.fieldErrors ?? {}) : children}
      {!inline && !ownLayout && state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <SubmitButton pending={pending} variant={variant} size={size} pendingText={pendingText} className={buttonClassName}>
        {submitLabel}
      </SubmitButton>
      {/* Izgara/esnek formlarda mesaj düğmeden sonra, tam satır olarak gösterilir */}
      {!inline && ownLayout && state.message && (
        <Alert kind={state.ok ? "success" : "error"} className="col-span-full basis-full">
          {state.message}
        </Alert>
      )}
      {inline && state.message && (
        <span role="status" className={cn("text-sm font-medium", state.ok ? "text-success" : "text-danger")}>
          {state.message}
        </span>
      )}
    </form>
  );
}
