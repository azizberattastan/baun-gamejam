import { getCurrentUser } from "@/lib/auth/session";
import { organizedEventIds, ROLE_LABELS } from "@/lib/auth/authz";
import { Badge } from "@/components/ui/primitives";
import { PanelNav } from "@/components/panel/panel-nav";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  // Giriş yapılmamışsa yönlendirmeyi sayfa yapar: her panel sayfası kendi adresiyle requireUser çağırır,
  // böylece girişten sonra (ör. e-postadaki bağlantıdan gelindiyse) istenen sayfaya dönülür.
  if (!user) return children;
  const isOrganizer = organizedEventIds(user) === "ALL" || (organizedEventIds(user) as string[]).length > 0;
  const roles = [...new Set(user.memberships.map((m) => m.role))];
  const hasAnyRole = user.isSystemAdmin || user.memberships.length > 0;
  const isParticipant = roles.includes("PARTICIPANT");
  const isTrainer = roles.includes("INSTRUCTOR") || roles.includes("ASSISTANT_INSTRUCTOR");

  const isJury = roles.includes("JURY");
  // Menü, rolün gerektirdiği kadar uzar; bölümlere ayrılır.
  const groups = [
    { title: "Oyuncu", items: [
      { href: "/panel", label: "Genel bakış", icon: "dashboard" as const },
      { href: "/panel/bildirimler", label: "Bildirimler", icon: "bell" as const },
      { href: "/panel/duyurular", label: "Duyurular", icon: "megaphone" as const },
      { href: "/panel/belgeler", label: "Belgeler", icon: "badge" as const },
      ...(hasAnyRole ? [{ href: "/panel/medya", label: "Medya", icon: "camera" as const }] : []),
    ] },
    { title: "Kamp ve jam", items: [
      ...(hasAnyRole ? [{ href: "/panel/egitimler", label: "Eğitimler", icon: "school" as const }] : []),
      ...(isOrganizer || isParticipant ? [{ href: "/panel/yaratici-girdiler", label: "Yaratıcı girdiler", icon: "idea" as const }, { href: "/panel/takimlar", label: "Takımlar", icon: "team" as const }] : []),
      ...(isJury ? [{ href: "/panel/juri", label: "Jüri değerlendirmesi", icon: "gavel" as const }] : []),
      ...(isOrganizer || isTrainer ? [{ href: "/panel/destek", label: "Destek talepleri", icon: "help" as const }, { href: "/panel/hakedis", label: "Hakedişler", icon: "coins" as const }] : []),
    ] },
    { title: "Organizasyon", items: isOrganizer ? [
      { href: "/panel/basvurular", label: "Başvurular", icon: "clipboard" as const },
      { href: "/panel/secim", label: "Aday seçimi", icon: "trophy" as const },
      { href: "/panel/jam", label: "Jam izleme", icon: "radar" as const },
      { href: "/panel/sonuclar", label: "Jüri ve sonuçlar", icon: "medal" as const },
      { href: "/panel/butce", label: "Bütçe ve kaynaklar", icon: "wallet" as const },
      { href: "/panel/raporlar", label: "Raporlar", icon: "chart" as const },
    ] : [] },
    { title: "Ayarlar", items: [
      ...(isOrganizer ? [
        { href: "/panel/etkinlikler", label: "Etkinlik yönetimi", icon: "settings" as const },
        { href: "/panel/sablonlar", label: "E-posta şablonları", icon: "mail" as const },
        { href: "/panel/sistem", label: "Sistem ayarları", icon: "sliders" as const },
      ] : []),
      ...(user.isSystemAdmin ? [{ href: "/panel/kullanicilar", label: "Kullanıcılar", icon: "users" as const }] : []),
      { href: "/panel/hesap", label: "Hesap & güvenlik", icon: "user" as const },
    ] },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="flex items-center gap-3">
            <div className="grid size-12 place-items-center rounded-lg bg-gradient-to-br from-primary to-accent font-pixel text-lg text-white" aria-hidden>
              {user.firstName[0]}
              {user.lastName[0]}
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold">{user.firstName} {user.lastName}</p>
              <p className="truncate text-xs text-muted">{user.email}</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {user.isSystemAdmin && <Badge tone="danger">{ROLE_LABELS.ADMIN}</Badge>}
            {roles.map((r) => (
              <Badge key={r} tone="primary">{ROLE_LABELS[r]}</Badge>
            ))}
            {!user.isSystemAdmin && roles.length === 0 && <Badge>Oyuncu</Badge>}
          </div>
          <PanelNav groups={groups} />
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
