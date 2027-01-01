"use client";

import { useRef, useState } from "react";
import { Eye } from "lucide-react";
import { renderTemplate } from "@/lib/notify-rules";
import { resetTemplateAction, saveTemplateAction } from "@/server/actions/notify";
import { ActionForm } from "@/components/ui/action-form";
import { SubmitButton, useFormAction } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { Alert } from "@/components/ui/primitives";

export type EditableTemplate = {
  key: string; subject: string; body: string; variables: Record<string, string>; required: string[]; sample: Record<string, string>;
  source: "custom" | "global" | "default";
};

/** Şablon düzenleyici: değişken ekleme düğmeleri ve örnek verilerle canlı ön izleme. Doğrulama sunucuda yapılır. */
export function TemplateEditor({ scope, template }: { scope: string; template: EditableTemplate }) {
  const { state, action, pending, onSubmit } = useFormAction(saveTemplateAction.bind(null, scope, template.key));
  const [subject, setSubject] = useState(template.subject);
  const [body, setBody] = useState(template.body);
  const area = useRef<HTMLTextAreaElement>(null);

  const insert = (name: string) => {
    const el = area.current;
    const token = `{{${name}}}`;
    if (!el) return setBody((b) => b + token);
    const start = el.selectionStart, end = el.selectionEnd;
    setBody(body.slice(0, start) + token + body.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-3">
        <form action={action} onSubmit={onSubmit} noValidate className="space-y-3">
          <label className="block text-sm font-medium">Konu
            <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} className={`${inputClass} mt-1.5`} />
          </label>
          <label className="block text-sm font-medium">Metin
            <textarea ref={area} name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={9} maxLength={5000} className={`${inputClass} mt-1.5 font-mono text-[13px] leading-relaxed`} />
          </label>
          <div>
            <p className="text-xs font-medium text-muted">Değişkenler (tıklayınca metne eklenir)</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {Object.entries(template.variables).map(([name, desc]) => (
                <li key={name}>
                  <button type="button" onClick={() => insert(name)} title={desc} className="rounded-md border border-line-strong bg-surface-2 px-2 py-1 font-mono text-xs hover:border-primary hover:text-primary">
                    {`{{${name}}}`}{template.required.includes(name) && <span className="text-danger" title="Zorunlu"> *</span>}
                  </button>
                </li>
              ))}
            </ul>
            {template.required.length > 0 && <p className="mt-1.5 text-xs text-muted"><span className="text-danger">*</span> işaretli değişken metinde bulunmak zorundadır.</p>}
          </div>
          {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
          <SubmitButton pending={pending} size="sm" pendingText="Kaydediliyor…">Şablonu kaydet</SubmitButton>
        </form>
        {template.source === "custom" && (
          <ActionForm action={resetTemplateAction.bind(null, scope, template.key)} submitLabel="Varsayılana döndür" variant="ghost" size="sm" inline confirm="Bu kapsamdaki özelleştirme silinecek ve şablon bir üst düzeydeki metne dönecek. Emin misin?" />
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface-2/60 p-4" aria-live="polite">
        <p className="flex items-center gap-2 text-xs font-medium text-muted"><Eye className="size-3.5" aria-hidden /> Ön izleme (örnek verilerle)</p>
        <p className="mt-3 border-b border-line pb-2 text-sm font-semibold">{renderTemplate(subject, template.sample) || "—"}</p>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{renderTemplate(body, template.sample)}</p>
      </div>
    </div>
  );
}
