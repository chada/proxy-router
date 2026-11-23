import type { ReactNode } from "react";

type Variant = "neutral" | "success" | "warning" | "danger" | "indigo" | "sky";

const VARIANT_CLASSES: Record<Variant, string> = {
  neutral: "bg-slate-800 text-slate-300 border-slate-700",
  success: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  warning: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  danger: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  indigo: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  sky: "bg-sky-500/15 text-sky-300 border-sky-500/30",
};

export function Badge({
  children,
  variant = "neutral",
}: {
  children: ReactNode;
  variant?: Variant;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${VARIANT_CLASSES[variant]}`}
    >
      {children}
    </span>
  );
}
