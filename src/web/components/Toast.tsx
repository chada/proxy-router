import { useEffect, useRef } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { useI18n } from "@web/i18n";

export interface ToastMessage {
  id: number;
  type: "success" | "error";
  text: string;
  count: number;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  announcement: string;
  onDismiss: (id: number) => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
}

export function ToastContainer({
  toasts,
  announcement,
  onDismiss,
  onPause,
  onResume,
}: ToastContainerProps) {
  const { t: tr } = useI18n();
  const regionRef = useRef<HTMLDivElement>(null);
  const closeBtnRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    const el = regionRef.current as (HTMLDivElement & {
      showPopover?: () => void;
      hidePopover?: () => void;
    }) | null;
    if (!el || typeof el.showPopover !== "function" || typeof el.hidePopover !== "function") {
      return;
    }
    try {
      const isOpen = el.matches(":popover-open");
      if (toasts.length > 0 && !isOpen) {
        el.showPopover();
      } else if (toasts.length === 0 && isOpen) {
        el.hidePopover();
      }
    } catch {
      // Ignore transient top-layer state errors
    }
  }, [toasts.length]);

  function handleDismissClick(id: number, idx: number) {
    const wasFocused = closeBtnRefs.current.get(id) === document.activeElement;
    const remaining = toasts.filter((t) => t.id !== id);
    onDismiss(id);
    if (wasFocused && remaining.length > 0) {
      const nextToast = remaining[Math.min(idx, remaining.length - 1)];
      requestAnimationFrame(() => {
        closeBtnRefs.current.get(nextToast.id)?.focus();
      });
    }
  }

  return (
    <>
      <p className="sr-only">{tr("toast.regionTitle")}</p>
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>

      <div
        ref={regionRef}
        role="region"
        aria-label={tr("toast.regionAria")}
        {...({ popover: "manual" } as Record<string, string>)}
        className="pr-toast-region pointer-events-none flex w-full max-w-[calc(100vw-2rem)] flex-col gap-2 sm:max-w-sm"
      >
        {toasts.map((t, idx) => (
          <div
            key={t.id}
            onMouseEnter={() => onPause(t.id)}
            onMouseLeave={() => onResume(t.id)}
            onFocus={() => onPause(t.id)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                onResume(t.id);
              }
            }}
            className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-border bg-popover px-3.5 py-2.5 text-xs font-medium text-popover-foreground shadow-lg"
          >
            {t.type === "success" ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 break-words leading-snug">{t.text}</span>
            {t.count > 1 && (
              <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
                ×{t.count}
              </span>
            )}
            <button
              ref={(el) => {
                if (el) closeBtnRefs.current.set(t.id, el);
                else closeBtnRefs.current.delete(t.id);
              }}
              type="button"
              onClick={() => handleDismissClick(t.id, idx)}
              aria-label={tr("toast.closeAria")}
              className="-mr-1 shrink-0 cursor-pointer rounded-md p-0.5 text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
