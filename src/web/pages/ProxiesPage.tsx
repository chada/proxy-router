import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Layers,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import type { ClashProxyNode, ProxySourceKind, SubscriptionUserinfo } from "@shared/types";
import {
  api,
  type AggregatedNodesResponse,
  type ProxySourceListItem,
} from "@web/lib/api";
import { Badge } from "@web/components/Badge";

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

function formatUserinfo(info: SubscriptionUserinfo | null): string | null {
  if (!info) return null;
  const parts: string[] = [];
  if (info.total && info.total > 0) {
    const used = (info.upload ?? 0) + (info.download ?? 0);
    parts.push(`已用 ${formatBytes(used)} / ${formatBytes(info.total)}`);
  }
  if (info.expire && info.expire > 0) {
    const d = new Date(info.expire * 1000);
    parts.push(`到期 ${d.toLocaleDateString()}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function ProxiesPage({ notify }: ProxiesPageProps) {
  const [items, setItems] = useState<ProxySourceListItem[]>([]);
  const [pool, setPool] = useState<AggregatedNodesResponse | null>(null);
  const [kind, setKind] = useState<ProxySourceKind>("subscription");
  const [name, setName] = useState("");
  const [payload, setPayload] = useState("");
  const [prefix, setPrefix] = useState("");
  const [dialerProxy, setDialerProxy] = useState("");
  const [excludePattern, setExcludePattern] = useState("(?i)过期|剩余|官网|流量|重置|套餐|到期");
  const [interval, setInterval] = useState(3600);
  const [previewNodes, setPreviewNodes] = useState<ClashProxyNode[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);

  // Unified Node Pool filters
  const [nodeSearch, setNodeSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [protoFilter, setProtoFilter] = useState("all");

  const load = useCallback(async () => {
    try {
      const [listRes, poolRes] = await Promise.all([api.proxies.list(), api.proxies.nodes()]);
      setItems(listRes.items);
      setPool(poolRes);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "加载节点源失败");
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleTestParse() {
    if (!payload.trim()) return;
    try {
      const res = await api.proxies.parsePreview({
        payload,
        prefix: prefix.trim() || undefined,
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
    setSubmitting(true);
    try {
      const res = await api.proxies.create({
        name: name.trim(),
        kind,
        payload: payload.trim(),
        providerInterval: interval,
        prefix: prefix.trim(),
        dialerProxy: kind === "static" ? dialerProxy.trim() : "",
        excludePattern: excludePattern.trim(),
        enabled: true,
      });
      setName("");
      setPayload("");
      setPrefix("");
      setDialerProxy("");
      setPreviewNodes(null);
      if (res.syncResult?.status === "ok") {
        notify("success", `已加密保存并自动拉取 ${res.syncResult.nodeCount} 个节点`);
      } else if (res.syncResult?.error) {
        notify("error", `已保存，但首次拉取失败：${res.syncResult.error}`);
      } else {
        notify("success", "节点源已 AES-GCM 加密保存");
      }
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncOne(id: string) {
    setSyncingId(id);
    try {
      const res = await api.proxies.sync(id);
      if (res.result.status === "ok") {
        notify("success", `已拉取 ${res.result.nodeCount} 个节点 (${res.result.durationMs}ms)`);
      } else if (res.result.status === "fallback") {
        notify("error", `拉取失败，已使用 KV 缓存兜底 (${res.result.nodeCount} 个节点)：${res.result.error}`);
      } else {
        notify("error", `拉取失败：${res.result.error || "未知错误"}`);
      }
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "同步失败");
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
        `已同步 ${res.total} 个源：成功 ${res.succeeded}，兜底 ${res.fallback}，失败 ${res.failed}，共整合 ${res.totalNodes} 个节点`
      );
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "全部同步失败");
    } finally {
      setSyncingAll(false);
    }
  }

  async function handleToggle(item: ProxySourceListItem) {
    try {
      await api.proxies.update(item.id, { enabled: !item.enabled });
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "切换状态失败");
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("确认删除此节点源及其 KV 节点缓存吗？")) return;
    try {
      await api.proxies.delete(id);
      notify("success", "已删除节点源");
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "删除失败");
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">节点与订阅源 (Proxy Sources)</h2>
          <p className="text-sm text-slate-400">
            拉取多个机场订阅与自建节点，自动去重整合并存入 KV，统一写入 Clash{" "}
            <code className="font-mono text-indigo-300">proxies</code> /{" "}
            <code className="font-mono text-indigo-300">proxy-groups</code> 与 Shadowrocket
            整合节点订阅。
          </p>
        </div>
        <button
          type="button"
          onClick={handleSyncAll}
          disabled={syncingAll || items.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${syncingAll ? "animate-spin" : ""}`} />
          {syncingAll ? "拉取整合中..." : "一键拉取全部订阅节点"}
        </button>
      </div>

      {/* Add Form */}
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/70 p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-200">添加新的节点源</h3>
          <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setKind("subscription");
                setPreviewNodes(null);
              }}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium transition ${
                kind === "subscription"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              机场订阅 URL（自动拉取整合）
            </button>
            <button
              type="button"
              onClick={() => setKind("static")}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1 font-medium transition ${
                kind === "static"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              自建静态节点 (URI / YAML)
            </button>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <div>
            <label htmlFor="px-name" className="mb-1 block text-xs text-slate-400">
              名称
            </label>
            <input
              id="px-name"
              required
              placeholder={kind === "subscription" ? "如 主力机场" : "如 自建美国住宅 AI 节点"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="px-prefix" className="mb-1 block text-xs text-slate-400">
              节点名前缀（区分多机场）
            </label>
            <input
              id="px-prefix"
              placeholder="如 [A] 或 [自建] "
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="px-exclude" className="mb-1 block text-xs text-slate-400">
              过滤无效节点正则（可选）
            </label>
            <input
              id="px-exclude"
              placeholder="(?i)过期|剩余|官网|流量"
              value={excludePattern}
              onChange={(e) => setExcludePattern(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
            />
          </div>

          {kind === "subscription" ? (
            <div>
              <label htmlFor="px-interval" className="mb-1 block text-xs text-slate-400">
                Provider 更新周期（秒）
              </label>
              <input
                id="px-interval"
                type="number"
                min={300}
                value={interval}
                onChange={(e) => setInterval(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="px-dialer" className="mb-1 block text-xs text-slate-400">
                前置中转 dialer-proxy（可选）
              </label>
              <input
                id="px-dialer"
                placeholder="如 HK 或 Auto"
                value={dialerProxy}
                onChange={(e) => setDialerProxy(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </div>
          )}
        </div>

        <div>
          <label htmlFor="px-payload" className="mb-1 block text-xs text-slate-400">
            {kind === "subscription"
              ? "机场订阅链接（自动兼容 Clash YAML、Base64 节点订阅与明文 URI）"
              : "粘贴节点链接（每行一条 vless:// / vmess:// / trojan:// / ss:// / hysteria2:// / tuic://）或 Clash YAML"}
          </label>
          <textarea
            id="px-payload"
            required
            rows={kind === "subscription" ? 2 : 5}
            placeholder={
              kind === "subscription"
                ? "https://sub.example.com/api/v1/client/subscribe?token=..."
                : "vless://uuid@example.com:443?security=reality&sni=www.apple.com&fp=chrome#US-AI-Clean"
            }
            value={payload}
            onChange={(e) => setPayload(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs text-slate-100"
          />
        </div>

        {previewNodes && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              解析预览（共 {previewNodes.length} 个节点）
            </div>
            <div className="flex flex-wrap gap-2">
              {previewNodes.map((n, idx) => (
                <Badge key={idx} variant="success">
                  {n.name} · {n.type.toUpperCase()} ({n.server}:{n.port})
                </Badge>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {submitting ? "保存并拉取中..." : "加密保存并拉取节点"}
          </button>
          {kind === "static" && (
            <button
              type="button"
              onClick={handleTestParse}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-200 hover:bg-slate-700"
            >
              测试解析节点
            </button>
          )}
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-slate-500">
            <KeyRound className="h-3.5 w-3.5" />
            Web Crypto AES-GCM 加密存储
          </span>
        </div>
      </form>

      {/* Existing Proxy Sources List */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold tracking-wide text-slate-300 uppercase">
          已配置的节点源 ({items.length})
        </h3>
        {items.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-sm text-slate-400">
            尚未添加任何机场订阅或自建节点，添加后会自动拉取并展示全部节点。
          </div>
        ) : (
          items.map((item) => {
            const expanded = expandedSourceId === item.id;
            const userinfoText = formatUserinfo(item.userinfo);
            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-100">{item.name}</span>
                      <Badge variant={item.kind === "subscription" ? "indigo" : "sky"}>
                        {item.kind === "subscription" ? "机场订阅" : "静态节点"}
                      </Badge>
                      <Badge
                        variant={
                          item.lastSyncStatus === "ok"
                            ? "success"
                            : item.lastSyncStatus === "fallback"
                              ? "warning"
                              : item.lastSyncStatus === "error"
                                ? "danger"
                                : "neutral"
                        }
                      >
                        {item.nodeCount} 个节点
                      </Badge>
                      {item.prefix && <Badge variant="neutral">前缀: {item.prefix}</Badge>}
                      {item.dialerProxy && (
                        <Badge variant="warning">中转: {item.dialerProxy}</Badge>
                      )}
                      {!item.enabled && <Badge variant="neutral">已停用</Badge>}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                      <span className="font-mono">{item.summary}</span>
                      {userinfoText && <span className="text-emerald-300">{userinfoText}</span>}
                      {item.lastSyncedAt && (
                        <span className="text-slate-500">
                          上次同步：{new Date(item.lastSyncedAt).toLocaleString()}
                        </span>
                      )}
                    </div>

                    {item.lastSyncError && (
                      <p className="text-xs text-rose-400">同步提示：{item.lastSyncError}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSyncOne(item.id)}
                      disabled={syncingId === item.id}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncingId === item.id ? "animate-spin" : ""}`}
                      />
                      拉取节点
                    </button>
                    {item.parsedNodes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExpandedSourceId(expanded ? null : item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        查看节点
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggle(item)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                    >
                      {item.enabled ? "停用" : "启用"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      aria-label="删除节点源"
                      className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {expanded && item.parsedNodes.length > 0 && (
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-2">
                    <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {item.parsedNodes.map((n, i) => (
                        <div
                          key={`${n.name}-${i}`}
                          className="flex items-center justify-between gap-2 rounded border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5 text-xs"
                        >
                          <span className="truncate font-medium text-slate-200">{n.name}</span>
                          <span className="shrink-0 font-mono text-[10px] uppercase text-indigo-300">
                            {n.type}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Unified Merged Node Pool */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              整合节点池（共 {pool?.totalCount ?? 0} 个去重可用节点）
            </h3>
            {pool?.mergedUserinfo && (
              <Badge variant="success">{formatUserinfo(pool.mergedUserinfo)}</Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="按订阅源筛选"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
            >
              <option value="all">全部来源 ({pool?.sources.length ?? 0})</option>
              {(pool?.sources ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.nodeCount})
                </option>
              ))}
            </select>

            <select
              aria-label="按协议筛选"
              value={protoFilter}
              onChange={(e) => setProtoFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-200"
            >
              <option value="all">全部协议</option>
              {allProtocols.map((p) => (
                <option key={p} value={p}>
                  {p.toUpperCase()}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                placeholder="搜索节点名/地址..."
                value={nodeSearch}
                onChange={(e) => setNodeSearch(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100"
              />
            </div>
          </div>
        </div>

        {filteredPoolNodes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
            暂无可展示的整合节点。请先添加订阅源并点击「拉取节点」，所有启用的订阅节点将在此自动去重合并。
          </div>
        ) : (
          <div className="max-h-96 overflow-auto rounded-lg border border-slate-800 bg-slate-950">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-800 bg-slate-900 text-slate-400">
                <tr>
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">最终节点名（去重后）</th>
                  <th className="px-3 py-2 font-medium">协议</th>
                  <th className="px-3 py-2 font-medium">来源</th>
                  <th className="px-3 py-2 font-medium">服务器地址</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {filteredPoolNodes.map((n, idx) => (
                  <tr key={`${n.name}-${idx}`} className="hover:bg-slate-900/70">
                    <td className="px-3 py-2 font-mono text-slate-500">{idx + 1}</td>
                    <td className="px-3 py-2 font-medium text-slate-100">
                      {n.name}
                      {n.dialerProxy && (
                        <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                          via {n.dialerProxy}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant="indigo">{n.type.toUpperCase()}</Badge>
                    </td>
                    <td className="px-3 py-2 text-slate-400">{n.sourceName}</td>
                    <td className="px-3 py-2 font-mono text-slate-400">
                      {n.server}:{n.port}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
