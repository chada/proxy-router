import { useEffect, useId, useRef, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, X } from "lucide-react";
import type { TargetClient } from "@shared/types";
import { useI18n, type TranslateFn } from "@web/i18n";
import { cn } from "@web/lib/utils";
import { Button } from "@web/components/ui/button";
import { ClientIcon } from "@web/components/ClientIcon";

interface QrModalProps {
  open: boolean;
  title: string;
  url: string;
  client: TargetClient;
  mode?: "config" | "nodes";
  onClose: () => void;
}

function toUtf8Base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function buildClientDeepLink(
  client: TargetClient,
  mode: "config" | "nodes",
  url: string,
  title: string,
  t: TranslateFn
): { deepLink: string | null; label: string; hint?: string } {
  if (mode === "nodes") {
    return {
      deepLink: `sub://${toUtf8Base64Url(url)}?remarks=${encodeURIComponent(title)}`,
      label: t("qr.nodesDeepLinkLabel"),
    };
  }
  switch (client) {
    case "shadowrocket":
      return {
        deepLink: `shadowrocket://config/add/${encodeURIComponent(url)}`,
        label: t("qr.shadowrocketDeepLinkLabel"),
      };
    case "surge":
      return {
        deepLink: `surge:///install-config?url=${encodeURIComponent(url)}`,
        label: t("qr.surgeDeepLinkLabel"),
      };
    case "loon":
      return {
        deepLink: `loon://import?sub=${encodeURIComponent(url)}`,
        label: t("qr.loonDeepLinkLabel"),
      };
    case "singbox":
      return {
        deepLink: `sing-box://import-remote-profile?url=${encodeURIComponent(url)}#${encodeURIComponent(title)}`,
        label: t("qr.singboxDeepLinkLabel"),
      };
    case "quantumultx":
      return {
        deepLink: null,
        label: t("qr.qxLinkLabel"),
        hint: t("qr.qxHint"),
      };
    case "clash":
    case "openclash":
      return {
        deepLink: `clash://install-config?url=${encodeURIComponent(url)}`,
        label: t("qr.clashDeepLinkLabel"),
      };
  }
}

export function QrModal({ open, title, url, client, mode = "config", onClose }: QrModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [qrDataUrl, setQrDataUrl] = useState("");
  const meta = buildClientDeepLink(client, mode, url, title, t);
  const defaultUseDeepLink = Boolean(meta.deepLink) && client !== "quantumultx";
  const [useDeepLink, setUseDeepLink] = useState(defaultUseDeepLink);
  const [copied, setCopied] = useState(false);

  const displayValue = useDeepLink && meta.deepLink ? meta.deepLink : url;

  useEffect(() => {
    setUseDeepLink(Boolean(meta.deepLink) && client !== "quantumultx");
  }, [client, mode, url, meta.deepLink]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for browsers without native `closedby="any"` support (e.g., Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  useEffect(() => {
    if (!open || !displayValue) return;
    QRCode.toDataURL(displayValue, {
      margin: 2,
      width: 240,
      color: { dark: "#171717", light: "#ffffff" },
    })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(""));
  }, [open, displayValue]);

  function handleDialogClose() {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = "";
    onClose();
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(displayValue);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      className="m-auto w-[min(94vw,26rem)] overflow-hidden rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <ClientIcon client={client} className="size-4" />
          <h2 id={titleId} className="truncate font-heading text-sm font-semibold text-foreground">
            {t("qr.title", { title })}
          </h2>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => dialogRef.current?.close()}
          aria-label={t("common.closeDialog")}
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex flex-col items-center gap-4 p-5">
        {meta.deepLink ? (
          <div className="inline-flex rounded-lg border border-border bg-muted/72 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setUseDeepLink(true)}
              className={cn(
                "cursor-pointer rounded-md px-3 py-1.5 font-medium transition-all",
                useDeepLink
                  ? "bg-background text-foreground shadow-xs/5 ring-1 ring-border dark:bg-input/64"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {meta.label}
            </button>
            <button
              type="button"
              onClick={() => setUseDeepLink(false)}
              className={cn(
                "cursor-pointer rounded-md px-3 py-1.5 font-medium transition-all",
                !useDeepLink
                  ? "bg-background text-foreground shadow-xs/5 ring-1 ring-border dark:bg-input/64"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t("qr.rawUrl")}
            </button>
          </div>
        ) : (
          meta.hint && (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-center text-xs text-muted-foreground">
              {meta.hint}
            </p>
          )
        )}

        <div className="overflow-hidden rounded-xl border border-border bg-white p-3 shadow-xs">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt={t("qr.alt", { title })} width={224} height={224} />
          ) : (
            <div className="flex size-56 items-center justify-center text-xs text-neutral-500">
              {t("qr.generating")}
            </div>
          )}
        </div>

        <div className="w-full rounded-lg border border-border bg-muted/50 px-3 py-2">
          <p className="break-all font-mono text-[11px] leading-relaxed text-muted-foreground">
            {displayValue}
          </p>
        </div>

        <div className="flex w-full gap-2">
          <Button onClick={handleCopy} className="flex-1">
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            {copied ? t("common.copied") : t("qr.copyUrl")}
          </Button>
          <Button variant="outline" onClick={() => dialogRef.current?.close()}>
            {t("common.close")}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
