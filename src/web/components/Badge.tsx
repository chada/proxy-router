import type { ReactNode } from "react";
import { Badge as CossBadge } from "@web/components/ui/badge";

type LegacyVariant = "neutral" | "success" | "warning" | "danger" | "indigo" | "sky";

const VARIANT_MAP = {
  neutral: "secondary",
  success: "success",
  warning: "warning",
  danger: "error",
  indigo: "outline",
  sky: "info",
} as const;

export function Badge({
  children,
  variant = "neutral",
}: {
  children: ReactNode;
  variant?: LegacyVariant;
}) {
  return <CossBadge variant={VARIANT_MAP[variant]}>{children}</CossBadge>;
}
