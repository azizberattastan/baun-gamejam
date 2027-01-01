"use client";

import { useFormStatus } from "react-dom";
import { startTransition, useActionState, useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { initialActionState, type ActionState } from "@/lib/errors";

/**
 * React 19 form action'ları gönderimden sonra formu sıfırlar; hata olduğunda kullanıcının
 * yazdıkları kaybolmasın diye gönderimi kendimiz yapıyoruz (progressive enhancement korunur).
 */
export function useFormAction(fn: (prev: ActionState, fd: FormData) => Promise<ActionState>) {
  const [state, action, pending] = useActionState(fn, initialActionState);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
  return { state, action, pending, onSubmit, fe: state.fieldErrors ?? {} };
}
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button, cn } from "./primitives";
import { inputClass } from "./styles";

export { inputClass };


/** Etiket + girdi + ipucu + hata; aria bağlantıları otomatik (erişilebilir form). */
export function Field({
  label,
  name,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  name: string;
  error?: string[] | string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: (props: { id: string; name: string; "aria-invalid": boolean; "aria-describedby"?: string; required?: boolean }) => ReactNode;
}) {
  const id = useId();
  const err = Array.isArray(error) ? error[0] : error;
  const describedBy = [hint ? `${id}-hint` : null, err ? `${id}-err` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="flex items-center gap-1 text-sm font-medium">
        {label}
        {required ? (
          <span className="text-danger" aria-hidden>
            *
          </span>
        ) : (
          <span className="text-xs font-normal text-muted">(isteğe bağlı)</span>
        )}
      </label>
      {children({ id, name, "aria-invalid": !!err, "aria-describedby": describedBy, required })}
      {hint && !err && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {err && (
        <p id={`${id}-err`} className="text-xs font-medium text-danger">
          {err}
        </p>
      )}
    </div>
  );
}

export function TextInput(props: ComponentProps<"input">) {
  return <input {...props} className={cn(inputClass, props.className)} />;
}

export function PasswordInput(props: ComponentProps<"input">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? "text" : "password"} className={cn(inputClass, "pr-11", props.className)} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-fg"
        aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/** Gönderim sırasında yükleniyor durumu ve çift tıklama engeli. */
export function SubmitButton({
  children,
  pendingText = "İşleniyor…",
  pending: pendingProp,
  ...props
}: ComponentProps<typeof Button> & { pendingText?: string; pending?: boolean }) {
  const status = useFormStatus();
  const pending = pendingProp ?? status.pending;
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending} {...props}>
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden /> {pendingText}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
