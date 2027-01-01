"use client";

import { useState } from "react";
import { deleteAccountAction, updateProfileAction } from "@/server/actions/account";
import { Field, PasswordInput, SubmitButton, TextInput, useFormAction } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Button } from "@/components/ui/primitives";

type Profile = { firstName: string; lastName: string; phone: string | null; bio: string | null; github: string | null; portfolio: string | null };

export function ProfileForm({ profile }: { profile: Profile }) {
  const { state, action, pending, onSubmit, fe } = useFormAction(updateProfileAction);
  const [bio, setBio] = useState(profile.bio ?? "");
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" noValidate>
      {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Ad" name="firstName" required error={fe.firstName}>
          {(p) => <TextInput {...p} defaultValue={profile.firstName} maxLength={60} autoComplete="given-name" />}
        </Field>
        <Field label="Soyad" name="lastName" required error={fe.lastName}>
          {(p) => <TextInput {...p} defaultValue={profile.lastName} maxLength={60} autoComplete="family-name" />}
        </Field>
      </div>
      <Field label="Telefon" name="phone" error={fe.phone} hint="Yalnızca organizatörler görür. Örn. 0555 123 45 67">
        {(p) => <TextInput {...p} type="tel" inputMode="tel" defaultValue={profile.phone ?? ""} maxLength={20} autoComplete="tel" />}
      </Field>
      <Field label="Kısa tanıtım" name="bio" error={fe.bio} hint={`Takım arkadaşların seni tanısın. ${bio.length}/300`}>
        {(p) => <textarea {...p} rows={3} maxLength={300} value={bio} onChange={(e) => setBio(e.target.value)} className={inputClass} />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="GitHub" name="github" error={fe.github}>
          {(p) => <TextInput {...p} type="url" defaultValue={profile.github ?? ""} placeholder="https://github.com/kullaniciadi" maxLength={120} />}
        </Field>
        <Field label="Portfolyo" name="portfolio" error={fe.portfolio}>
          {(p) => <TextInput {...p} type="url" defaultValue={profile.portfolio ?? ""} placeholder="https://" maxLength={200} />}
        </Field>
      </div>
      <SubmitButton pending={pending} pendingText="Kaydediliyor…">Profili kaydet</SubmitButton>
    </form>
  );
}

/** Hesap silme: iki aşamalı onay (şifre + "SİL" yazma). Geri alınamaz olduğu açıkça söylenir. */
export function DeleteAccountForm({ blockers }: { blockers: string[] }) {
  const { state, action, pending, onSubmit, fe } = useFormAction(deleteAccountAction);
  const [open, setOpen] = useState(false);
  if (blockers.length) {
    return (
      <Alert kind="warning" title="Hesabın şu an silinemez">
        <ul className="list-disc space-y-1 pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
      </Alert>
    );
  }
  if (!open) return <Button type="button" variant="danger" onClick={() => setOpen(true)}>Hesabımı ve verilerimi sil</Button>;
  return (
    <form action={action} onSubmit={onSubmit} className="max-w-md space-y-4 rounded-xl border border-danger/40 bg-danger/5 p-5" noValidate>
      <p className="text-sm font-semibold text-danger">Bu işlem geri alınamaz.</p>
      {state.message && <Alert kind="error">{state.message}</Alert>}
      <Field label="Şifren" name="password" required error={fe.password}>
        {(p) => <PasswordInput {...p} autoComplete="current-password" />}
      </Field>
      <Field label='Onaylamak için "SİL" yaz' name="confirm" required>
        {(p) => <TextInput {...p} autoComplete="off" />}
      </Field>
      <div className="flex flex-wrap gap-3">
        <SubmitButton pending={pending} variant="danger" pendingText="Siliniyor…">Kalıcı olarak sil</SubmitButton>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Vazgeç</Button>
      </div>
    </form>
  );
}
