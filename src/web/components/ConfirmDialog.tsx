import { useEffect, useId, useRef } from "react";
import { AlertTriangle, X } from "lucide-react";
import { useI18n } from "@web/i18n";
import { Button } from "@web/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  secondaryLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "destructive";
  loading?: boolean;
  onConfirm: () => void;
  onSecondary?: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  secondaryLabel,
  cancelLabel,
  variant = "default",
  loading = false,
  onConfirm,
  onSecondary,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useI18n();
  const resolvedConfirmLabel = confirmLabel ?? t("common.confirm");
  const resolvedCancelLabel = cancelLabel ?? t("common.cancel");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleDialogClose() {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = "";
    if (open) onCancel();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClose={handleDialogClose}
      className="m-auto w-[min(92vw,28rem)] overflow-hidden rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-xl"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex items-start gap-2.5">
          {variant === "destructive" && (
            <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-destructive/12 text-destructive-foreground">
              <AlertTriangle className="size-4" aria-hidden="true" />
            </div>
          )}
          <h1 id={titleId} className="font-heading text-base font-semibold text-foreground">
            {title}
          </h1>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => dialogRef.current?.close()}
          aria-label={t("common.closeDialog")}
          disabled={loading}
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="px-5 py-4">
        <p id={descId} className="text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          autoFocus
          disabled={loading}
          onClick={() => dialogRef.current?.close()}
        >
          {resolvedCancelLabel}
        </Button>
        {secondaryLabel && onSecondary && (
          <Button
            type="button"
            variant="destructive-outline"
            size="sm"
            disabled={loading}
            onClick={onSecondary}
          >
            {secondaryLabel}
          </Button>
        )}
        <Button
          type="button"
          variant={variant === "destructive" ? "destructive" : "default"}
          size="sm"
          loading={loading}
          onClick={onConfirm}
        >
          {resolvedConfirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
