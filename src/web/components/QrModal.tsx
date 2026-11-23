import { useEffect, useId, useRef, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, X } from "lucide-react";
import type { TargetClient } from "@shared/types";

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

export function QrModal({ open, title, url, client, mode = "config", onClose }: QrModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [useDeepLink, setUseDeepLink] = useState(client === "shadowrocket" || mode === "nodes");
  const [copied, setCopied] = useState(false);

  const displayValue =
    mode === "nodes" && useDeepLink
      ? `sub://${toUtf8Base64Url(url)}?remarks=${encodeURIComponent(title)}`
      : client === "shadowrocket" && useDeepLink
        ? `shadowrocket://config/add/${encodeURIComponent(url)}`
        : client !== "shadowrocket" && useDeepLink
          ? `clash://install-config?url=${encodeURIComponent(url)}`
          : url;

  useEffect(() => {
    setUseDeepLink(client === "shadowrocket" || mode === "nodes");
  }, [client, mode, url]);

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
      color: { dark: "#0f172a", light: "#ffffff" },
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
      className="m-auto w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <h2 id={titleId} className="text-base font-semibold text-slate-50">
          扫码导入 — {title}
        </h2>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="关闭弹窗"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-col items-center gap-4 p-6">
        <div className="flex gap-2 rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
          <button
            type="button"
            onClick={() => setUseDeepLink(true)}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              useDeepLink ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {mode === "nodes"
              ? "小火箭节点一键订阅 (sub://)"
              : client === "shadowrocket"
                ? "小火箭配置一键导入"
                : "Clash 一键导入链接"}
          </button>
          <button
            type="button"
            onClick={() => setUseDeepLink(false)}
            className={`rounded-md px-3 py-1.5 font-medium transition ${
              !useDeepLink ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            原始订阅 URL
          </button>
        </div>

        <div className="overflow-hidden rounded-xl bg-white p-3 shadow-inner">
          {qrDataUrl ? (
            <img src={qrDataUrl} alt={`${title} 订阅二维码`} width={240} height={240} />
          ) : (
            <div className="flex h-60 w-60 items-center justify-center text-xs text-slate-500">
              生成二维码中...
            </div>
          )}
        </div>

        <div className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5">
          <p className="break-all font-mono text-xs text-slate-300">{displayValue}</p>
        </div>

        <div className="flex w-full gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-sm font-medium text-white hover:bg-indigo-500"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? "已复制" : "复制链接"}
          </button>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-200 hover:bg-slate-700"
          >
            关闭
          </button>
        </div>
      </div>
    </dialog>
  );
}
