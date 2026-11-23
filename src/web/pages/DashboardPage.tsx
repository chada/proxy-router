import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Check,
  Copy,
  Database,
  Eye,
  QrCode,
  RefreshCw,
  Server,
  Sliders,
  Sparkles,
} from "lucide-react";
import { api, type ProfileItem, type SystemOverview } from "@web/lib/api";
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
  onInspectProfile: (profileId: string) => void;
}

export function DashboardPage({ notify, onInspectProfile }: DashboardPageProps) {
  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrState, setQrState] = useState<{
    open: boolean;
    title: string;
    url: string;
    client: ProfileItem["targetClient"];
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

  function getSubscribeUrl(profile: ProfileItem): string {
    const ext =
      profile.targetClient === "shadowrocket"
        ? "shadowrocket.conf"
        : profile.targetClient === "openclash"
          ? "openclash.yaml"
          : "clash.yaml";
    return `${window.location.origin}/sub/${profile.token}/${ext}`;
  }

  async function handleCopy(profile: ProfileItem) {
    await navigator.clipboard.writeText(getSubscribeUrl(profile));
    setCopiedId(profile.id);
    notify("success", `已复制「${profile.name}」订阅链接`);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const stats = overview?.stats;

  const statItems = [
    {
      label: "规则集 / 总规则数",
      value: loading ? "—" : String(stats?.ruleSetCount ?? 0),
      sub: `共 ${(stats?.totalRules ?? 0).toLocaleString()} 条`,
      icon: Database,
    },
    {
      label: "节点与机场源",
      value: loading ? "—" : String(stats?.proxySourceCount ?? 0),
      sub: `机场 ${stats?.subscriptionCount ?? 0} · 自建 ${stats?.staticNodeSourceCount ?? 0}`,
      icon: Server,
    },
    {
      label: "配置方案",
      value: loading ? "—" : String(stats?.profileCount ?? 0),
      sub: "支持多端独立 Token",
      icon: Sliders,
    },
    {
      label: "累计客户端拉取",
      value: loading ? "—" : (stats?.totalFetches ?? 0).toLocaleString(),
      sub: "次订阅更新",
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            系统总览
          </h2>
          <p className="text-sm text-muted-foreground">
            统一编排 AI 与日常分流规则，按设备输出 Shadowrocket、Clash / OpenClash 订阅配置
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={handleSeed} loading={seeding}>
            <Sparkles />
            一键导入 AI 预设
          </Button>
          <Button onClick={handleSyncAll} disabled={syncing}>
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
            <Card key={item.label}>
              <CardPanel className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">{item.label}</span>
                  <div className="flex size-7 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground">
                    <Icon className="size-3.5" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="font-heading text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                    {item.value}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{item.sub}</span>
                </div>
              </CardPanel>
            </Card>
          );
        })}
      </div>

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
              的 OpenAI、Claude、Gemini、国内直连、广告拦截规则集，以及 Clash、OpenClash、Shadowrocket
              三套起步配置方案。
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
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {profiles.map((profile) => {
              const url = getSubscribeUrl(profile);
              return (
                <Card key={profile.id} className="justify-between">
                  <div>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">{profile.name}</CardTitle>
                      {profile.description && (
                        <CardDescription>{profile.description}</CardDescription>
                      )}
                      <CardAction>
                        <Badge
                          variant={
                            profile.targetClient === "shadowrocket"
                              ? "info"
                              : profile.targetClient === "openclash"
                                ? "warning"
                                : "outline"
                          }
                        >
                          {profile.targetClient}
                        </Badge>
                      </CardAction>
                    </CardHeader>

                    <CardPanel className="space-y-2 pb-4">
                      <div className="rounded-lg border border-border bg-muted/50 px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                        <div className="truncate">{url}</div>
                      </div>

                      {profile.targetClient === "shadowrocket" && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-1.5 text-[11px]">
                          <span className="truncate font-mono text-info-foreground">
                            节点：{window.location.origin}/sub/{profile.token}/nodes
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={async () => {
                                await navigator.clipboard.writeText(
                                  `${window.location.origin}/sub/${profile.token}/nodes`
                                );
                                notify("success", "已复制小火箭整合节点订阅链接");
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
                                  url: `${window.location.origin}/sub/${profile.token}/nodes`,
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

                  <CardFooter className="justify-between gap-2 border-t border-border/70 py-3">
                    <span className="text-xs tabular-nums text-muted-foreground">
                      已拉取 {profile.fetchCount} 次
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button size="xs" variant="outline" onClick={() => handleCopy(profile)}>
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
                            title: profile.name,
                            url,
                            client: profile.targetClient,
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
                        onClick={() => onInspectProfile(profile.id)}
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
