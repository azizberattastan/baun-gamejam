"use client";

import Link from "next/link";

import { LogIn, MailCheck, Rocket, ShieldCheck } from "lucide-react";

import {
  changePasswordAction, loginAction, registerAction, requestResetAction, resetPasswordAction, verifyEmailAction,
} from "@/server/actions/auth";
import { Field, PasswordInput, SubmitButton, TextInput, useFormAction } from "@/components/ui/form";
import { Alert, ButtonLink } from "@/components/ui/primitives";

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const { state, action, pending, onSubmit } = useFormAction(loginAction);
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" noValidate>
      {notice && <Alert kind="success">{notice}</Alert>}
      {state.message && <Alert kind="error">{state.message}</Alert>}
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="E-posta" name="email" required error={fe.email}>
        {(p) => <TextInput {...p} type="email" autoComplete="email" placeholder="ad.soyad@ogr.balikesir.edu.tr" />}
      </Field>
      <Field label="Şifre" name="password" required error={fe.password}>
        {(p) => <PasswordInput {...p} autoComplete="current-password" />}
      </Field>
      <div className="flex justify-end">
        <Link href="/sifremi-unuttum" className="text-sm font-medium text-primary hover:underline">
          Şifremi unuttum
        </Link>
      </div>
      <SubmitButton pending={pending} className="w-full" size="lg" pendingText="Giriş yapılıyor…">
        <LogIn className="size-4" /> Giriş yap
      </SubmitButton>
    </form>
  );
}

export function RegisterForm() {
  const { state, action, pending, onSubmit } = useFormAction(registerAction);
  const fe = state.fieldErrors ?? {};
  if (state.ok) {
    return (
      <div className="space-y-5 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-success/12 text-success">
          <MailCheck className="size-8" />
        </div>
        <div>
          <p className="font-display text-xl font-semibold">Gelen kutunu kontrol et!</p>
          <p className="mt-2 text-sm text-muted">{state.message} Bağlantı 24 saat geçerlidir. Doğruladıktan sonra giriş yapıp başvurabilirsin.</p>
        </div>
        <ButtonLink href="/giris" variant="secondary" className="w-full">
          Giriş sayfasına git
        </ButtonLink>
      </div>
    );
  }
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" noValidate>
      {state.message && <Alert kind="error">{state.message}</Alert>}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Ad" name="firstName" required error={fe.firstName}>
          {(p) => <TextInput {...p} autoComplete="given-name" />}
        </Field>
        <Field label="Soyad" name="lastName" required error={fe.lastName}>
          {(p) => <TextInput {...p} autoComplete="family-name" />}
        </Field>
      </div>
      <Field label="Üniversite e-postası" name="email" required error={fe.email} hint="Yalnızca @ogr.balikesir.edu.tr uzantılı adresler kabul edilir.">
        {(p) => <TextInput {...p} type="email" autoComplete="email" placeholder="ogrencino@ogr.balikesir.edu.tr" />}
      </Field>
      <Field label="Şifre" name="password" required error={fe.password} hint="En az 10 karakter; büyük harf, küçük harf ve rakam içermeli.">
        {(p) => <PasswordInput {...p} autoComplete="new-password" />}
      </Field>
      <Field label="Şifre (tekrar)" name="passwordConfirm" required error={fe.passwordConfirm}>
        {(p) => <PasswordInput {...p} autoComplete="new-password" />}
      </Field>
      <div>
        <label className="flex items-start gap-3 text-sm text-muted">
          <input type="checkbox" name="kvkk" className="mt-0.5 size-4 accent-[var(--primary)]" aria-invalid={!!fe.kvkk} />
          <span>
            <Link href="/kvkk" className="font-medium text-primary hover:underline" target="_blank">
              Kişisel verilerin işlenmesine ilişkin aydınlatma metnini
            </Link>{" "}
            okudum ve kabul ediyorum.
          </span>
        </label>
        {fe.kvkk && <p className="mt-1 text-xs font-medium text-danger">{fe.kvkk[0]}</p>}
      </div>
      <SubmitButton pending={pending} className="w-full" size="lg" pendingText="Hesap oluşturuluyor…">
        <Rocket className="size-4" /> Hesap oluştur
      </SubmitButton>
    </form>
  );
}

export function VerifyForm({ token }: { token: string }) {
  const { state, action, pending, onSubmit } = useFormAction(verifyEmailAction);
  if (state.ok) {
    return (
      <div className="space-y-5 text-center">
        <p lang="en" className="pixel-label text-success">Achievement unlocked</p>
        <Alert kind="success">{state.message}</Alert>
        <ButtonLink href="/panel" className="w-full">
          Panele git
        </ButtonLink>
      </div>
    );
  }
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5">
      {state.message && <Alert kind="error">{state.message}</Alert>}
      <input type="hidden" name="token" value={token} />
      <p className="text-sm text-muted">Hesabını etkinleştirmek için aşağıdaki butona bas.</p>
      <SubmitButton pending={pending} className="w-full" size="lg" pendingText="Doğrulanıyor…">
        <ShieldCheck className="size-4" /> E-postamı doğrula
      </SubmitButton>
    </form>
  );
}

export function ResetRequestForm() {
  const { state, action, pending, onSubmit } = useFormAction(requestResetAction);
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" noValidate>
      {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="E-posta" name="email" required error={fe.email}>
        {(p) => <TextInput {...p} type="email" autoComplete="email" />}
      </Field>
      <SubmitButton pending={pending} className="w-full" size="lg" pendingText="Gönderiliyor…">
        Sıfırlama bağlantısı gönder
      </SubmitButton>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const { state, action, pending, onSubmit } = useFormAction(resetPasswordAction);
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-5" noValidate>
      {state.message && <Alert kind="error">{state.message}</Alert>}
      <input type="hidden" name="token" value={token} />
      <Field label="Yeni şifre" name="password" required error={fe.password} hint="En az 10 karakter; büyük harf, küçük harf ve rakam içermeli.">
        {(p) => <PasswordInput {...p} autoComplete="new-password" />}
      </Field>
      <Field label="Yeni şifre (tekrar)" name="passwordConfirm" required error={fe.passwordConfirm}>
        {(p) => <PasswordInput {...p} autoComplete="new-password" />}
      </Field>
      <SubmitButton pending={pending} className="w-full" size="lg" pendingText="Kaydediliyor…">
        Şifreyi güncelle
      </SubmitButton>
    </form>
  );
}

export function ChangePasswordForm() {
  const { state, action, pending, onSubmit } = useFormAction(changePasswordAction);
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} onSubmit={onSubmit} className="max-w-md space-y-5" noValidate>
      {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="Mevcut şifre" name="current" required error={fe.current}>
        {(p) => <PasswordInput {...p} autoComplete="current-password" />}
      </Field>
      <Field label="Yeni şifre" name="password" required error={fe.password} hint="En az 10 karakter; büyük harf, küçük harf ve rakam içermeli.">
        {(p) => <PasswordInput {...p} autoComplete="new-password" />}
      </Field>
      <Field label="Yeni şifre (tekrar)" name="passwordConfirm" required error={fe.passwordConfirm}>
        {(p) => <PasswordInput {...p} autoComplete="new-password" />}
      </Field>
      <SubmitButton pending={pending} pendingText="Kaydediliyor…">Şifreyi değiştir</SubmitButton>
    </form>
  );
}
