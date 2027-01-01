"use client";

import { useMemo, useRef, useState } from "react";
import { CheckCircle2, Code2, FileUp, Gamepad2, Palette, Save, Trophy, X } from "lucide-react";

import { submitApplicationAction } from "@/server/actions/application";
import { Field, SubmitButton, TextInput, inputClass, useFormAction } from "@/components/ui/form";
import { Alert, ButtonLink, XpBar, cn } from "@/components/ui/primitives";

type Faculty = { id: string; name: string; departments: { id: string; name: string }[] };
type FieldCfg = { key: string; label: string; visible: boolean; required: boolean };
type Defaults = Partial<{
  fullName: string; studentNo: string; phone: string; facultyId: string; departmentId: string;
  classYear: number; gpa: string; category: "PROGRAMMER" | "DESIGNER";
  github: string; portfolio: string; experience: string; technologies: string; motivation: string;
  transcriptName: string;
}>;

const MAX_MB = 10;
const REQUIRED = ["fullName", "studentNo", "phone", "facultyId", "departmentId", "classYear", "gpa", "category"] as const;

const OPTIONAL_META: Record<string, { type: "url" | "textarea" | "text"; placeholder?: string; rows?: number }> = {
  github: { type: "url", placeholder: "https://github.com/kullaniciadi" },
  portfolio: { type: "url", placeholder: "https://itch.io/profile/… veya artstation" },
  technologies: { type: "text", placeholder: "Unity, C#, Godot, Aseprite, Blender…" },
  experience: { type: "textarea", rows: 4, placeholder: "Daha önce geliştirdiğin oyunlar, katıldığın jam'ler…" },
  motivation: { type: "textarea", rows: 4, placeholder: "Neden katılmak istiyorsun? Bu kamptan ne bekliyorsun?" },
};

export function ApplicationForm({
  slug, email, faculties, fields, defaults, isUpdate,
}: {
  slug: string; email: string; faculties: Faculty[]; fields: FieldCfg[]; defaults: Defaults; isUpdate: boolean;
}) {
  const { state, action, pending, onSubmit } = useFormAction(submitApplicationAction.bind(null, slug));
  const fe = state.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);
  const [facultyId, setFacultyId] = useState(defaults.facultyId ?? "");
  const [departmentId, setDepartmentId] = useState(defaults.departmentId ?? "");
  // Kayıttan sonra sayfa yenilenince isUpdate true olur; ilk durumu sabitle.
  const [wasUpdate] = useState(isUpdate);
  const [category, setCategory] = useState(defaults.category ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [filled, setFilled] = useState(() => REQUIRED.filter((k) => defaults[k] !== undefined && defaults[k] !== "").length);

  const departments = useMemo(() => faculties.find((f) => f.id === facultyId)?.departments ?? [], [faculties, facultyId]);
  const hasTranscript = !!file || !!defaults.transcriptName;
  const total = REQUIRED.length + 1;
  const progress = filled + (hasTranscript ? 1 : 0);

  function recount() {
    if (!formRef.current) return;
    const fd = new FormData(formRef.current);
    setFilled(REQUIRED.filter((k) => String(fd.get(k) ?? "").trim() !== "").length);
  }

  function onFile(f: File | null) {
    setFileError(null);
    if (!f) return setFile(null);
    if (f.size > MAX_MB * 1024 * 1024) {
      setFileError(`Dosya ${MAX_MB} MB'tan büyük olamaz.`);
      return setFile(null);
    }
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      setFileError("Yalnızca PDF yükleyebilirsin.");
      return setFile(null);
    }
    setFile(f);
  }

  if (state.ok) {
    return (
      <div className="hud-frame">
        <div className="hud flex flex-col items-center gap-5 p-10 text-center">
          <p lang="en" className="pixel-label text-success">Quest accepted!</p>
          <div className="grid size-20 place-items-center rounded-2xl bg-success/12 text-success">
            <Trophy className="size-10" aria-hidden />
          </div>
          <h2 className="font-display text-3xl font-bold">{wasUpdate ? "Başvurun güncellendi" : "Başvurun alındı!"}</h2>
          <p className="max-w-md text-muted">
            Onay e-postası adresine gönderildi. Başvuru süresi bitene kadar bilgilerini güncelleyebilir, sonucu panelinden takip edebilirsin.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <ButtonLink href="/panel">Panele git</ButtonLink>
            <ButtonLink href={`/etkinlikler/${slug}`} variant="secondary">
              Etkinlik sayfası
            </ButtonLink>
          </div>
        </div>
      </div>
    );
  }

  const visibleOptional = fields.filter((f) => f.visible);

  return (
    <form ref={formRef} action={action} onSubmit={onSubmit} onInput={recount} onChange={recount} className="grid gap-8 lg:grid-cols-[1fr_300px]" noValidate>
      <div className="space-y-8">
        {state.message && <Alert kind="error" title="Başvuru kaydedilemedi">{state.message}</Alert>}

        <Section n={1} title="Kimlik ve iletişim">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Ad-soyad" name="fullName" required error={fe.fullName} className="sm:col-span-2">
              {(p) => <TextInput {...p} defaultValue={defaults.fullName} autoComplete="name" />}
            </Field>
            <Field label="Öğrenci numarası" name="studentNo" required error={fe.studentNo}>
              {(p) => <TextInput {...p} defaultValue={defaults.studentNo} inputMode="numeric" placeholder="2021xxxxxxx" />}
            </Field>
            <Field label="Cep telefonu" name="phone" required error={fe.phone}>
              {(p) => <TextInput {...p} defaultValue={defaults.phone} type="tel" autoComplete="tel" placeholder="05xx xxx xx xx" />}
            </Field>
            <Field label="Üniversite e-postası" name="emailDisplay" required hint="Hesabının doğrulanmış e-postası kullanılır." className="sm:col-span-2">
              {(p) => <TextInput {...p} value={email} readOnly disabled />}
            </Field>
          </div>
        </Section>

        <Section n={2} title="Akademik bilgiler">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Fakülte / yüksekokul" name="facultyId" required error={fe.facultyId}>
              {(p) => (
                <select
                  {...p}
                  className={inputClass}
                  value={facultyId}
                  onChange={(e) => {
                    setFacultyId(e.target.value);
                    setDepartmentId("");
                  }}
                >
                  <option value="">Seç…</option>
                  {faculties.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Bölüm" name="departmentId" required error={fe.departmentId} hint={!facultyId ? "Önce fakülte seç." : undefined}>
              {(p) => (
                <select {...p} className={inputClass} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} disabled={!facultyId}>
                  <option value="">Seç…</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Sınıf" name="classYear" required error={fe.classYear}>
              {(p) => (
                <select {...p} className={inputClass} defaultValue={defaults.classYear ?? ""}>
                  <option value="">Seç…</option>
                  {[1, 2, 3, 4, 5, 6].map((y) => (
                    <option key={y} value={y}>{y}. sınıf</option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Genel not ortalaması" name="gpa" required error={fe.gpa} hint="4'lük sistemde, ör. 3.12">
              {(p) => <TextInput {...p} defaultValue={defaults.gpa} type="number" step="0.01" min="0" max="4" inputMode="decimal" />}
            </Field>
          </div>
        </Section>

        <Section n={3} title="Karakter sınıfını seç">
          <fieldset aria-describedby={fe.category ? "category-err" : undefined}>
            <legend className="sr-only">Kategori</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                { v: "PROGRAMMER", label: "Programcı", desc: "Oyun mekaniklerini, sistemleri ve kodu sen yazarsın.", icon: Code2 },
                { v: "DESIGNER", label: "Tasarımcı", desc: "Karakterler, dünya, arayüz ve görsel dil senden.", icon: Palette },
              ].map((c) => (
                <label
                  key={c.v}
                  className={cn(
                    "press relative flex cursor-pointer gap-4 rounded-xl border-2 p-5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
                    category === c.v ? "border-primary bg-primary/8" : "border-line hover:border-line-strong",
                  )}
                >
                  <input type="radio" name="category" value={c.v} className="sr-only" checked={category === c.v} onChange={() => setCategory(c.v as "PROGRAMMER")} />
                  <div className={cn("grid size-12 shrink-0 place-items-center rounded-lg", category === c.v ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}>
                    <c.icon className="size-6" aria-hidden />
                  </div>
                  <div>
                    <p className="font-display text-lg font-semibold">{c.label}</p>
                    <p className="mt-1 text-sm text-muted">{c.desc}</p>
                  </div>
                  {category === c.v && <CheckCircle2 className="absolute right-4 top-4 size-5 text-primary" aria-hidden />}
                </label>
              ))}
            </div>
            {fe.category && <p id="category-err" className="mt-2 text-xs font-medium text-danger">{fe.category[0]}</p>}
          </fieldset>
        </Section>

        <Section n={4} title="Transkript">
          <label
            className={cn(
              "flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed p-8 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
              fileError ? "border-danger" : file ? "border-success bg-success/6" : "border-line-strong hover:border-primary",
            )}
            onDragOver={(e) => e.preventDefault()}
          >
            <FileUp className={cn("size-8", file ? "text-success" : "text-primary")} aria-hidden />
            {file ? (
              <span className="font-semibold">
                {file.name} <span className="font-normal text-muted">({(file.size / 1024 / 1024).toFixed(2)} MB)</span>
              </span>
            ) : defaults.transcriptName ? (
              <span>
                Yüklü: <b>{defaults.transcriptName}</b>
                <span className="block text-sm text-muted">Değiştirmek için yeni dosya seç.</span>
              </span>
            ) : (
              <span>
                <b className="text-primary">Dosya seç</b> veya buraya sürükle
                <span className="block text-sm text-muted">Yalnızca PDF · en fazla {MAX_MB} MB</span>
              </span>
            )}
            <input
              type="file"
              name="transcript"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-label="Transkript PDF dosyası"
              onChange={(e) => onFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {file && (
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-sm text-muted hover:text-danger" onClick={() => onFile(null)}>
              <X className="size-4" aria-hidden /> Seçimi kaldır
            </button>
          )}
          {fileError && <p className="mt-2 text-xs font-medium text-danger" role="alert">{fileError}</p>}
          <p className="mt-3 text-xs text-muted">
            Transkriptin yalnızca bu etkinliğin yetkili organizatörleri tarafından görüntülenir ve öğrencilik durumunun doğrulanmasında kullanılır.
          </p>
        </Section>

        {visibleOptional.length > 0 && (
          <Section n={5} title="Seni tanıyalım">
            <div className="grid gap-5 sm:grid-cols-2">
              {visibleOptional.map((f) => {
                const meta = OPTIONAL_META[f.key] ?? { type: "text" };
                const wide = meta.type === "textarea";
                return (
                  <Field key={f.key} label={f.label} name={f.key} required={f.required} error={fe[f.key]} className={wide ? "sm:col-span-2" : undefined}>
                    {(p) =>
                      meta.type === "textarea" ? (
                        <textarea {...p} rows={meta.rows} maxLength={1500} placeholder={meta.placeholder} defaultValue={defaults[f.key as keyof Defaults] as string} className={inputClass} />
                      ) : (
                        <TextInput {...p} type={meta.type} placeholder={meta.placeholder} defaultValue={defaults[f.key as keyof Defaults] as string} />
                      )
                    }
                  </Field>
                );
              })}
            </div>
          </Section>
        )}
      </div>

      {/* Yan panel: ilerleme (XP) */}
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="hud-frame">
          <div className="hud space-y-5 p-6">
            <div className="flex items-center gap-3">
              <Gamepad2 className="size-6 text-primary" aria-hidden />
              <p className="font-display font-semibold">Başvuru ilerlemesi</p>
            </div>
            <XpBar value={progress} max={total} label="Zorunlu alanlar" />
            <p lang={progress === total ? "en" : undefined} className="pixel-label text-muted">{progress === total ? "Ready player one!" : `${total - progress} alan kaldı`}</p>
            <SubmitButton pending={pending} className="w-full" size="lg" pendingText="Gönderiliyor…" disabled={!!fileError}>
              <Save className="size-4" aria-hidden /> {isUpdate ? "Güncellemeyi kaydet" : "Başvuruyu gönder"}
            </SubmitButton>
            <p className="text-xs leading-relaxed text-muted">Başvuru süresi bitene kadar bilgilerini istediğin zaman güncelleyebilirsin.</p>
          </div>
        </div>
      </aside>
    </form>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-6 sm:p-7">
      <h2 className="mb-6 flex items-center gap-3 font-display text-lg font-semibold">
        <span className="grid size-8 place-items-center rounded-md bg-primary/12 font-pixel text-base text-primary">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
