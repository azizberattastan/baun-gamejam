import { AlarmClock, BadgeCheck, Bell, FileBadge, ClipboardCheck, Gavel, GraduationCap, LifeBuoy, Megaphone, Timer, Trophy, UsersRound, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  announcement: Megaphone, results: Trophy, application: ClipboardCheck, team: UsersRound, training: GraduationCap,
  jam: Timer, support: LifeBuoy, jury: Gavel, role: BadgeCheck, certificate: FileBadge,
};

/** Bildirim türüne göre simge ("reminder.*" hatırlatmaları çalar saatle gösterilir). */
export function NotificationIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = kind.startsWith("reminder") ? AlarmClock : (ICONS[kind] ?? Bell);
  return <Icon className={className} aria-hidden />;
}

/** "5 dk önce" biçiminde göreli zaman. */
export function timeAgo(date: Date | string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000));
  if (s < 60) return "az önce";
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} gün önce`;
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(date));
}
