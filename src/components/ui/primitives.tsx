import Link from "next/link";
import clsx from "clsx";
import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export const cn = clsx;

// ───────── Button ─────────
type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const base =
  "press inline-flex items-center justify-center gap-2 font-display font-semibold tracking-wide whitespace-nowrap select-none disabled:opacity-50 disabled:pointer-events-none";
const variants: Record<Variant, string> = {
  primary:
    "bg-primary text-primary-ink shadow-[0_4px_0_0_color-mix(in_oklab,var(--primary)_55%,black)] hover:brightness-110 active:shadow-[0_2px_0_0_color-mix(in_oklab,var(--primary)_55%,black)] dark:shadow-[0_4px_0_0_color-mix(in_oklab,var(--primary)_45%,black),var(--glow)]",
  secondary:
    "bg-surface-2 text-fg border border-line-strong shadow-[0_4px_0_0_var(--border-strong)] hover:border-primary active:shadow-[0_2px_0_0_var(--border-strong)]",
  ghost: "text-fg hover:bg-surface-2",
  danger: "bg-danger text-white shadow-[0_4px_0_0_color-mix(in_oklab,var(--danger)_55%,black)] hover:brightness-110",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-sm rounded-md",
  md: "h-11 px-5 text-[0.95rem] rounded-lg",
  lg: "h-13 px-7 text-base rounded-lg",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

// ───────── Badge ─────────
type Tone = "neutral" | "primary" | "accent" | "success" | "warning" | "danger";
const tones: Record<Tone, string> = {
  neutral: "bg-surface-2 text-muted border-line",
  primary: "bg-primary/12 text-primary border-primary/30",
  accent: "bg-accent/12 text-accent border-accent/30",
  success: "bg-success/12 text-success border-success/30",
  warning: "bg-warning/12 text-warning border-warning/35",
  danger: "bg-danger/12 text-danger border-danger/30",
};
export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold", tones[tone], className)}>
      {children}
    </span>
  );
}

// ───────── HUD Card ─────────
export function Panel({ className, inner, children, glow }: { className?: string; inner?: string; children: ReactNode; glow?: boolean }) {
  return (
    <div className={cn("hud-frame", glow && "dark:drop-shadow-[0_0_18px_color-mix(in_oklab,var(--primary)_35%,transparent)]", className)}>
      <div className={cn("hud h-full p-6", inner)}>{children}</div>
    </div>
  );
}

export function SectionHeading({ kicker, title, children, align = "left" }: { kicker: string; title: ReactNode; children?: ReactNode; align?: "left" | "center" }) {
  return (
    <div className={cn("mb-10 max-w-2xl", align === "center" && "mx-auto text-center")}>
      <p lang="en" className="pixel-label text-accent">{kicker}</p>
      <h2 className="mt-3 font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
      {children && <p className="mt-3 text-muted text-lg leading-relaxed">{children}</p>}
    </div>
  );
}

// ───────── Alert ─────────
const alertMeta = {
  info: { icon: Info, cls: "border-accent/40 bg-accent/8 text-fg", iconCls: "text-accent" },
  success: { icon: CheckCircle2, cls: "border-success/40 bg-success/8 text-fg", iconCls: "text-success" },
  warning: { icon: AlertTriangle, cls: "border-warning/45 bg-warning/8 text-fg", iconCls: "text-warning" },
  error: { icon: XCircle, cls: "border-danger/45 bg-danger/8 text-fg", iconCls: "text-danger" },
};
export function Alert({ kind = "info", title, children, className }: { kind?: keyof typeof alertMeta; title?: string; children?: ReactNode; className?: string }) {
  const m = alertMeta[kind];
  const Icon = m.icon;
  return (
    <div role={kind === "error" ? "alert" : "status"} className={cn("flex gap-3 rounded-lg border p-4 text-sm", m.cls, className)}>
      <Icon className={cn("mt-0.5 size-5 shrink-0", m.iconCls)} aria-hidden />
      <div className="space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-muted leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}

// ───────── XP bar ─────────
export function XpBar({ value, max, label, className }: { value: number; max: number; label?: string; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={className}>
      {label && (
        <div className="mb-1.5 flex justify-between text-xs text-muted">
          <span>{label}</span>
          <span className="font-mono">
            {value}/{max}
          </span>
        </div>
      )}
      <div
        className="h-3 overflow-hidden rounded-sm border border-line-strong bg-surface-2 p-[2px]"
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label}
      >
        <div className="xp-fill h-full rounded-[1px]" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-line-strong px-6 py-14 text-center">
      <div className="mb-4 grid size-14 place-items-center rounded-xl bg-surface-2 text-primary">{icon}</div>
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
