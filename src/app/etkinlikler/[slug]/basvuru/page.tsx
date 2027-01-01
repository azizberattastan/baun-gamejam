import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MailWarning, ShieldAlert } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors";
import { fmtDate } from "@/lib/event-phase";
import { getApplicationContext, isUniversityEmail, listFaculties } from "@/server/services/applications";
import { ApplicationForm } from "@/components/application/application-form";
import { ResendVerification } from "@/components/application/resend-verification";
import { EmptyState, ButtonLink } from "@/components/ui/primitives";
import { EventScope } from "@/components/events/event-ui";
import { Countdown } from "@/components/ui/countdown";
import { Unlock } from "@/components/arcade/arcade-provider";

export const metadata = { title: "Başvuru" };
export const dynamic = "force-dynamic";

export default async function ApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await requireUser(`/etkinlikler/${slug}/basvuru`);

  let ctx;
  try {
    ctx = await getApplicationContext(slug, user);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const { event, isOpen, existing } = ctx;
  const now = new Date();
  const editable = !existing || ["SUBMITTED", "UNDER_REVIEW"].includes(existing.status);

  let body: React.ReactNode;
  if (!isUniversityEmail(user.email)) {
    body = (
      <EmptyState icon={<ShieldAlert className="size-7" />} title="Yalnızca BAÜN öğrencileri başvurabilir">
        Başvuru için üniversite e-posta adresinle (@ogr.balikesir.edu.tr) kayıtlı bir hesap gerekir.
      </EmptyState>
    );
  } else if (!user.emailVerifiedAt) {
    body = (
      <EmptyState icon={<MailWarning className="size-7" />} title="Önce e-postanı doğrula" action={<ResendVerification />}>
        {user.email} adresine gönderdiğimiz bağlantıyla hesabını doğruladıktan sonra başvuru yapabilirsin.
      </EmptyState>
    );
  } else if (!isOpen) {
    const notYet = now < event.applicationStart;
    body = (
      <EmptyState
        icon={<Clock className="size-7" />}
        title={notYet ? "Başvurular henüz açılmadı" : "Başvuru dönemi sona erdi"}
        action={
          notYet ? (
            <Countdown target={event.applicationStart.toISOString()} serverNow={now.getTime()} />
          ) : existing ? (
            <ButtonLink href="/panel">Başvurumu görüntüle</ButtonLink>
          ) : undefined
        }
      >
        {notYet ? `Başvurular ${fmtDate(event.applicationStart, true)} tarihinde açılacak.` : `Başvurular ${fmtDate(event.applicationEnd, true)} tarihinde kapandı.`}
      </EmptyState>
    );
  } else if (!editable) {
    body = (
      <EmptyState icon={<ShieldAlert className="size-7" />} title="Başvurun değerlendirildi" action={<ButtonLink href="/panel">Sonucu gör</ButtonLink>}>
        Değerlendirilen başvurular artık güncellenemez.
      </EmptyState>
    );
  } else {
    const faculties = await listFaculties();
    body = (
      <ApplicationForm
        slug={event.slug}
        email={user.email}
        faculties={faculties}
        fields={event.applicationFields.map(({ key, label, visible, required }) => ({ key, label, visible, required }))}
        isUpdate={!!existing}
        defaults={
          existing
            ? {
                fullName: existing.fullName, studentNo: existing.studentNo, phone: existing.phone,
                facultyId: existing.facultyId, departmentId: existing.departmentId, classYear: existing.classYear,
                gpa: existing.gpa.toFixed(2), category: existing.category,
                github: existing.github ?? undefined, portfolio: existing.portfolio ?? undefined,
                experience: existing.experience ?? undefined, technologies: existing.technologies ?? undefined,
                motivation: existing.motivation ?? undefined, transcriptName: existing.transcriptFile.originalName,
              }
            : { fullName: `${user.firstName} ${user.lastName}`, phone: user.phone ?? undefined, studentNo: user.studentNo ?? undefined }
        }
      />
    );
  }

  return (
    <EventScope theme={event.activeTheme}>
      <Unlock id="quest-ready" />
      <div className="relative">
        <div className="bg-grid hero-glow absolute inset-x-0 top-0 -z-10 h-72 [mask-image:linear-gradient(black,transparent)]" aria-hidden />
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <Link href={`/etkinlikler/${event.slug}`} className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
            <ArrowLeft className="size-4" aria-hidden /> {event.name}
          </Link>
          <p lang="en" className="pixel-label mt-6 text-accent">{existing ? "Save file found" : "New quest"}</p>
          <h1 className="mt-3 font-display text-4xl font-bold tracking-tight">{existing ? "Başvurunu güncelle" : "Başvuru formu"}</h1>
          <p className="mt-2 text-muted">
            Son başvuru: <b className="text-fg">{fmtDate(event.applicationEnd, true)}</b>
          </p>
          <div className="mt-10">{body}</div>
        </div>
      </div>
    </EventScope>
  );
}
