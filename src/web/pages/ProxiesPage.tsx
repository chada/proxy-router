import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Layers,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  X,
} from "lucide-react";
import type { ClashProxyNode, ProxySourceKind, SubscriptionUserinfo } from "@shared/types";
import { useI18n, type Locale, type TranslateFn } from "@web/i18n";
import {
  api,
  type AggregatedNodesResponse,
  type ProxySourceListItem,
} from "@web/lib/api";
import { cn } from "@web/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert";
import { Badge } from "@web/components/ui/badge";
import { Button } from "@web/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@web/components/ui/card";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "@web/components/ui/empty";
import {
  Frame,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@web/components/ui/frame";
import { Input, Select, Textarea } from "@web/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table";
import { ConfirmDialog } from "@web/components/ConfirmDialog";
import { ProxySourceEditModal } from "@web/components/ProxySourceEditModal";

interface ProxiesPageProps {
  notify: (type: "success" | "error", text: string) => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

function formatUserinfo(
  info: SubscriptionUserinfo | null,
  t: TranslateFn,
  locale: Locale
): string | null {
  if (!info) return null;
  const parts: string[] = [];
  if (info.total && info.total > 0) {
    const used = (info.upload ?? 0) + (info.download ?? 0);
    parts.push(
      t("proxies.usedTraffic", { used: formatBytes(used), total: formatBytes(info.total) })
    );
  }
  if (info.expire && info.expire > 0) {
    const d = new Date(info.expire * 1000);
    parts.push(t("proxies.expiresAt", { date: d.toLocaleDateString(locale) }));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function TrafficBar({
  info,
  t,
  locale,
}: {
  info: SubscriptionUserinfo;
  t: TranslateFn;
  locale: Locale;
}) {
  const hasTraffic = Boolean(info.total && info.total > 0);
  const used = (info.upload ?? 0) + (info.download ?? 0);
  const pct = hasTraffic ? Math.min(100, Math.max(0, (used / info.total!) * 100)) : 0;
  const expireStr =
    info.expire && info.expire > 0 ? new Date(info.expire * 1000).toLocaleDateString(locale) : null;

  if (!hasTraffic && !expireStr) return null;

  return (
    <div className="mt-2 max-w-md space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        {hasTraffic && (
          <span className="font-mono tabular-nums text-foreground">
            {t("proxies.usedTrafficPct", {
              used: formatBytes(used),
              total: formatBytes(info.total),
              pct: pct.toFixed(0),
            })}
          </span>
        )}
        {expireStr && (
          <span className="tabular-nums">{t("proxies.expiresAt", { date: expireStr })}</span>
        )}
      </div>
      {hasTraffic && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={cn(
              "h-full rounded-full transition-[width]",
              pct >= 90 ? "bg-destructive" : pct >= 75 ? "bg-warning" : "bg-primary"
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function ProxiesPage({ notify }: ProxiesPageProps) {
  const { locale, t } = useI18n();
  const [items, setItems] = useState<ProxySourceListItem[]>([]);
  const [pool, setPool] = useState<AggregatedNodesResponse | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  const [kind, setKind] = useState<ProxySourceKind>("subscription");
  const [name, setName] = useState("");
  const [subPayload, setSubPayload] = useState("");
  const [staticPayload, setStaticPayload] = useState("");
  const [prefix, setPrefix] = useState("");
  const [dialerProxy, setDialerProxy] = useState("");
  const [subExcludePattern, setSubExcludePattern] = useState(
    "(?i)过期|剩余|官网|流量|重置|套餐|到期"
  );
  const [staticExcludePattern, setStaticExcludePattern] = useState("");
  const [interval, setInterval] = useState(3600);
  const [showAdvancedAdd, setShowAdvancedAdd] = useState(false);
  const [previewNodes, setPreviewNodes] = useState<ClashProxyNode[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [editingSource, setEditingSource] = useState<ProxySourceListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProxySourceListItem | null>(null);

  const payload = kind === "subscription" ? subPayload : staticPayload;
  const setPayload = kind === "subscription" ? setSubPayload : setStaticPayload;
  const excludePattern = kind === "subscription" ? subExcludePattern : staticExcludePattern;
  const setExcludePattern =
    kind === "subscription" ? setSubExcludePattern : setStaticExcludePattern;

  // Unified Node Pool filters
  const [nodeSearch, setNodeSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [protoFilter, setProtoFilter] = useState("all");

  const load = useCallback(async () => {
    try {
      const [listRes, poolRes] = await Promise.all([api.proxies.list(), api.proxies.nodes()]);
      setItems(listRes.items);
      setPool(poolRes);
      setLoadedOnce((prev) => {
        if (!prev && listRes.items.length === 0) {
          setShowAddForm(true);
        }
        return true;
      });
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.loadFailed"));
    }
  }, [notify, t]);

  useEffect(() => {
    void load();
  }, [load]);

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
    setSubmitting(true);
    try {
      const res = await api.proxies.create({
        name: name.trim(),
        kind,
        payload: payload.trim(),
        providerInterval: interval,
        prefix: prefix.trim() ? prefix.trimStart() : "",
        dialerProxy: kind === "static" ? dialerProxy.trim() : "",
        excludePattern: excludePattern.trim(),
        enabled: true,
      });
      setName("");
      if (kind === "subscription") {
        setSubPayload("");
      } else {
        setStaticPayload("");
      }
      setPrefix("");
      setDialerProxy("");
      setPreviewNodes(null);
      setShowAddForm(false);
      if (res.syncResult?.status === "ok") {
        notify("success", t("proxies.createdSynced", { count: res.syncResult.nodeCount }));
      } else if (res.syncResult?.error) {
        notify("error", t("proxies.createdSyncError", { error: res.syncResult.error }));
      } else {
        notify("success", t("proxies.createdSaved"));
      }
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.saveFailed"));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncOne(id: string) {
    setSyncingId(id);
    try {
      const res = await api.proxies.sync(id);
      if (res.result.status === "ok") {
        notify(
          "success",
          t("proxies.syncOk", { count: res.result.nodeCount, ms: res.result.durationMs })
        );
      } else if (res.result.status === "fallback") {
        notify(
          "error",
          t("proxies.syncFallback", {
            count: res.result.nodeCount,
            error: res.result.error ?? "",
          })
        );
      } else {
        notify(
          "error",
          t("proxies.syncError", { error: res.result.error || t("common.unknownError") })
        );
      }
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.syncFailed"));
    } finally {
      setSyncingId(null);
    }
  }

  async function handleSyncAll() {
    setSyncingAll(true);
    try {
      const res = await api.proxies.syncAll();
      notify(
        "success",
        t("proxies.syncAllSuccess", {
          total: res.total,
          succeeded: res.succeeded,
          fallback: res.fallback,
          failed: res.failed,
          totalNodes: res.totalNodes,
        })
      );
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.syncAllFailed"));
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleToggle(item: ProxySourceListItem) {
    try {
      await api.proxies.update(item.id, { enabled: !item.enabled });
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.toggleFailed"));
    }
  }

  async function runDelete(id: string) {
    try {
      await api.proxies.delete(id);
      notify("success", t("proxies.deleted"));
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("proxies.deleteFailed"));
    }
  }

  const allProtocols = Array.from(new Set((pool?.nodes ?? []).map((n) => n.type))).sort();
  const filteredPoolNodes = (pool?.nodes ?? []).filter((n) => {
    if (sourceFilter !== "all" && n.sourceId !== sourceFilter) return false;
    if (protoFilter !== "all" && n.type !== protoFilter) return false;
    if (nodeSearch.trim()) {
      const q = nodeSearch.trim().toLowerCase();
      return (
        n.name.toLowerCase().includes(q) ||
        n.server.toLowerCase().includes(q) ||
        n.sourceName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            {t("proxies.title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("proxies.subtitleBefore")}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
              proxies
            </code>
            {t("proxies.subtitleMid")}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
              proxy-groups
            </code>
            {t("proxies.subtitleAfter")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setShowAddForm((v) => !v)}
          >
            {showAddForm ? <X /> : <Plus />}
            {showAddForm ? t("proxies.collapseForm") : t("proxies.addSource")}
          </Button>
          <Button onClick={handleSyncAll} disabled={syncingAll || items.length === 0}>
            <RefreshCw className={syncingAll ? "animate-spin" : ""} />
            {syncingAll ? t("proxies.syncingAll") : t("proxies.syncAll")}
          </Button>
        </div>
      </div>

      {/* Collapsible Add Form */}
      {showAddForm && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("proxies.addTitle")}</CardTitle>
            <CardDescription>{t("proxies.addDesc")}</CardDescription>
            <CardAction>
              <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setKind("subscription");
                    setPreviewNodes(null);
                  }}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-all",
                    kind === "subscription"
                      ? "bg-background text-foreground shadow-xs/5 ring-1 ring-border dark:bg-input/64"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Link2 className="size-3.5" />
                  {t("proxies.kindSubscription")}
                </button>
                <button
                  type="button"
                  onClick={() => setKind("static")}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-all",
                    kind === "static"
                      ? "bg-background text-foreground shadow-xs/5 ring-1 ring-border dark:bg-input/64"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Server className="size-3.5" />
                  {t("proxies.kindStatic")}
                </button>
              </div>
            </CardAction>
          </CardHeader>

          <CardPanel>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-3 md:grid-cols-12">
                <div className="space-y-1 md:col-span-5">
                  <label
                    htmlFor="px-name"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    {t("proxies.nameLabel")}
                  </label>
                  <Input
                    id="px-name"
                    required
                    placeholder={
                      kind === "subscription"
                        ? t("proxies.namePlaceholderSub")
                        : t("proxies.namePlaceholderStatic")
                    }
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="space-y-1 md:col-span-7">
                  <label
                    htmlFor="px-prefix"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    {t("proxies.prefixLabel")}
                  </label>
                  <Input
                    id="px-prefix"
                    placeholder={t("proxies.prefixPlaceholder")}
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="px-payload"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  {kind === "subscription"
                    ? t("proxies.payloadLabelSub")
                    : t("proxies.payloadLabelStatic")}
                </label>
                <Textarea
                  id="px-payload"
                  required
                  rows={kind === "subscription" ? 2 : 5}
                  placeholder={
                    kind === "subscription"
                      ? t("proxies.payloadPlaceholderSub")
                      : t("proxies.payloadPlaceholderStatic")
                  }
                  value={payload}
                  onChange={(e) => setPayload(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="rounded-lg border border-border/80 bg-muted/25">
                <button
                  type="button"
                  onClick={() => setShowAdvancedAdd((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <span>{t("proxies.advancedOptions")}</span>
                  {showAdvancedAdd ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
                {showAdvancedAdd && (
                  <div className="grid gap-3 border-t border-border/60 p-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="px-exclude"
                        className="block text-xs font-medium text-muted-foreground"
                      >
                        {t("proxies.excludeLabel")}
                      </label>
                      <Input
                        id="px-exclude"
                        placeholder={
                          kind === "subscription"
                            ? t("proxies.excludePlaceholderSub")
                            : t("proxies.excludePlaceholderStatic")
                        }
                        value={excludePattern}
                        onChange={(e) => setExcludePattern(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>

                    {kind === "subscription" ? (
                      <div className="space-y-1">
                        <label
                          htmlFor="px-interval"
                          className="block text-xs font-medium text-muted-foreground"
                        >
                          {t("proxies.intervalLabel")}
                        </label>
                        <Input
                          id="px-interval"
                          type="number"
                          min={300}
                          value={interval}
                          onChange={(e) => setInterval(Number(e.target.value))}
                        />
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label
                          htmlFor="px-dialer"
                          className="block text-xs font-medium text-muted-foreground"
                        >
                          {t("proxies.dialerLabel")}
                        </label>
                        <Input
                          id="px-dialer"
                          placeholder={t("proxies.dialerPlaceholder")}
                          value={dialerProxy}
                          onChange={(e) => setDialerProxy(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                )}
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

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" loading={submitting}>
                  <Plus />
                  {t("proxies.saveAndFetch")}
                </Button>
                {kind === "static" && (
                  <Button type="button" variant="outline" onClick={handleTestParse}>
                    {t("proxies.testParse")}
                  </Button>
                )}
                <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <KeyRound className="size-3.5" />
                  {t("proxies.aesStorageHint")}
                </span>
              </div>
            </form>
          </CardPanel>
        </Card>
      )}

      {/* Existing Proxy Sources List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            {t("proxies.configuredTitle", { count: items.length })}
          </h3>
        </div>

        {loadedOnce && items.length === 0 ? (
          <Empty>
            <EmptyMedia>
              <Server className="size-5" />
            </EmptyMedia>
            <EmptyTitle>{t("proxies.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("proxies.emptyDesc")}</EmptyDescription>
          </Empty>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const expanded = expandedSourceId === item.id;
              const summaryText =
                item.kind === "static" && !item.summary.startsWith("(")
                  ? t("proxies.staticNodesSummary", { count: item.nodeCount })
                  : item.summary;
              return (
                <Card key={item.id}>
                  <CardPanel className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-foreground">{item.name}</span>
                          <Badge variant={item.kind === "subscription" ? "outline" : "info"}>
                            {item.kind === "subscription"
                              ? t("proxies.badgeSub")
                              : t("proxies.badgeStatic")}
                          </Badge>
                          <Badge
                            variant={
                              item.lastSyncStatus === "ok"
                                ? "success"
                                : item.lastSyncStatus === "fallback"
                                  ? "warning"
                                  : item.lastSyncStatus === "error"
                                    ? "error"
                                    : "secondary"
                            }
                          >
                            {t("proxies.badgeNodes", { count: item.nodeCount })}
                          </Badge>
                          {item.prefix && (
                            <Badge variant="secondary">
                              {t("proxies.badgePrefix", { prefix: item.prefix })}
                            </Badge>
                          )}
                          {item.dialerProxy && (
                            <Badge variant="warning">
                              {t("proxies.badgeRelay", { dialer: item.dialerProxy })}
                            </Badge>
                          )}
                          {!item.enabled && (
                            <Badge variant="secondary">{t("common.disabled")}</Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="font-mono">{summaryText}</span>
                          {item.lastSyncedAt && (
                            <span>
                              {t("proxies.lastSynced", {
                                time: new Date(item.lastSyncedAt).toLocaleString(locale),
                              })}
                            </span>
                          )}
                        </div>

                        {item.userinfo && <TrafficBar info={item.userinfo} t={t} locale={locale} />}

                        {item.lastSyncError && (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-destructive-foreground">
                            <AlertCircle className="size-3.5 shrink-0" />
                            <span>{t("proxies.syncHint", { error: item.lastSyncError })}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => handleSyncOne(item.id)}
                          disabled={syncingId === item.id}
                        >
                          <RefreshCw className={syncingId === item.id ? "animate-spin" : ""} />
                          {t("proxies.syncNodes")}
                        </Button>
                        {item.parsedNodes.length > 0 && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => setExpandedSourceId(expanded ? null : item.id)}
                          >
                            {expanded ? <ChevronDown /> : <ChevronRight />}
                            {t("proxies.viewNodes")}
                          </Button>
                        )}
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setEditingSource(item)}
                        >
                          <Pencil />
                          {t("common.edit")}
                        </Button>
                        <Button size="xs" variant="ghost" onClick={() => handleToggle(item)}>
                          {item.enabled ? t("common.disable") : t("common.enable")}
                        </Button>
                        <Button
                          size="icon-xs"
                          variant="destructive-outline"
                          onClick={() => setDeleteTarget(item)}
                          aria-label={t("proxies.deleteSourceAria")}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>

                    {expanded && item.parsedNodes.length > 0 && (
                      <div className="max-h-56 overflow-y-auto rounded-lg border border-border bg-muted/35 p-2">
                        <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                          {item.parsedNodes.map((n, i) => (
                            <div
                              key={`${n.name}-${i}`}
                              className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background px-2.5 py-1.5 text-xs"
                            >
                              <span className="truncate font-medium text-foreground">{n.name}</span>
                              <span className="shrink-0 font-mono text-[10px] uppercase text-muted-foreground">
                                {n.type}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardPanel>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Unified Merged Node Pool */}
      <Frame>
        <FrameHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="size-4 text-muted-foreground" />
            <FrameTitle id="unified-node-pool-title">
              {t("proxies.poolTitle", { count: pool?.totalCount ?? 0 })}
            </FrameTitle>
            {pool?.mergedUserinfo && (
              <Badge variant="success">{formatUserinfo(pool.mergedUserinfo, t, locale)}</Badge>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Select
              aria-label={t("proxies.filterSourceAria")}
              size="sm"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="w-auto min-w-0 max-w-full"
            >
              <option value="all">
                {t("proxies.allSources", { count: pool?.sources.length ?? 0 })}
              </option>
              {(pool?.sources ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.nodeCount})
                </option>
              ))}
            </Select>

            <Select
              aria-label={t("proxies.filterProtoAria")}
              size="sm"
              value={protoFilter}
              onChange={(e) => setProtoFilter(e.target.value)}
              className="w-auto min-w-0 font-mono"
            >
              <option value="all">{t("proxies.allProtocols")}</option>
              {allProtocols.map((p) => (
                <option key={p} value={p}>
                  {p.toUpperCase()}
                </option>
              ))}
            </Select>

            <div className="relative w-full sm:w-52">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                size="sm"
                placeholder={t("proxies.searchPlaceholder")}
                value={nodeSearch}
                onChange={(e) => setNodeSearch(e.target.value)}
                className="pl-8"
              />
            </div>
          </div>
        </FrameHeader>

        <FramePanel className="overflow-hidden p-0">
          {filteredPoolNodes.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              {t("proxies.emptyPool")}
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="unified-node-pool-title"
              className="pr-responsive-table-wrap max-h-96 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Table className="pr-responsive-table">
                <TableHeader className="bg-muted/90 backdrop-blur-xs">
                  <TableRow className="hover:bg-transparent">
                    <TableHead>{t("proxies.colFinalName")}</TableHead>
                    <TableHead>{t("proxies.colProto")}</TableHead>
                    <TableHead>{t("proxies.colSource")}</TableHead>
                    <TableHead>{t("proxies.colAddress")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredPoolNodes.map((n, idx) => (
                    <TableRow key={`${n.name}-${idx}`}>
                      <th
                        scope="row"
                        className="h-10 px-3 text-left align-middle text-xs font-medium text-foreground"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                            {idx + 1}.
                          </span>
                          <span className="truncate">{n.name}</span>
                          {n.dialerProxy && (
                            <Badge size="sm" variant="warning" className="shrink-0">
                              via {n.dialerProxy}
                            </Badge>
                          )}
                        </div>
                      </th>
                      <TableCell>
                        <Badge size="sm" variant="outline" className="font-mono">
                          {n.type.toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{n.sourceName}</TableCell>
                      <TableCell className="font-mono text-muted-foreground">
                        {n.server}:{n.port}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </FramePanel>
      </Frame>

      <ProxySourceEditModal
        open={editingSource !== null}
        source={editingSource}
        onSaved={() => void load()}
        onClose={() => setEditingSource(null)}
        notify={notify}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("proxies.deleteTitle")}
        description={t("proxies.deleteDesc", { name: deleteTarget?.name ?? "" })}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("proxies.deleteConfirm")}
        variant="destructive"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const id = deleteTarget?.id;
          setDeleteTarget(null);
          if (id) await runDelete(id);
        }}
      />
    </div>
  );
}
