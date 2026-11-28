import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Eye, Save, X } from "lucide-react";
import type { ClashProxyNode } from "@shared/types";
import { useI18n } from "@web/i18n";
import { api, type ProxySourceListItem } from "@web/lib/api";
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert";
import { Badge } from "@web/components/ui/badge";
import { Button } from "@web/components/ui/button";
import { Input, Textarea } from "@web/components/ui/input";

interface ProxySourceEditModalProps {
  open: boolean;
  source: ProxySourceListItem | null;
  onSaved: () => void;
  onClose: () => void;
  notify: (type: "success" | "error", text: string) => void;
}

export function ProxySourceEditModal({
  open,
  source,
  onSaved,
  onClose,
  notify,
}: ProxySourceEditModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const baseId = useId();

  const [name, setName] = useState("");
  const [prefix, setPrefix] = useState("");
  const [excludePattern, setExcludePattern] = useState("");
  const [providerInterval, setProviderInterval] = useState(3600);
  const [healthCheckUrl, setHealthCheckUrl] = useState("https://www.gstatic.com/generate_204");
  const [dialerProxy, setDialerProxy] = useState("");
  const [payload, setPayload] = useState("");
  const [loadingPayload, setLoadingPayload] = useState(false);
  const [payloadLoaded, setPayloadLoaded] = useState(false);
  const [previewNodes, setPreviewNodes] = useState<ClashProxyNode[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && source) {
      setName(source.name);
      setPrefix(source.prefix);
      setExcludePattern(source.excludePattern);
      setProviderInterval(source.providerInterval || 3600);
      setHealthCheckUrl(source.healthCheckUrl || "https://www.gstatic.com/generate_204");
      setDialerProxy(source.dialerProxy);
      setPayload("");
      setPayloadLoaded(false);
      setPreviewNodes(null);
    }
  }, [open, source]);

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
    if (open) onClose();
  }

  async function handleLoadPayload() {
    if (!source) return;
    setLoadingPayload(true);
    try {
      const res = await api.proxies.getPayload(source.id);
      setPayload(res.payload);
      setPayloadLoaded(true);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.editModal.decryptError"));
    } finally {
      setLoadingPayload(false);
    }
  }

  async function handleTestParse() {
    if (!payload.trim()) return;
    try {
      const res = await api.proxies.parsePreview({
        payload,
        prefix: prefix.trim() ? prefix.trimStart() : undefined,
        dialerProxy: dialerProxy.trim() || undefined,
        excludePattern: excludePattern.trim() || undefined,
      });
      setPreviewNodes(res.nodes);
      notify("success", t("proxies.parseSuccess", { count: res.count }));
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.parseFailed"));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!source) return;
    setSaving(true);
    try {
      const patch: Parameters<typeof api.proxies.update>[1] = {
        name: name.trim(),
        prefix: prefix.trim() ? prefix.trimStart() : "",
        excludePattern: excludePattern.trim(),
      };
      if (source.kind === "subscription") {
        patch.providerInterval = Number(providerInterval) || 3600;
        patch.healthCheckUrl = healthCheckUrl.trim() || "https://www.gstatic.com/generate_204";
      } else {
        patch.dialerProxy = dialerProxy.trim();
      }
      if (payload.trim().length > 0) {
        patch.payload = payload.trim();
      }

      const res = await api.proxies.update(source.id, patch);
      if (res.syncResult?.status === "ok") {
        notify("success", t("proxies.editModal.savedSynced", { count: res.syncResult.nodeCount }));
      } else if (res.syncResult?.status === "fallback") {
        notify(
          "error",
          t("proxies.editModal.savedFallback", {
            error: res.syncResult.error || t("common.unknownError"),
          })
        );
      } else if (res.syncResult?.status === "error") {
        notify(
          "error",
          t("proxies.editModal.savedSyncError", {
            error: res.syncResult.error || t("common.unknownError"),
          })
        );
      } else {
        notify("success", t("proxies.editModal.updated"));
      }
      onSaved();
      dialogRef.current?.close();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.editModal.updateFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      className="m-auto max-h-[90vh] w-[min(94vw,42rem)] overflow-hidden rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-xl"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
        <div>
          <h1 id={titleId} className="font-heading text-base font-semibold text-foreground">
            {t("proxies.editModal.title", { name: source?.name ?? "" })}
          </h1>
          <p className="text-xs text-muted-foreground">
            {source?.kind === "subscription"
              ? t("proxies.editModal.subtitleSub")
              : t("proxies.editModal.subtitleStatic")}{" "}
            · {t("proxies.editModal.subtitleSuffix")}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => dialogRef.current?.close()}
          aria-label={t("common.closeDialog")}
        >
          <X className="size-4" />
        </Button>
      </div>

      <form
        id={`${baseId}-form`}
        onSubmit={handleSubmit}
        className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={`${baseId}-name`} className="block text-xs font-medium text-foreground">
              {t("proxies.editModal.nameLabel")}
            </label>
            <Input
              id={`${baseId}-name`}
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${baseId}-prefix`} className="block text-xs font-medium text-foreground">
              {t("proxies.editModal.prefixLabel")}
            </label>
            <Input
              id={`${baseId}-prefix`}
              placeholder={t("proxies.editModal.prefixPlaceholder")}
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${baseId}-exclude`} className="block text-xs font-medium text-foreground">
              {t("proxies.editModal.excludeLabel")}
            </label>
            <Input
              id={`${baseId}-exclude`}
              placeholder={t("proxies.editModal.excludePlaceholder")}
              value={excludePattern}
              onChange={(e) => setExcludePattern(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          {source?.kind === "subscription" ? (
            <div className="space-y-1">
              <label
                htmlFor={`${baseId}-interval`}
                className="block text-xs font-medium text-foreground"
              >
                {t("proxies.editModal.intervalLabel")}
              </label>
              <Input
                id={`${baseId}-interval`}
                type="number"
                min={300}
                max={604800}
                value={providerInterval}
                onChange={(e) => setProviderInterval(Number(e.target.value))}
              />
            </div>
          ) : (
            <div className="space-y-1">
              <label
                htmlFor={`${baseId}-dialer`}
                className="block text-xs font-medium text-foreground"
              >
                {t("proxies.editModal.dialerLabel")}
              </label>
              <Input
                id={`${baseId}-dialer`}
                placeholder={t("proxies.editModal.dialerPlaceholder")}
                value={dialerProxy}
                onChange={(e) => setDialerProxy(e.target.value)}
              />
            </div>
          )}
        </div>

        {source?.kind === "subscription" && (
          <div className="space-y-1">
            <label htmlFor={`${baseId}-hc`} className="block text-xs font-medium text-foreground">
              {t("proxies.editModal.healthCheckLabel")}
            </label>
            <Input
              id={`${baseId}-hc`}
              type="url"
              value={healthCheckUrl}
              onChange={(e) => setHealthCheckUrl(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
        )}

        <div className="space-y-1.5 border-t border-border pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`${baseId}-payload`}
              className="text-xs font-medium text-foreground"
            >
              {source?.kind === "subscription"
                ? t("proxies.editModal.replaceUrlLabel")
                : t("proxies.editModal.replaceStaticLabel")}
            </label>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                loading={loadingPayload}
                onClick={handleLoadPayload}
              >
                <Eye />
                {payloadLoaded
                  ? t("proxies.editModal.reloadPlaintext")
                  : t("proxies.editModal.loadCurrent")}
              </Button>
              {source?.kind === "static" && payload.trim().length > 0 && (
                <Button type="button" size="xs" variant="outline" onClick={handleTestParse}>
                  {t("proxies.editModal.testParse")}
                </Button>
              )}
            </div>
          </div>
          <Textarea
            id={`${baseId}-payload`}
            rows={source?.kind === "subscription" ? 2 : 5}
            placeholder={t("proxies.editModal.payloadPlaceholder")}
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            className="font-mono text-xs"
          />
          <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <KeyRound className="size-3" />
            {t("proxies.editModal.payloadHint")}
          </p>
        </div>

        {previewNodes && (
          <Alert variant="success">
            <CheckCircle2 />
            <AlertTitle className="text-xs">
              {t("proxies.previewTitle", { count: previewNodes.length })}
            </AlertTitle>
            <AlertDescription className="mt-2 flex flex-wrap gap-1.5">
              {previewNodes.map((n, idx) => (
                <Badge key={idx} variant="success" size="sm">
                  {n.name} · {n.type.toUpperCase()} ({n.server}:{n.port})
                </Badge>
              ))}
            </AlertDescription>
          </Alert>
        )}
      </form>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <Button type="button" variant="outline" size="sm" onClick={() => dialogRef.current?.close()}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" size="sm" form={`${baseId}-form`} loading={saving}>
          <Save />
          {t("proxies.editModal.saveChanges")}
        </Button>
      </div>
    </dialog>
  );
}
