import { Loader2 } from "lucide-react";
import type * as React from "react";
import { cn } from "@web/lib/utils";

export function Spinner({
  className,
  ...props
}: React.ComponentProps<typeof Loader2>): React.ReactElement {
  return (
    <Loader2
      aria-label="加载中"
      className={cn("animate-spin", className)}
      role="status"
      {...props}
    />
  );
}
