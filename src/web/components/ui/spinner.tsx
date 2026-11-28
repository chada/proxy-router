import { Loader2 } from "lucide-react";
import type * as React from "react";
import { useOptionalI18n } from "@web/i18n";
import { cn } from "@web/lib/utils";

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof Loader2>): React.ReactElement {
  const { t } = useOptionalI18n();
  return (
    <Loader2
      aria-label={t("common.loading")}
      className={cn("animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
