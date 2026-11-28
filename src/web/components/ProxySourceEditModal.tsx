import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Eye, Save, X } from "lucide-react";
import type { ClashProxyNode } from "@shared/types";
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
      notify("error", err instanceof Error ? err.message : "解密加载内容失败");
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
      notify("success", `成功解析 ${res.count} 个节点`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "解析失败");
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
        notify("success", `已保存并重新同步 ${res.syncResult.nodeCount} 个节点`);
      } else if (res.syncResult?.status === "fallback") {
        notify(
          "error",
          `配置已保存，但重新拉取失败（使用缓存兜底）：${res.syncResult.error || "未知错误"}`
        );
      } else if (res.syncResult?.status === "error") {
        notify("error", `配置已保存，但重新拉取失败：${res.syncResult.error || "未知错误"}`);
      } else {
        notify("success", "节点源配置已更新");
      }
      onSaved();
      dialogRef.current?.close();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "更新失败");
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
            编辑节点源 — {source?.name}
          </h1>
          <p className="text-xs text-muted-foreground">
            {source?.kind === "subscription" ? "机场订阅 URL" : "自建静态节点"} · 修改内容或筛选参数将自动重算节点缓存
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => dialogRef.current?.close()}
          aria-label="关闭弹窗"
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
              名称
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
              节点名前缀（可选）
            </label>
            <Input
              id={`${baseId}-prefix`}
              placeholder="如 [A] 或 [自建] "
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={`${baseId}-exclude`} className="block text-xs font-medium text-foreground">
              过滤无效节点正则（可选）
            </label>
            <Input
              id={`${baseId}-exclude`}
              placeholder="如 (?i)过期|剩余|官网"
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
                Provider 更新周期（秒）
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
                前置中转 dialer-proxy（可选）
              </label>
              <Input
                id={`${baseId}-dialer`}
                placeholder="如 HK 或 Auto"
                value={dialerProxy}
                onChange={(e) => setDialerProxy(e.target.value)}
              />
            </div>
          )}
        </div>

        {source?.kind === "subscription" && (
          <div className="space-y-1">
            <label htmlFor={`${baseId}-hc`} className="block text-xs font-medium text-foreground">
              健康检查 URL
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
              {source?.kind === "subscription" ? "替换订阅 URL（可选）" : "替换静态节点内容（可选）"}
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
                {payloadLoaded ? "重新载入明文" : "载入当前内容"}
              </Button>
              {source?.kind === "static" && payload.trim().length > 0 && (
                <Button type="button" size="xs" variant="outline" onClick={handleTestParse}>
                  测试解析
                </Button>
              )}
            </div>
          </div>
          <Textarea
            id={`${baseId}-payload`}
            rows={source?.kind === "subscription" ? 2 : 5}
            placeholder="留空则保留当前已 AES-GCM 加密保存的内容；输入或修改后将重新加密存储"
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            className="font-mono text-xs"
          />
          <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <KeyRound className="size-3" />
            默认不回显密钥/订阅链接，仅在点击「载入当前内容」时临时解密展示
          </p>
        </div>

        {previewNodes && (
          <Alert variant="success">
            <CheckCircle2 />
            <AlertTitle className="text-xs">解析预览（共 {previewNodes.length} 个节点）</AlertTitle>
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
          取消
        </Button>
        <Button type="submit" size="sm" form={`${baseId}-form`} loading={saving}>
          <Save />
          保存修改
        </Button>
      </div>
    </dialog>
  );
}
