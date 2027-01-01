import Link from "next/link";
import { BadgeCheck, Ban, CircleHelp, Hourglass, PencilLine } from "lucide-react";
import { clientInfo } from "@/lib/auth/session";
import { CERTIFICATE_META } from "@/lib/certificate-rules";
import { fmtDate } from "@/lib/event-phase";
import { verifyCertificate } from "@/server/services/certificates";
import { VerifyForm } from "@/components/certificates/verify-form";
import { cn } from "@/components/ui/primitives";

export const metadata = { title: "Belge doğrulama sonucu", robots: { index: false } };
export const dynamic = "force-dynamic";

const VIEW = {
  valid: { icon: BadgeCheck, title: "Belge geçerli", tone: "text-success border-success/50 bg-success/8" },
  revoked: { icon: Ban, title: "Belge iptal edilmiş — GEÇERSİZ", tone: "text-danger border-danger/50 bg-danger/8" },
  not_found: { icon: CircleHelp, title: "Böyle bir belge yok", tone: "text-warning border-warning/50 bg-warning/8" },
  invalid_format: { icon: PencilLine, title: "Numara hatalı yazılmış", tone: "text-warning border-warning/50 bg-warning/8" },
  rate_limited: { icon: Hourglass, title: "Çok fazla deneme yapıldı", tone: "text-warning border-warning/50 bg-warning/8" },
} as const;
const HINT = {
  revoked: "Bu belge düzenleyen kurum tarafından iptal edildi. Elinizdeki çıktı geçerli bir belge yerine geçmez.",
  not_found: "Bu numarayla verilmiş bir belge bulunamadı. Belge bu sistemden verilmemiş olabilir.",
  invalid_format: "Numara BGJ27-XXXX-XXXX-XXXX biçimindedir ve bir harf ya da rakam yanlış olduğunda bunu anlarız. Lütfen kontrol edip yeniden yazın.",
  rate_limited: "Güvenlik için kısa bir süre bekleyip yeniden deneyin.",
} as const;

/** Bozuk % dizisi (elle değiştirilmiş adres) hata sayfası yerine "numara hatalı" sonucuna düşer. */
function safeDecode(v: string) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export default async function VerifyResultPage({ params }: { params: Promise<{ no: string }> }) {
  const no = safeDecode((await params).no);
  const { ip } = await clientInfo();
  const r = await verifyCertificate(no, ip);
  const v = VIEW[r.status];
  const rows: [string, React.ReactNode][] =
    r.status === "valid"
      ? [["Belge sahibi", r.recipientName], ["Belge", r.title], ["Tür", CERTIFICATE_META[r.kind].label], ["Etkinlik", r.eventSlug ? <Link key="e" href={`/etkinlikler/${r.eventSlug}`} className="text-primary hover:underline">{r.eventName}</Link> : r.eventName], ["Veriliş tarihi", fmtDate(r.issuedAt)], ["Belge no", <span key="n" className="font-mono">{r.number}</span>]]
      : r.status === "revoked"
        ? [["Belge", r.title], ["Etkinlik", r.eventName], ["İptal tarihi", fmtDate(r.revokedAt)], ["Belge no", <span key="n" className="font-mono">{r.number}</span>]]
        : [];
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <p lang="en" className="pixel-label text-accent">Verify</p>
      <section className={cn("mt-4 rounded-2xl border-2 p-6 sm:p-8", v.tone)} role="status" aria-labelledby="sonuc">
        <v.icon className="size-12" aria-hidden />
        <h1 id="sonuc" className="mt-4 font-display text-3xl">{v.title}</h1>
        {r.status !== "valid" && <p className="mt-2 text-fg">{HINT[r.status]}</p>}
        {rows.length > 0 && (
          <dl className="mt-6 divide-y divide-line rounded-xl border border-line bg-surface text-fg">
            {rows.map(([k, val]) => <div key={k} className="grid gap-1 px-4 py-3 sm:grid-cols-[140px_1fr]"><dt className="text-sm text-muted">{k}</dt><dd className="font-semibold">{val}</dd></div>)}
          </dl>
        )}
        {r.status === "valid" && <p className="mt-4 text-sm text-muted">Elinizdeki belgede yazan ad ve bilgilerin buradakilerle aynı olduğunu kontrol edin.</p>}
      </section>
      <div className="mt-8"><h2 className="mb-3 font-display text-lg">Başka bir belge doğrula</h2><VerifyForm defaultValue={r.status === "invalid_format" ? no : undefined} /></div>
    </div>
  );
}
