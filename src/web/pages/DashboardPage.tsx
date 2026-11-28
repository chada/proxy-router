import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Copy,
  Database,
  Eye,
  QrCode,
  RefreshCw,
  Server,
  Sliders,
  Sparkles,
} from "lucide-react";
import { TARGET_CLIENTS, type TargetClient } from "@shared/types";
import { api, type ProfileItem, type SystemOverview } from "@web/lib/api";
import {
  CLIENT_OPTIONS,
  getClientOption,
  getProfileNodesUrl,
  getProfileSubscribeUrl,
} from "@web/lib/profileUrls";
import { ClientIcon } from "@web/components/ClientIcon";
import { ClientTabBar } from "@web/components/ClientTabBar";
import { Badge } from "@web/components/ui/badge";
import { Button } from "@web/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@web/components/ui/card";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "@web/components/ui/empty";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@web/components/ui/frame";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table";
import { QrModal } from "@web/components/QrModal";

interface DashboardPageProps {
  notify: (type: "success" | "error", text: string) => void;
  onInspectProfile: (profileId: string, client?: TargetClient) => void;
  onNavigate: (tab: "rules" | "proxies" | "profiles" | "inspector") => void;
  onOpenRuleSet: (slug: string, tab?: "sources" | "patches" | "preview") => void;
}

function getInitialCardClient(profile: ProfileItem): TargetClient {
  if (TARGET_CLIENTS.includes(profile.targetClient as TargetClient)) {
    return profile.targetClient as TargetClient;
  }
  return "clash";
}

export function DashboardPage({
  notify,
  onInspectProfile,
  onNavigate,
  onOpenRuleSet,
}: DashboardPageProps) {
  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedClients, setSelectedClients] = useState<Record<string, TargetClient>>({});
  const [qrState, setQrState] = useState<{
    open: boolean;
    title: string;
    url: string;
    client: TargetClient;
    mode: "config" | "nodes";
  }>({ open: false, title: "", url: "", client: "clash", mode: "config" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, prof] = await Promise.all([api.system.overview(), api.profiles.list()]);
      setOverview(ov);
      setProfiles(prof.items);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "加载总览失败");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSeed() {
    setSeeding(true);
    try {
      const res = await api.system.seed();
      notify(
        "success",
        `已初始化 ${res.result.createdRuleSets} 个预设规则集与 ${res.result.createdProfiles} 套配置方案`
      );
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "初始化失败");
    } finally {
      setSeeding(false);
    }
  }

  async function handleSyncAll() {
    setSyncing(true);
    try {
      const res = await api.system.syncAll();
      notify(
        "success",
        `同步完成：成功 ${res.succeeded}，部分/兜底 ${res.partial}，失败 ${res.failed}`
      );
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "全量同步失败");
    } finally {
      setSyncing(false);
    }
  }

  function getActiveClient(profile: ProfileItem): TargetClient {
    return selectedClients[profile.id] ?? getInitialCardClient(profile);
  }

  async function handleCopy(profile: ProfileItem, client: TargetClient) {
    await navigator.clipboard.writeText(getProfileSubscribeUrl(profile.token, client));
    setCopiedId(profile.id);
    notify("success", `已复制「${profile.name}」(${client}) 订阅链接`);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const stats = overview?.stats;
  const isCompletelyEmpty =
    !loading && profiles.length === 0 && (stats?.ruleSetCount ?? 0) === 0;
  const hasUnsyncedRuleSets =
    (stats?.ruleSetCount ?? 0) > 0 &&
    (stats?.syncedRuleSets ?? 0) < (stats?.ruleSetCount ?? 0);
  const needsOnboarding =
    !loading &&
    !isCompletelyEmpty &&
    (hasUnsyncedRuleSets ||
      (stats?.proxySourceCount ?? 0) === 0 ||
      (stats?.profileCount ?? 0) === 0);

  const statItems = [
    {
      label: "规则集 / 总规则数",
      value: loading ? "—" : String(stats?.ruleSetCount ?? 0),
      sub: `共 ${(stats?.totalRules ?? 0).toLocaleString()} 条`,
      icon: Database,
      tab: "rules" as const,
    },
    {
      label: "可用代理节点",
      value: loading ? "—" : (stats?.totalNodes ?? 0).toLocaleString(),
      sub: `${stats?.proxySourceCount ?? 0} 源 · 机场 ${stats?.subscriptionCount ?? 0} · 自建 ${stats?.staticNodeSourceCount ?? 0}`,
      icon: Server,
      tab: "proxies" as const,
    },
    {
      label: "配置方案",
      value: loading ? "—" : String(stats?.profileCount ?? 0),
      sub: `每套均支持 ${CLIENT_OPTIONS.length} 端订阅`,
      icon: Sliders,
      tab: "profiles" as const,
    },
    {
      label: "累计客户端拉取",
      value: loading ? "—" : (stats?.totalFetches ?? 0).toLocaleString(),
      sub: "次订阅更新",
      icon: Activity,
      tab: "inspector" as const,
    },
  ];

  const isPopulated = (stats?.ruleSetCount ?? 0) > 0 && profiles.length > 0 && !hasUnsyncedRuleSets;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            系统总览
          </h1>
          <p className="text-sm text-muted-foreground">
            统一编排 AI 与日常分流规则，按设备输出多端订阅配置（Clash / OpenClash / ShadowRocket / Surge / Loon / QuanX / sing-box）
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isCompletelyEmpty && (
            <Button
              variant={isPopulated ? "ghost" : "outline"}
              size={isPopulated ? "sm" : "default"}
              onClick={handleSeed}
              loading={seeding}
            >
              <Sparkles />
              {isPopulated ? "补充缺失预设" : "一键导入 AI 预设"}
            </Button>
          )}
          <Button
            variant={
              isCompletelyEmpty || (!hasUnsyncedRuleSets && (stats?.ruleSetCount ?? 0) > 0)
                ? "outline"
                : "default"
            }
            onClick={handleSyncAll}
            disabled={syncing || (stats?.ruleSetCount ?? 0) === 0}
          >
            <RefreshCw className={syncing ? "animate-spin" : ""} />
            {syncing ? "同步上游中..." : "立即全量同步规则"}
          </Button>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {statItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigate(item.tab)}
              className="group min-w-0 cursor-pointer text-left outline-none"
            >
              <Card className="transition-colors group-hover:border-foreground/25 group-focus-visible:ring-2 group-focus-visible:ring-ring">
                <CardPanel className="p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground group-hover:text-foreground">
                      {item.label}
                    </span>
                    <div className="flex size-7 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground transition-colors group-hover:text-foreground">
                      <Icon className="size-3.5" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="font-heading text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                        {item.value}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{item.sub}</span>
                    </div>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </div>
                </CardPanel>
              </Card>
            </button>
          );
        })}
      </div>

      {/* Onboarding Checklist */}
      {needsOnboarding && (
        <Card>
          <CardPanel className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                快速上手引导
              </div>
              <span className="text-xs text-muted-foreground">
                完成以下步骤即可向各端客户端稳定下发订阅
              </span>
            </div>
            <div className="grid gap-2.5 md:grid-cols-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {!hasUnsyncedRuleSets && (stats?.ruleSetCount ?? 0) > 0 ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">1. 同步上游规则集</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      已就绪 {stats?.syncedRuleSets ?? 0} / {stats?.ruleSetCount ?? 0} 个规则集
                    </div>
                  </div>
                </div>
                {hasUnsyncedRuleSets && (
                  <Button size="xs" onClick={handleSyncAll} disabled={syncing}>
                    立即同步
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {(stats?.proxySourceCount ?? 0) > 0 ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">2. 添加机场或自建节点</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {(stats?.proxySourceCount ?? 0) > 0
                        ? `已配置 ${stats?.proxySourceCount} 个节点源`
                        : "当前无可用代理节点"}
                    </div>
                  </div>
                </div>
                {(stats?.proxySourceCount ?? 0) === 0 && (
                  <Button size="xs" variant="outline" onClick={() => onNavigate("proxies")}>
                    前往添加
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {(stats?.profileCount ?? 0) > 0 ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">3. 扫码导入客户端订阅</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {(stats?.profileCount ?? 0) > 0
                        ? "下方卡片可切换多端订阅"
                        : "尚未创建配置方案"}
                    </div>
                  </div>
                </div>
                {(stats?.profileCount ?? 0) === 0 && (
                  <Button size="xs" variant="outline" onClick={() => onNavigate("profiles")}>
                    创建方案
                  </Button>
                )}
              </div>
            </div>
          </CardPanel>
        </Card>
      )}

      {/* Empty State CTA */}
      {!loading && profiles.length === 0 && (
        <Empty>
          <EmptyMedia>
            <Sparkles className="size-5" />
          </EmptyMedia>
          <div className="space-y-1">
            <EmptyTitle>欢迎使用 Proxy Router</EmptyTitle>
            <EmptyDescription>
              点击下方按钮即可自动导入参考{" "}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                VPSDance/ai-proxy-rules
              </code>{" "}
              的 OpenAI、Claude、Gemini、国内直连、广告拦截规则集，以及一套同时支持 Clash、OpenClash、ShadowRocket、Surge、Loon、Quantumult X 与 sing-box 的多端起步配置方案。
            </EmptyDescription>
          </div>
          <Button onClick={handleSeed} loading={seeding} size="sm" className="mt-1">
            <Sparkles />
            一键导入 AI 预设
          </Button>
        </Empty>
      )}

      {/* Quick Subscribe Cards */}
      {profiles.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              客户端快速订阅
            </h3>
            <span className="text-xs text-muted-foreground">共 {profiles.length} 套方案</span>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {profiles.map((profile) => {
              const client = getActiveClient(profile);
              const clientMeta = getClientOption(client);
              const url = getProfileSubscribeUrl(profile.token, client);
              const nodesUrl = getProfileNodesUrl(profile.token);
              return (
                <Card key={profile.id} className="min-w-0 justify-between">
                  <div className="min-w-0">
                    <CardHeader className="pb-2">
                      <CardTitle className="truncate text-sm">{profile.name}</CardTitle>
                      {profile.description && (
                        <CardDescription className="line-clamp-2">
                          {profile.description}
                        </CardDescription>
                      )}
                      <CardAction>
                        <Badge variant={profile.enabled ? "outline" : "secondary"}>
                          {profile.enabled ? "多端通用" : "已停用"}
                        </Badge>
                      </CardAction>
                    </CardHeader>

                    <CardPanel className="min-w-0 space-y-2 pb-4">
                      <ClientTabBar
                        compact
                        value={client}
                        ariaLabel={`${profile.name} 客户端切换`}
                        onChange={(nextClient) =>
                          setSelectedClients((prev) => ({
                            ...prev,
                            [profile.id]: nextClient,
                          }))
                        }
                      />

                      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-muted/50 px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                        <ClientIcon client={client} />
                        <span className="shrink-0 font-sans font-medium text-foreground">
                          {clientMeta.shortLabel}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{url}</span>
                      </div>

                      {client === "shadowrocket" && (
                        <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-1.5 text-[11px]">
                          <span className="min-w-0 flex-1 truncate font-mono text-info-foreground">
                            节点：{nodesUrl}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={async () => {
                                await navigator.clipboard.writeText(nodesUrl);
                                notify("success", "已复制 ShadowRocket 整合节点订阅链接");
                              }}
                            >
                              复制
                            </Button>
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() =>
                                setQrState({
                                  open: true,
                                  title: `${profile.name} (整合节点)`,
                                  url: nodesUrl,
                                  client: "shadowrocket",
                                  mode: "nodes",
                                })
                              }
                            >
                              扫码
                            </Button>
                          </div>
                        </div>
                      )}
                    </CardPanel>
                  </div>

                  <CardFooter className="flex-wrap justify-between gap-2 border-t border-border/70 py-3">
                    <span className="text-xs tabular-nums text-muted-foreground">
                      已拉取 {profile.fetchCount} 次
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => handleCopy(profile, client)}
                      >
                        {copiedId === profile.id ? (
                          <Check className="text-success" />
                        ) : (
                          <Copy />
                        )}
                        复制
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          setQrState({
                            open: true,
                            title: `${profile.name} · ${client}`,
                            url,
                            client,
                            mode: "config",
                          })
                        }
                      >
                        <QrCode />
                        扫码
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => onInspectProfile(profile.id, client)}
                      >
                        <Eye />
                        预览
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Sync Logs */}
      {overview && overview.recentLogs.length > 0 && (
        <Frame>
          <FrameHeader>
            <FrameTitle>最近同步日志</FrameTitle>
            <FrameDescription>记录最近的上游规则集拉取与编译状态</FrameDescription>
          </FrameHeader>
          <FramePanel className="overflow-hidden p-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>时间</TableHead>
                  <TableHead>规则集</TableHead>
                  <TableHead>触发方式</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>规则数</TableHead>
                  <TableHead>耗时</TableHead>
                  <TableHead>详情</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.recentLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap font-mono text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {log.ruleSetSlug ? (
                        <button
                          type="button"
                          onClick={() => onOpenRuleSet(log.ruleSetSlug!, "sources")}
                          className="cursor-pointer font-medium text-foreground underline-offset-4 hover:underline"
                        >
                          {log.ruleSetName || log.ruleSetSlug}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{log.trigger}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          log.status === "ok"
                            ? "success"
                            : log.status === "partial"
                              ? "warning"
                              : "error"
                        }
                      >
                        {log.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">{log.ruleCount}</TableCell>
                    <TableCell className="font-mono tabular-nums text-muted-foreground">
                      {log.durationMs} ms
                    </TableCell>
                    <TableCell className="max-w-md truncate text-muted-foreground">
                      {log.message}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FramePanel>
        </Frame>
      )}

      <QrModal
        open={qrState.open}
        title={qrState.title}
        url={qrState.url}
        client={qrState.client}
        mode={qrState.mode}
        onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
