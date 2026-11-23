import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  QrCode,
  Save,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  DEFAULT_CLASH_PRESET,
  DEFAULT_OPENCLASH_PRESET,
  DEFAULT_SHADOWROCKET_PRESET,
} from "@shared/presets";
import {
  RULE_TYPES,
  type ClashClientPreset,
  type ProxyGroupConfig,
  type RoutingRuleItem,
  type RuleType,
  type ShadowrocketClientPreset,
  type TargetClient,
} from "@shared/types";
import { testNodeMatchesGroupRegex } from "@shared/proxyGroupValidation";
import {
  api,
  type AggregatedNodesResponse,
  type ProfileItem,
  type ProxySourceListItem,
  type RuleSetListItem,
} from "@web/lib/api";
import { Badge } from "@web/components/Badge";
import { QrModal } from "@web/components/QrModal";
import { ProxyGroupModal } from "@web/components/ProxyGroupModal";

interface ProfilesPageProps {
  notify: (type: "success" | "error", text: string) => void;
}

export function ProfilesPage({ notify }: ProfilesPageProps) {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [ruleSets, setRuleSets] = useState<RuleSetListItem[]>([]);
  const [proxySources, setProxySources] = useState<ProxySourceListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  // Create form
  const [newName, setNewName] = useState("");
  const [newClient, setNewClient] = useState<TargetClient>("clash");
  const [newDesc, setNewDesc] = useState("");

  // Editable draft for selected profile
  const [draft, setDraft] = useState<ProfileItem | null>(null);

  // Quick-add routing rule inputs
  const [addKind, setAddKind] = useState<RoutingRuleItem["kind"]>("ruleset");
  const [addSlug, setAddSlug] = useState("");
  const [addRuleType, setAddRuleType] = useState<RuleType>("DOMAIN-SUFFIX");
  const [addValue, setAddValue] = useState("");
  const [addPolicy, setAddPolicy] = useState("PROXY");
  const [addComment, setAddComment] = useState("");

  // Proxy Group editor modal state + live node pool for this profile
  const [poolNodes, setPoolNodes] = useState<AggregatedNodesResponse["nodes"]>([]);
  const [groupModal, setGroupModal] = useState<{
    open: boolean;
    editingIndex: number | null;
    initialGroup: ProxyGroupConfig | null;
  }>({ open: false, editingIndex: null, initialGroup: null });
  const [generatingGroups, setGeneratingGroups] = useState(false);

  const [qrState, setQrState] = useState<{ open: boolean; mode: "config" | "nodes" }>({
    open: false,
    mode: "config",
  });

  const loadAll = useCallback(async () => {
    try {
      const [pRes, rsRes, pxRes] = await Promise.all([
        api.profiles.list(),
        api.rulesets.list(),
        api.proxies.list(),
      ]);
      setProfiles(pRes.items);
      setRuleSets(rsRes.items);
      setProxySources(pxRes.items);
      if (!selectedId && pRes.items.length > 0) {
        setSelectedId(pRes.items[0].id);
      }
      if (!addSlug && rsRes.items.length > 0) {
        setAddSlug(rsRes.items[0].slug);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "加载配置方案失败");
    }
  }, [notify, selectedId, addSlug]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const found = profiles.find((p) => p.id === selectedId) ?? null;
    setDraft(found ? structuredClone(found) : null);
  }, [profiles, selectedId]);

  const draftSourceIdsKey = (draft?.proxySourceIds ?? []).join(",");

  useEffect(() => {
    if (!draft) {
      setPoolNodes([]);
      return;
    }
    const sourceIds = draft.proxySourceIds.length > 0 ? draft.proxySourceIds : undefined;
    api.proxies
      .nodes(sourceIds)
      .then((res) => setPoolNodes(res.nodes))
      .catch(() => setPoolNodes([]));
  }, [draft?.id, draftSourceIdsKey]);

  function computeEffectiveMatches(group: ProxyGroupConfig): string[] {
    const hasSourceScope = Boolean(group.sourceIds && group.sourceIds.length > 0);
    const shouldIncludePool =
      group.includeAllProxies ||
      Boolean((group.filter ?? "").trim()) ||
      hasSourceScope ||
      group.type !== "select";

    const list = [...(group.proxies ?? [])];
    if (shouldIncludePool) {
      for (const item of poolNodes) {
        if (hasSourceScope && !group.sourceIds!.includes(item.sourceId)) continue;
        if (
          testNodeMatchesGroupRegex(item.name, group.filter, group.excludeFilter) &&
          !list.includes(item.name)
        ) {
          list.push(item.name);
        }
      }
    }
    return list;
  }

  async function handleAutoGenerateGroups() {
    if (!draft) return;
    setGeneratingGroups(true);
    try {
      const res = await api.profiles.autoGroups(draft.id);
      setDraft({ ...draft, proxyGroups: res.proxyGroups });
      notify(
        "success",
        `已基于 ${res.totalNodes} 个整合节点自动生成 ${res.proxyGroups.length} 个策略组（点击「保存配置」生效）`
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "自动生成策略组失败");
    } finally {
      setGeneratingGroups(false);
    }
  }

  async function handleCreateProfile(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.profiles.create({
        name: newName.trim(),
        description: newDesc.trim(),
        targetClient: newClient,
        finalPolicy: "PROXY",
        proxySourceIds: [],
        proxyGroups:
          newClient === "shadowrocket"
            ? []
            : [
                {
                  name: "PROXY",
                  type: "select",
                  proxies: ["DIRECT"],
                  useProviders: [],
                  includeAllProxies: true,
                  filter: "",
                  excludeFilter: "",
                },
              ],
        routingRules: [],
        clashPreset:
          newClient === "openclash"
            ? DEFAULT_OPENCLASH_PRESET
            : newClient === "clash"
              ? DEFAULT_CLASH_PRESET
              : undefined,
        shadowrocketPreset: newClient === "shadowrocket" ? DEFAULT_SHADOWROCKET_PRESET : undefined,
      });
      setNewName("");
      setNewDesc("");
      setShowCreate(false);
      notify("success", `已创建配置方案「${res.profile.name}」`);
      await loadAll();
      setSelectedId(res.profile.id);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "创建失败");
    }
  }

  async function handleSave() {
    if (!draft) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: draft.name,
        description: draft.description,
        targetClient: draft.targetClient,
        finalPolicy: draft.finalPolicy,
        proxySourceIds: draft.proxySourceIds,
        proxyGroups: draft.proxyGroups,
        routingRules: draft.routingRules,
        enabled: draft.enabled,
      };
      if (draft.targetClient === "shadowrocket") {
        payload.shadowrocketPreset = {
          ...DEFAULT_SHADOWROCKET_PRESET,
          ...draft.clientPreset,
        };
      } else {
        payload.clashPreset = {
          ...(draft.targetClient === "openclash" ? DEFAULT_OPENCLASH_PRESET : DEFAULT_CLASH_PRESET),
          ...draft.clientPreset,
        };
      }

      await api.profiles.update(draft.id, payload);
      notify("success", "配置方案已保存并即时生效");
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("确认删除此配置方案吗？对应订阅链接将立即失效。")) return;
    try {
      await api.profiles.delete(id);
      notify("success", "已删除配置方案");
      setSelectedId(null);
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "删除失败");
    }
  }

  async function handleRotateToken() {
    if (!draft) return;
    if (!confirm("重置 Token 后旧的订阅链接将立即失效，确认继续吗？")) return;
    try {
      const res = await api.profiles.rotateToken(draft.id);
      setDraft({ ...draft, token: res.token });
      notify("success", "订阅 Token 已重置");
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "重置失败");
    }
  }

  function getSubUrl(p: ProfileItem): string {
    const ext =
      p.targetClient === "shadowrocket"
        ? "shadowrocket.conf"
        : p.targetClient === "openclash"
          ? "openclash.yaml"
          : "clash.yaml";
    return `${window.location.origin}/sub/${p.token}/${ext}`;
  }

  function getNodesSubUrl(p: ProfileItem): string {
    return `${window.location.origin}/sub/${p.token}/nodes`;
  }

  function moveRoutingRule(index: number, delta: -1 | 1) {
    if (!draft) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= draft.routingRules.length) return;
    const next = [...draft.routingRules];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    setDraft({ ...draft, routingRules: next });
  }

  function handleAddRoutingRule(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const newItem: RoutingRuleItem = {
      id: `rule-${Date.now()}`,
      kind: addKind,
      ruleSetSlug: addKind === "ruleset" ? addSlug : undefined,
      ruleType: addKind === "inline" ? addRuleType : undefined,
      value: addKind === "ruleset" ? undefined : addValue.trim(),
      noResolve: addKind === "geoip" || ["IP-CIDR", "IP-CIDR6", "IP-ASN"].includes(addRuleType),
      policy: addPolicy.trim() || "PROXY",
      comment: addComment.trim(),
      enabled: true,
    };
    setDraft({ ...draft, routingRules: [...draft.routingRules, newItem] });
    setAddValue("");
    setAddComment("");
  }

  function moveProxyGroup(index: number, delta: -1 | 1) {
    if (!draft) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= draft.proxyGroups.length) return;
    const next = [...draft.proxyGroups];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    setDraft({ ...draft, proxyGroups: next });
  }

  function handleSaveGroupFromModal(updatedGroup: ProxyGroupConfig, editingIndex: number | null) {
    if (!draft) return;

    if (editingIndex === null) {
      setDraft({ ...draft, proxyGroups: [...draft.proxyGroups, updatedGroup] });
      notify("success", `已添加策略组「${updatedGroup.name}」（点击「保存配置」写入数据库）`);
      return;
    }

    const oldName = draft.proxyGroups[editingIndex]?.name;
    const renamed = Boolean(oldName && oldName !== updatedGroup.name);

    const nextGroups = draft.proxyGroups.map((g, idx) => {
      if (idx === editingIndex) return updatedGroup;
      if (renamed && oldName) {
        return {
          ...g,
          proxies: g.proxies.map((p) => (p === oldName ? updatedGroup.name : p)),
        };
      }
      return g;
    });

    const nextRouting = renamed && oldName
      ? draft.routingRules.map((r) =>
          r.policy === oldName ? { ...r, policy: updatedGroup.name } : r
        )
      : draft.routingRules;

    const nextFinal =
      renamed && oldName && draft.finalPolicy === oldName ? updatedGroup.name : draft.finalPolicy;

    setDraft({
      ...draft,
      proxyGroups: nextGroups,
      routingRules: nextRouting,
      finalPolicy: nextFinal,
    });

    notify(
      "success",
      renamed
        ? `已更新策略组并同步替换关联引用「${oldName} → ${updatedGroup.name}」`
        : `已更新策略组「${updatedGroup.name}」（点击「保存配置」写入数据库）`
    );
  }

  const clashPreset: ClashClientPreset = {
    ...(draft?.targetClient === "openclash" ? DEFAULT_OPENCLASH_PRESET : DEFAULT_CLASH_PRESET),
    ...(draft?.clientPreset as Partial<ClashClientPreset>),
  };

  const srPreset: ShadowrocketClientPreset = {
    ...DEFAULT_SHADOWROCKET_PRESET,
    ...(draft?.clientPreset as Partial<ShadowrocketClientPreset>),
  };

  const policySuggestions = Array.from(
    new Set(["PROXY", "DIRECT", "REJECT", ...(draft?.proxyGroups.map((g) => g.name) ?? [])])
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">配置方案编排 (Profiles)</h2>
          <p className="text-sm text-slate-400">
            为不同设备（iPhone 小火箭、Mac Clash、OpenWrt OpenClash）定制策略组、分流顺序与内核参数
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          新建配置方案
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateProfile}
          className="grid gap-3 rounded-xl border border-indigo-500/40 bg-slate-900 p-4 md:grid-cols-4"
        >
          <div>
            <label htmlFor="np-name" className="mb-1 block text-xs text-slate-400">
              方案名称
            </label>
            <input
              id="np-name"
              required
              placeholder="如 书房 OpenClash"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="np-client" className="mb-1 block text-xs text-slate-400">
              目标客户端
            </label>
            <select
              id="np-client"
              value={newClient}
              onChange={(e) => setNewClient(e.target.value as TargetClient)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            >
              <option value="clash">Clash / Mihomo (桌面端)</option>
              <option value="openclash">OpenClash (OpenWrt 路由器)</option>
              <option value="shadowrocket">Shadowrocket (iOS 小火箭)</option>
            </select>
          </div>
          <div className="md:col-span-2 flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="np-desc" className="mb-1 block text-xs text-slate-400">
                备注
              </label>
              <input
                id="np-desc"
                placeholder="可选描述"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              创建
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left List */}
        <div className="space-y-2 lg:col-span-3">
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedId(p.id)}
              className={`w-full rounded-xl border p-3.5 text-left transition ${
                p.id === selectedId
                  ? "border-indigo-500/60 bg-indigo-500/10"
                  : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-slate-100">{p.name}</span>
                <Badge
                  variant={
                    p.targetClient === "shadowrocket"
                      ? "sky"
                      : p.targetClient === "openclash"
                        ? "warning"
                        : "indigo"
                  }
                >
                  {p.targetClient}
                </Badge>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {p.routingRules.length} 条分流 · 兜底 {p.finalPolicy}
              </div>
            </button>
          ))}
        </div>

        {/* Right Editor */}
        <div className="space-y-4 lg:col-span-9">
          {!draft ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 text-sm text-slate-500">
              <Sliders className="mr-2 h-4 w-4" />
              请从左侧选择一个配置方案进行编辑
            </div>
          ) : (
            <>
              {/* Header & Subscription Token */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="rounded-lg border border-transparent bg-transparent text-lg font-semibold text-slate-50 hover:border-slate-700 focus:border-indigo-500 focus:bg-slate-950 focus:px-2 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {saving ? "保存中..." : "保存配置"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(draft.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                    <Badge variant="indigo">
                      {draft.targetClient === "shadowrocket" ? "分流配置 (.conf)" : "统一订阅 (.yaml)"}
                    </Badge>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-300">
                      {getSubUrl(draft)}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(getSubUrl(draft));
                        notify("success", "已复制订阅地址");
                      }}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
                    >
                      <Copy className="h-3 w-3" /> 复制
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrState({ open: true, mode: "config" })}
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
                    >
                      <QrCode className="h-3 w-3" /> 二维码
                    </button>
                    <button
                      type="button"
                      onClick={handleRotateToken}
                      className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-xs text-amber-300 hover:bg-amber-500/25"
                    >
                      <KeyRound className="h-3 w-3" /> 重置 Token
                    </button>
                  </div>

                  {draft.targetClient === "shadowrocket" && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-2.5">
                      <Badge variant="sky">整合节点订阅 (Base64)</Badge>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-300">
                        {getNodesSubUrl(draft)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await navigator.clipboard.writeText(getNodesSubUrl(draft));
                          notify("success", "已复制 Shadowrocket 整合节点订阅地址");
                        }}
                        className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        <Copy className="h-3 w-3" /> 复制
                      </button>
                      <button
                        type="button"
                        onClick={() => setQrState({ open: true, mode: "nodes" })}
                        className="inline-flex items-center gap-1 rounded bg-sky-600/30 px-2 py-1 text-xs text-sky-200 hover:bg-sky-600/40"
                      >
                        <QrCode className="h-3 w-3" /> 扫码导入节点
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Client-Specific Preset Settings */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <h4 className="text-sm font-semibold text-slate-200">
                  客户端编译选项 ({draft.targetClient})
                </h4>

                {draft.targetClient === "shadowrocket" ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">规则下发方式</span>
                      <select
                        value={srPreset.ruleDelivery}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: {
                              ...srPreset,
                              ruleDelivery: e.target.value as "rule-set" | "inline",
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="rule-set">远程 RULE-SET（推荐，体积小）</option>
                        <option value="inline">内联展开到 [Rule]（离线零依赖）</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">策略模式</span>
                      <select
                        value={srPreset.policyMode}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: {
                              ...srPreset,
                              policyMode: e.target.value as "simple" | "proxy-groups",
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="simple">经典单代理模式 (PROXY / DIRECT / REJECT)</option>
                        <option value="proxy-groups">多策略组模式 ([Proxy Group] 正则选节点)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">DNS 服务器</span>
                      <input
                        value={srPreset.dnsServer}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...srPreset, dnsServer: e.target.value },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100"
                      />
                    </label>

                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={srPreset.includeUpdateUrl}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...srPreset, includeUpdateUrl: e.target.checked },
                          })
                        }
                      />
                      写入 update-url（App 内一键更新）
                    </label>

                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={srPreset.bypassSystem}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...srPreset, bypassSystem: e.target.checked },
                          })
                        }
                      />
                      bypass-system = true
                    </label>

                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={srPreset.ipv6}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...srPreset, ipv6: e.target.checked },
                          })
                        }
                      />
                      开启 IPv6
                    </label>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">节点下发方式</span>
                      <select
                        value={clashPreset.proxyDelivery ?? "merged"}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: {
                              ...clashPreset,
                              proxyDelivery: e.target.value as "merged" | "providers",
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="merged">整合直出 proxies + proxy-groups（推荐）</option>
                        <option value="providers">proxy-providers 透传模式</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">运行模板模式</span>
                      <select
                        value={clashPreset.mode}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: {
                              ...clashPreset,
                              mode: e.target.value as ClashClientPreset["mode"],
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="desktop">Clash / Mihomo 桌面完整版</option>
                        <option value="openclash-fakeip">OpenClash Fake-IP 完整版</option>
                        <option value="openclash-minimal">OpenClash 精简版（交由插件覆写端口/DNS）</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">规则下发方式</span>
                      <select
                        value={clashPreset.ruleDelivery}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: {
                              ...clashPreset,
                              ruleDelivery: e.target.value as "rule-providers" | "inline",
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="rule-providers">rule-providers（推荐，低内存）</option>
                        <option value="inline">内联展开全部规则</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">DNS 增强模式</span>
                      <select
                        value={clashPreset.dnsMode}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: {
                              ...clashPreset,
                              dnsMode: e.target.value as "fake-ip" | "redir-host",
                            },
                          })
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                      >
                        <option value="fake-ip">fake-ip（推荐）</option>
                        <option value="redir-host">redir-host</option>
                      </select>
                    </label>

                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={clashPreset.stripProcessName}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...clashPreset, stripProcessName: e.target.checked },
                          })
                        }
                      />
                      剔除 PROCESS-NAME（OpenClash 推荐）
                    </label>

                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={clashPreset.enableSniffer}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...clashPreset, enableSniffer: e.target.checked },
                          })
                        }
                      />
                      启用域名嗅探 Sniffer
                    </label>

                    <label className="flex items-center gap-2 text-slate-300">
                      <input
                        type="checkbox"
                        checked={clashPreset.ipv6}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            clientPreset: { ...clashPreset, ipv6: e.target.checked },
                          })
                        }
                      />
                      开启 IPv6
                    </label>
                  </div>
                )}
              </div>

              {/* Attached Proxy Sources (used by Clash proxies/providers AND Shadowrocket /nodes) */}
              {proxySources.length > 0 && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                  <h4 className="text-sm font-semibold text-slate-200">
                    绑定节点源（不勾选则默认整合全部已启用订阅源与自建节点，当前共 {poolNodes.length} 个节点）
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {proxySources.map((src) => {
                      const checked = draft.proxySourceIds.includes(src.id);
                      return (
                        <label
                          key={src.id}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                            checked
                              ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                              : "border-slate-800 bg-slate-950 text-slate-300"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...draft.proxySourceIds, src.id]
                                : draft.proxySourceIds.filter((x) => x !== src.id);
                              setDraft({ ...draft, proxySourceIds: next });
                            }}
                          />
                          <span>{src.name}</span>
                          <Badge variant="neutral">{src.nodeCount} 节点</Badge>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Proxy Groups */}
              {(draft.targetClient !== "shadowrocket" || srPreset.policyMode === "proxy-groups") && (
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-200">
                        策略组 (Proxy Groups: {draft.proxyGroups.length})
                      </h4>
                      <p className="text-xs text-slate-400">
                        点击任意策略组的「编辑」即可在弹窗中勾选节点、配置测速/负载均衡参数与正则筛选
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAutoGenerateGroups}
                        disabled={generatingGroups}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {generatingGroups ? "分析节点中..." : "按订阅源与地区自动生成"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setGroupModal({ open: true, editingIndex: null, initialGroup: null })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        新建策略组
                      </button>
                    </div>
                  </div>

                  {draft.proxyGroups.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                      暂无策略组，点击右上角「新建策略组」或「按订阅源与地区自动生成」。
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {draft.proxyGroups.map((g, idx) => {
                        const effectiveList = computeEffectiveMatches(g);
                        return (
                          <div
                            key={`${g.name}-${idx}`}
                            className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-xs space-y-1.5 transition hover:border-slate-700"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-slate-500">{idx + 1}.</span>
                                <span className="font-semibold text-slate-100">{g.name}</span>
                                <Badge variant="indigo">{g.type}</Badge>
                                <Badge variant={effectiveList.length > 0 ? "success" : "neutral"}>
                                  共 {effectiveList.length} 成员
                                </Badge>
                                {g.type === "url-test" && (
                                  <Badge variant="neutral">
                                    {g.interval ?? 300}s / ±{g.tolerance ?? 50}ms
                                  </Badge>
                                )}
                                {g.type === "load-balance" && (
                                  <Badge variant="neutral">
                                    {g.strategy ?? "consistent-hashing"}
                                  </Badge>
                                )}
                                {g.hidden && <Badge variant="warning">hidden</Badge>}
                                {g.sourceIds && g.sourceIds.length > 0 && (
                                  <Badge variant="sky">
                                    限定源:{" "}
                                    {g.sourceIds
                                      .map(
                                        (id) => proxySources.find((s) => s.id === id)?.name ?? id
                                      )
                                      .join(", ")}
                                  </Badge>
                                )}
                                {g.filter && (
                                  <span className="font-mono text-amber-300">
                                    filter: {g.filter}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => moveProxyGroup(idx, -1)}
                                  disabled={idx === 0}
                                  aria-label="上移策略组"
                                  className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-30"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveProxyGroup(idx, 1)}
                                  disabled={idx === draft.proxyGroups.length - 1}
                                  aria-label="下移策略组"
                                  className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-30"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGroupModal({
                                      open: true,
                                      editingIndex: idx,
                                      initialGroup: g,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-indigo-500/50 hover:text-indigo-200"
                                >
                                  <Pencil className="h-3 w-3" />
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft({
                                      ...draft,
                                      proxyGroups: draft.proxyGroups.filter((_, i) => i !== idx),
                                    })
                                  }
                                  aria-label="删除策略组"
                                  className="rounded p-1 text-slate-500 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {effectiveList.length > 0 && (
                              <p className="truncate font-mono text-[11px] text-slate-500">
                                生效成员：{effectiveList.slice(0, 7).join(" · ")}
                                {effectiveList.length > 7
                                  ? ` ...等 ${effectiveList.length} 项`
                                  : ""}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Routing Rules Order */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-200">
                      分流规则顺序（从上往下匹配）
                    </h4>
                    <p className="text-xs text-slate-400">
                      排在前面的规则优先命中，例如将 OpenAI / Claude 置于通用海外 AI 之前
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-400">
                      兜底 ({draft.targetClient === "shadowrocket" ? "FINAL" : "MATCH"}):
                    </span>
                    <input
                      value={draft.finalPolicy}
                      onChange={(e) => setDraft({ ...draft, finalPolicy: e.target.value })}
                      className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  {draft.routingRules.map((rule, idx) => (
                    <div
                      key={rule.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                        rule.enabled
                          ? "border-slate-800 bg-slate-950/80"
                          : "border-slate-800/50 bg-slate-950/30 opacity-50"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="w-5 font-mono text-slate-500">{idx + 1}.</span>
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => {
                            const next = [...draft.routingRules];
                            next[idx] = { ...rule, enabled: e.target.checked };
                            setDraft({ ...draft, routingRules: next });
                          }}
                        />
                        <Badge variant="neutral">{rule.kind}</Badge>
                        <span className="font-mono text-slate-200">
                          {rule.kind === "ruleset"
                            ? rule.ruleSetSlug
                            : rule.kind === "inline"
                              ? `${rule.ruleType},${rule.value}`
                              : rule.value}
                        </span>
                        <span className="text-slate-500">→</span>
                        <select
                          value={rule.policy}
                          onChange={(e) => {
                            const next = [...draft.routingRules];
                            next[idx] = { ...rule, policy: e.target.value };
                            setDraft({ ...draft, routingRules: next });
                          }}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-indigo-300"
                        >
                          {Array.from(new Set([...policySuggestions, rule.policy])).map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                        {rule.comment && <span className="text-slate-500"># {rule.comment}</span>}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveRoutingRule(idx, -1)}
                          disabled={idx === 0}
                          aria-label="上移"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveRoutingRule(idx, 1)}
                          disabled={idx === draft.routingRules.length - 1}
                          aria-label="下移"
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              routingRules: draft.routingRules.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="删除规则"
                          className="rounded p-1 text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add Routing Rule */}
                <form
                  onSubmit={handleAddRoutingRule}
                  className="grid gap-2 border-t border-slate-800 pt-3 sm:grid-cols-12 text-xs"
                >
                  <select
                    value={addKind}
                    onChange={(e) => setAddKind(e.target.value as RoutingRuleItem["kind"])}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100 sm:col-span-2"
                  >
                    <option value="ruleset">规则集 (ruleset)</option>
                    <option value="inline">单条内联 (inline)</option>
                    <option value="geoip">GEOIP</option>
                    <option value="geosite">GEOSITE</option>
                  </select>

                  {addKind === "ruleset" ? (
                    <select
                      value={addSlug}
                      onChange={(e) => setAddSlug(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100 sm:col-span-4"
                    >
                      {ruleSets.map((rs) => (
                        <option key={rs.id} value={rs.slug}>
                          {rs.slug} ({rs.name})
                        </option>
                      ))}
                    </select>
                  ) : addKind === "inline" ? (
                    <>
                      <select
                        value={addRuleType}
                        onChange={(e) => setAddRuleType(e.target.value as RuleType)}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-slate-100 sm:col-span-2"
                      >
                        {RULE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        placeholder="域名或 IP"
                        value={addValue}
                        onChange={(e) => setAddValue(e.target.value)}
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100 sm:col-span-2"
                      />
                    </>
                  ) : (
                    <input
                      required
                      placeholder={addKind === "geoip" ? "国家代码 (如 CN)" : "站点名 (如 google)"}
                      value={addValue}
                      onChange={(e) => setAddValue(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100 sm:col-span-4"
                    />
                  )}

                  <input
                    required
                    placeholder="策略组 (如 AI-US / PROXY / DIRECT)"
                    value={addPolicy}
                    onChange={(e) => setAddPolicy(e.target.value)}
                    list="policy-suggestions"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-slate-100 sm:col-span-2"
                  />
                  <datalist id="policy-suggestions">
                    {policySuggestions.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>

                  <input
                    placeholder="备注（可选）"
                    value={addComment}
                    onChange={(e) => setAddComment(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 sm:col-span-2"
                  />

                  <button
                    type="submit"
                    className="rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-slate-100 hover:bg-slate-700 sm:col-span-2"
                  >
                    + 追加规则
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>

      {draft && (
        <>
          <QrModal
            open={qrState.open}
            title={qrState.mode === "nodes" ? `${draft.name} (节点订阅)` : draft.name}
            url={qrState.mode === "nodes" ? getNodesSubUrl(draft) : getSubUrl(draft)}
            client={draft.targetClient}
            mode={qrState.mode}
            onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
          />
          <ProxyGroupModal
            open={groupModal.open}
            editingIndex={groupModal.editingIndex}
            initialGroup={groupModal.initialGroup}
            allGroups={draft.proxyGroups}
            targetClient={draft.targetClient}
            proxySources={proxySources}
            poolNodes={poolNodes}
            onSave={handleSaveGroupFromModal}
            onClose={() => setGroupModal((prev) => ({ ...prev, open: false }))}
          />
        </>
      )}
    </div>
  );
}
