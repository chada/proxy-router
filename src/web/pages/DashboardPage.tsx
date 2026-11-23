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
import { Badge } from "@web/components/Badge";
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">系统总览</h2>
          <p className="text-sm text-slate-400">
            统一编排 AI 与日常分流规则，按设备输出 Shadowrocket、Clash / OpenClash 订阅配置
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleSeed}
            disabled={seeding}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 text-sm font-medium text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {seeding ? "初始化中..." : "一键导入 AI 预设"}
          </button>
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "同步上游中..." : "立即全量同步规则"}
          </button>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">规则集 / 总规则数</span>
            <Database className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-50">
              {loading ? "—" : stats?.ruleSetCount ?? 0}
            </span>
            <span className="text-xs text-slate-400">
              共 {(stats?.totalRules ?? 0).toLocaleString()} 条
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">节点与机场源</span>
            <Server className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-50">
              {loading ? "—" : stats?.proxySourceCount ?? 0}
            </span>
            <span className="text-xs text-slate-400">
              机场 {stats?.subscriptionCount ?? 0} · 自建 {stats?.staticNodeSourceCount ?? 0}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">配置方案</span>
            <Sliders className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-50">
              {loading ? "—" : stats?.profileCount ?? 0}
            </span>
            <span className="text-xs text-slate-400">支持多端独立 Token</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">累计客户端拉取</span>
            <Activity className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-slate-50">
              {loading ? "—" : (stats?.totalFetches ?? 0).toLocaleString()}
            </span>
            <span className="text-xs text-slate-400">次订阅更新</span>
          </div>
        </div>
      </div>

      {/* Empty state CTA */}
      {!loading && profiles.length === 0 && (
        <div className="rounded-2xl border border-dashed border-indigo-500/40 bg-indigo-500/5 p-8 text-center">
          <Sparkles className="mx-auto mb-3 h-8 w-8 text-indigo-400" />
          <h3 className="text-base font-semibold text-slate-100">欢迎使用 Proxy Router</h3>
          <p className="mx-auto mt-1 max-w-lg text-sm text-slate-400">
            点击上方「一键导入 AI 预设」，即可自动导入参考{" "}
            <code className="font-mono text-indigo-300">VPSDance/ai-proxy-rules</code>{" "}
            的 OpenAI、Claude、Gemini、国内直连、广告拦截规则集，以及 Clash、OpenClash、Shadowrocket
            三套起步配置方案。
          </p>
        </div>
      )}

      {/* Quick Subscribe Cards */}
      {profiles.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">
            客户端快速订阅
          </h3>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {profiles.map((profile) => {
              const url = getSubscribeUrl(profile);
              return (
                <div
                  key={profile.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-semibold text-slate-100">{profile.name}</h4>
                      <Badge
                        variant={
                          profile.targetClient === "shadowrocket"
                            ? "sky"
                            : profile.targetClient === "openclash"
                              ? "warning"
                              : "indigo"
                        }
                      >
                        {profile.targetClient}
                      </Badge>
                    </div>
                    {profile.description && (
                      <p className="mt-1 text-xs text-slate-400">{profile.description}</p>
                    )}
                    <div className="mt-3 space-y-1.5">
                      <div className="rounded-lg border border-slate-800 bg-slate-950/90 px-2.5 py-2 font-mono text-[11px] text-slate-400">
                        <div className="truncate">{url}</div>
                      </div>
                      {profile.targetClient === "shadowrocket" && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-500/25 bg-sky-500/5 px-2.5 py-1.5 text-[11px]">
                          <span className="truncate font-mono text-sky-300">
                            节点订阅：{window.location.origin}/sub/{profile.token}/nodes
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await navigator.clipboard.writeText(
                                  `${window.location.origin}/sub/${profile.token}/nodes`
                                );
                                notify("success", "已复制小火箭整合节点订阅链接");
                              }}
                              className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                            >
                              复制
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setQrState({
                                  open: true,
                                  title: `${profile.name} (整合节点)`,
                                  url: `${window.location.origin}/sub/${profile.token}/nodes`,
                                  client: "shadowrocket",
                                  mode: "nodes",
                                })
                              }
                              className="rounded bg-sky-600/30 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-600/40"
                            >
                              扫码
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                    <span className="text-xs text-slate-500">
                      已拉取 {profile.fetchCount} 次
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopy(profile)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {copiedId === profile.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        复制
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setQrState({
                            open: true,
                            title: profile.name,
                            url,
                            client: profile.targetClient,
                            mode: "config",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        扫码
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectProfile(profile.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600/20 px-2.5 py-1.5 text-xs font-medium text-indigo-300 ring-1 ring-indigo-500/30 hover:bg-indigo-600/30"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        预览
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Sync Logs */}
      {overview && overview.recentLogs.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">
            最近同步日志
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/70">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">时间</th>
                  <th className="px-4 py-2.5 font-medium">触发方式</th>
                  <th className="px-4 py-2.5 font-medium">状态</th>
                  <th className="px-4 py-2.5 font-medium">规则数</th>
                  <th className="px-4 py-2.5 font-medium">耗时</th>
                  <th className="px-4 py-2.5 font-medium">详情</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-300">
                {overview.recentLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant="neutral">{log.trigger}</Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={
                          log.status === "ok"
                            ? "success"
                            : log.status === "partial"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {log.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono">{log.ruleCount}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-400">{log.durationMs} ms</td>
                    <td className="max-w-md truncate px-4 py-2.5 text-slate-400">{log.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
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
