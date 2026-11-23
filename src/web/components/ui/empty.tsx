import type * as React from "react";
import { cn } from "@web/lib/utils";

export function Empty({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      data-slot="empty"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-muted/24 px-6 py-10 text-center",
        className
      )}
      {...props}
    />
  );
}

export function EmptyMedia({
  className,
  ...props
}: React.ComponentProps<"div">): React.ReactElement {
  return (
    <div
      data-slot="empty-media"
      className={cn(
        "flex size-10 items-center justify-center rounded-xl border bg-background text-muted-foreground shadow-xs/5",
        className
      )}
      {...props}
    />
  );
}

export function EmptyTitle({
  className,
  ...props
}: React.ComponentProps<"h3">): React.ReactElement {
  return (
    <h3
      data-slot="empty-title"
      className={cn("font-heading text-sm font-semibold text-foreground", className)}
      {...props}
    />
  );
}

export function EmptyDescription({
  className,
  ...props
}: React.ComponentProps<"p">): React.ReactElement {
  return (
    <p
      data-slot="empty-description"
      className={cn("max-w-md text-xs leading-relaxed text-muted-foreground", className)}
      {...props}
    />
  );
}
