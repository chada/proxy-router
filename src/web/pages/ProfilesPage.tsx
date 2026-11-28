import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  CopyPlus,
  Eye,
  KeyRound,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  DEFAULT_CLASH_PRESET,
  DEFAULT_LOON_PRESET,
  DEFAULT_OPENCLASH_PRESET,
  DEFAULT_PROXY_GROUPS,
  DEFAULT_QUANTUMULTX_PRESET,
  DEFAULT_ROUTING_RULES,
  DEFAULT_SHADOWROCKET_PRESET,
  DEFAULT_SINGBOX_PRESET,
  DEFAULT_SURGE_PRESET,
  normalizeProfileClientPresets,
} from "@shared/presets";
import {
  RULE_TYPES,
  TARGET_CLIENTS,
  type ClashClientPreset,
  type LoonClientPreset,
  type ProxyGroupConfig,
  type QuantumultXClientPreset,
  type RoutingRuleItem,
  type RuleType,
  type ShadowrocketClientPreset,
  type SingBoxClientPreset,
  type SurgeClientPreset,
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
import {
  getClientOption,
  getProfileNodesUrl,
  getProfileQxNodesUrl,
  getProfileSubscribeUrl,
  getProfileSurgeNodesUrl,
} from "@web/lib/profileUrls";
import { cn } from "@web/lib/utils";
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
import { Frame, FramePanel } from "@web/components/ui/frame";
import { Input, Select } from "@web/components/ui/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@web/components/ui/tabs";
import { ClientIcon } from "@web/components/ClientIcon";
import { ClientTabBar } from "@web/components/ClientTabBar";
import { ConfirmDialog } from "@web/components/ConfirmDialog";
import { ProxyGroupModal } from "@web/components/ProxyGroupModal";
import { QrModal } from "@web/components/QrModal";

interface ProfilesPageProps {
  notify: (type: "success" | "error", text: string) => void;
  onInspectProfile?: (profileId: string, client: TargetClient) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

type PendingDialog =
  | { type: "switch-profile"; targetId: string }
  | { type: "duplicate-dirty"; sourceId: string }
  | { type: "auto-groups" }
  | { type: "delete"; profileId: string; profileName: string }
  | { type: "rotate-token" };

function serializeComparable(p: ProfileItem): string {
  return JSON.stringify({
    name: p.name,
    description: p.description,
    enabled: p.enabled,
    finalPolicy: p.finalPolicy,
    proxySourceIds: p.proxySourceIds,
    proxyGroups: p.proxyGroups,
    routingRules: p.routingRules,
    clientPresets: p.clientPresets,
  });
}

function defaultClientForProfile(p: ProfileItem | null): TargetClient {
  if (!p) return "clash";
  if (TARGET_CLIENTS.includes(p.targetClient as TargetClient)) {
    return p.targetClient as TargetClient;
  }
  return "clash";
}

export function ProfilesPage({ notify, onInspectProfile, onDirtyChange }: ProfilesPageProps) {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [ruleSets, setRuleSets] = useState<RuleSetListItem[]>([]);
  const [proxySources, setProxySources] = useState<ProxySourceListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  // Active client preview/parameter switcher across the 3 supported clients
  const [activeClient, setActiveClient] = useState<TargetClient>("clash");
  const [editorTab, setEditorTab] = useState<string>("groups");

  // Create form
  const [newName, setNewName] = useState("");
  const [newTemplate, setNewTemplate] = useState<"ai-preset" | "blank">("ai-preset");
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

  const [pendingDialog, setPendingDialog] = useState<PendingDialog | null>(null);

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
      setSelectedId((prev) => {
        if (prev && pRes.items.some((p) => p.id === prev)) return prev;
        return pRes.items[0]?.id ?? null;
      });
      setAddSlug((prev) => prev || rsRes.items[0]?.slug || "");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "加载配置方案失败");
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const savedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedId) ?? null,
    [profiles, selectedId]
  );

  useEffect(() => {
    setDraft(savedProfile ? structuredClone(savedProfile) : null);
    setActiveClient(defaultClientForProfile(savedProfile));
  }, [savedProfile?.id]);

  const isDirty = useMemo(
    () => Boolean(draft && savedProfile && serializeComparable(draft) !== serializeComparable(savedProfile)),
    [draft, savedProfile]
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => onDirtyChange?.(false);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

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

  async function runAutoGenerateGroups() {
    if (!draft) return;
    setGeneratingGroups(true);
    try {
      const res = await api.profiles.autoGroups(draft.id, draft.proxySourceIds);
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

  function handleRequestAutoGroups() {
    if (!draft) return;
    if (draft.proxyGroups.length > 0) {
      setPendingDialog({ type: "auto-groups" });
    } else {
      void runAutoGenerateGroups();
    }
  }

  async function handleCreateProfile(e: FormEvent) {
    e.preventDefault();
    try {
      const usePreset = newTemplate === "ai-preset";
      const res = await api.profiles.create({
        name: newName.trim(),
        description: newDesc.trim(),
        targetClient: "universal",
        finalPolicy: "PROXY",
        proxySourceIds: [],
        proxyGroups: usePreset
          ? structuredClone(DEFAULT_PROXY_GROUPS)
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
        routingRules: usePreset ? structuredClone(DEFAULT_ROUTING_RULES) : [],
        clientPresets: normalizeProfileClientPresets({}, "universal"),
      });
      setNewName("");
      setNewDesc("");
      setShowCreate(false);
      notify("success", `已创建多端通用配置方案「${res.profile.name}」`);
      setProfiles((prev) => [...prev, res.profile]);
      setSelectedId(res.profile.id);
      setDraft(structuredClone(res.profile));
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "创建失败");
    }
  }

  async function saveDraft(targetDraft: ProfileItem): Promise<boolean> {
    if (!targetDraft.name.trim()) {
      notify("error", "方案名称不能为空");
      return false;
    }
    setSaving(true);
    try {
      const res = await api.profiles.update(targetDraft.id, {
        name: targetDraft.name.trim(),
        description: targetDraft.description.trim(),
        targetClient: "universal",
        finalPolicy: targetDraft.finalPolicy,
        proxySourceIds: targetDraft.proxySourceIds,
        proxyGroups: targetDraft.proxyGroups,
        routingRules: targetDraft.routingRules,
        clientPresets: targetDraft.clientPresets,
        enabled: targetDraft.enabled,
      });
      setProfiles((prev) => prev.map((p) => (p.id === res.profile.id ? res.profile : p)));
      setDraft(structuredClone(res.profile));
      notify("success", "配置方案已保存并即时生效");
      return true;
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "保存失败");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    if (!draft) return;
    await saveDraft(draft);
  }

  async function runDuplicate(profileId: string) {
    setDuplicating(true);
    try {
      const res = await api.profiles.duplicate(profileId);
      setProfiles((prev) => [...prev, res.profile]);
      setSelectedId(res.profile.id);
      setDraft(structuredClone(res.profile));
      notify("success", `已复制为新方案「${res.profile.name}」`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "复制方案失败");
    } finally {
      setDuplicating(false);
    }
  }

  async function runDelete(id: string) {
    try {
      await api.profiles.delete(id);
      notify("success", "已删除配置方案");
      const remaining = profiles.filter((p) => p.id !== id);
      setProfiles(remaining);
      const next = remaining[0] ?? null;
      setSelectedId(next?.id ?? null);
      setDraft(next ? structuredClone(next) : null);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "删除失败");
    }
  }

  async function runRotateToken() {
    if (!draft) return;
    try {
      const res = await api.profiles.rotateToken(draft.id);
      setDraft((prev) => (prev ? { ...prev, token: res.token } : prev));
      setProfiles((prev) =>
        prev.map((p) => (p.id === draft.id ? { ...p, token: res.token } : p))
      );
      notify("success", "订阅 Token 已重置，多端订阅地址已同步更新");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "重置失败");
    }
  }

  function requestSelectProfile(targetId: string) {
    if (targetId === selectedId) return;
    if (isDirty) {
      setPendingDialog({ type: "switch-profile", targetId });
      return;
    }
    setSelectedId(targetId);
  }

  function handleDiscardChanges() {
    if (!savedProfile) return;
    setDraft(structuredClone(savedProfile));
    notify("success", "已撤销未保存的修改");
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

    const nextRouting =
      renamed && oldName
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

  function updateClashPreset(client: "clash" | "openclash", patch: Partial<ClashClientPreset>) {
    if (!draft) return;
    const base = client === "openclash" ? DEFAULT_OPENCLASH_PRESET : DEFAULT_CLASH_PRESET;
    setDraft({
      ...draft,
      clientPresets: {
        ...draft.clientPresets,
        [client]: {
          ...base,
          ...draft.clientPresets[client],
          ...patch,
        },
      },
    });
  }

  function updateShadowrocketPreset(patch: Partial<ShadowrocketClientPreset>) {
    if (!draft) return;
    setDraft({
      ...draft,
      clientPresets: {
        ...draft.clientPresets,
        shadowrocket: {
          ...DEFAULT_SHADOWROCKET_PRESET,
          ...draft.clientPresets.shadowrocket,
          ...patch,
        },
      },
    });
  }

  function updateSurgePreset(patch: Partial<SurgeClientPreset>) {
    if (!draft) return;
    setDraft({
      ...draft,
      clientPresets: {
        ...draft.clientPresets,
        surge: {
          ...DEFAULT_SURGE_PRESET,
          ...draft.clientPresets.surge,
          ...patch,
        },
      },
    });
  }

  function updateLoonPreset(patch: Partial<LoonClientPreset>) {
    if (!draft) return;
    setDraft({
      ...draft,
      clientPresets: {
        ...draft.clientPresets,
        loon: {
          ...DEFAULT_LOON_PRESET,
          ...draft.clientPresets.loon,
          ...patch,
        },
      },
    });
  }

  function updateQuantumultXPreset(patch: Partial<QuantumultXClientPreset>) {
    if (!draft) return;
    setDraft({
      ...draft,
      clientPresets: {
        ...draft.clientPresets,
        quantumultx: {
          ...DEFAULT_QUANTUMULTX_PRESET,
          ...draft.clientPresets.quantumultx,
          ...patch,
        },
      },
    });
  }

  function updateSingBoxPreset(patch: Partial<SingBoxClientPreset>) {
    if (!draft) return;
    setDraft({
      ...draft,
      clientPresets: {
        ...draft.clientPresets,
        singbox: {
          ...DEFAULT_SINGBOX_PRESET,
          ...draft.clientPresets.singbox,
          ...patch,
        },
      },
    });
  }

  const clashPreset: ClashClientPreset = draft
    ? {
        ...(activeClient === "openclash" ? DEFAULT_OPENCLASH_PRESET : DEFAULT_CLASH_PRESET),
        ...(activeClient === "openclash"
          ? draft.clientPresets.openclash
          : draft.clientPresets.clash),
      }
    : DEFAULT_CLASH_PRESET;

  const srPreset: ShadowrocketClientPreset = draft
    ? {
        ...DEFAULT_SHADOWROCKET_PRESET,
        ...draft.clientPresets.shadowrocket,
      }
    : DEFAULT_SHADOWROCKET_PRESET;

  const surgePreset: SurgeClientPreset = draft
    ? { ...DEFAULT_SURGE_PRESET, ...draft.clientPresets.surge }
    : DEFAULT_SURGE_PRESET;

  const loonPreset: LoonClientPreset = draft
    ? { ...DEFAULT_LOON_PRESET, ...draft.clientPresets.loon }
    : DEFAULT_LOON_PRESET;

  const qxPreset: QuantumultXClientPreset = draft
    ? { ...DEFAULT_QUANTUMULTX_PRESET, ...draft.clientPresets.quantumultx }
    : DEFAULT_QUANTUMULTX_PRESET;

  const singboxPreset: SingBoxClientPreset = draft
    ? { ...DEFAULT_SINGBOX_PRESET, ...draft.clientPresets.singbox }
    : DEFAULT_SINGBOX_PRESET;

  const policySuggestions = Array.from(
    new Set(["PROXY", "DIRECT", "REJECT", ...(draft?.proxyGroups.map((g) => g.name) ?? [])])
  );

  const activeClientMeta = getClientOption(activeClient);
  const activeSubUrl = draft ? getProfileSubscribeUrl(draft.token, activeClient) : "";

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            配置方案编排
          </h1>
          <p className="text-sm text-muted-foreground">
            按场景维护多套配置方案；策略组与分流规则一次维护全端共享，同时输出多端客户端订阅
          </p>
        </div>
        <Button onClick={() => setShowCreate((v) => !v)} variant={showCreate ? "outline" : "default"}>
          {showCreate ? <X /> : <Plus />}
          {showCreate ? "收起表单" : "新建配置方案"}
        </Button>
      </div>

      {/* Collapsible Create Profile Form */}
      {showCreate && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">新建配置方案（多端通用）</CardTitle>
            <CardDescription>
              创建后会生成独立的订阅 Token，可直接导出 Clash、OpenClash、ShadowRocket、Surge、Loon、Quantumult X 与 sing-box 配置
            </CardDescription>
          </CardHeader>
          <CardPanel>
            <form onSubmit={handleCreateProfile} className="grid gap-3 md:grid-cols-12">
              <div className="space-y-1 md:col-span-4">
                <label htmlFor="np-name" className="block text-xs font-medium text-muted-foreground">
                  方案名称
                </label>
                <Input
                  id="np-name"
                  required
                  placeholder="如 主力场景 / 家里路由器"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-1 md:col-span-3">
                <label
                  htmlFor="np-template"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  初始模板
                </label>
                <Select
                  id="np-template"
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value as "ai-preset" | "blank")}
                >
                  <option value="ai-preset">AI 细分流起步模板（推荐）</option>
                  <option value="blank">空白配置方案</option>
                </Select>
              </div>
              <div className="flex items-end gap-2 md:col-span-5">
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="np-desc"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    备注
                  </label>
                  <Input
                    id="np-desc"
                    placeholder="可选描述"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                </div>
                <Button type="submit">创建</Button>
              </div>
            </form>
          </CardPanel>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left List */}
        <div className="min-w-0 lg:col-span-4">
          <Frame>
            <FramePanel className="space-y-1 p-1.5">
              {profiles.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                  暂无配置方案，可前往总览页一键导入预设或点击右上角新建。
                </div>
              ) : (
                profiles.map((p) => {
                  const active = p.id === selectedId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => requestSelectProfile(p.id)}
                      className={cn(
                        "w-full cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors",
                        active
                          ? "border-border bg-accent text-foreground shadow-xs/5"
                          : "border-transparent hover:bg-accent/50"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {p.name}
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          {active && isDirty && (
                            <Badge size="sm" variant="warning">
                              未保存
                            </Badge>
                          )}
                          {!p.enabled && (
                            <Badge size="sm" variant="secondary">
                              已停用
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="truncate">
                          {p.proxyGroups.length} 策略组 · {p.routingRules.length} 分流 · 兜底{" "}
                          {p.finalPolicy}
                        </span>
                        <span className="shrink-0 tabular-nums">{p.fetchCount} 次</span>
                      </div>
                    </button>
                  );
                })
              )}
            </FramePanel>
          </Frame>
        </div>

        {/* Right Editor */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {!draft ? (
            <Empty className="min-h-72">
              <EmptyMedia>
                <Sliders className="size-5" />
              </EmptyMedia>
              <EmptyTitle>未选择配置方案</EmptyTitle>
              <EmptyDescription>请从方案列表中选择一个配置方案进行编辑。</EmptyDescription>
            </Empty>
          ) : (
            <>
              {/* Header & Unified 3-Client Distribution Card */}
              <Card>
                <CardPanel className="space-y-3.5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          value={draft.name}
                          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                          aria-label="方案名称"
                          className="h-8 w-full sm:max-w-sm border-transparent bg-transparent px-1.5 font-heading text-base font-semibold shadow-none hover:border-border focus-visible:border-ring focus-visible:bg-background"
                        />
                        <Badge variant="outline">多端通用 · 7 客户端</Badge>
                        {isDirty && <Badge variant="warning">有未保存修改</Badge>}
                      </div>
                      <Input
                        value={draft.description}
                        placeholder="添加方案说明（可选）..."
                        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                        aria-label="方案备注"
                        className="h-7 border-transparent bg-transparent px-1.5 text-xs text-muted-foreground shadow-none hover:border-border focus-visible:border-ring focus-visible:bg-background focus-visible:text-foreground"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant={draft.enabled ? "outline" : "secondary"}
                        onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
                      >
                        {draft.enabled ? "启用中" : "已停用"}
                      </Button>
                      {isDirty && (
                        <Button size="sm" variant="ghost" onClick={handleDiscardChanges}>
                          <RotateCcw />
                          放弃修改
                        </Button>
                      )}
                      <Button size="sm" onClick={handleSave} loading={saving}>
                        <Save />
                        保存配置
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={duplicating}
                        onClick={() => {
                          if (isDirty) {
                            setPendingDialog({ type: "duplicate-dirty", sourceId: draft.id });
                          } else {
                            void runDuplicate(draft.id);
                          }
                        }}
                      >
                        <CopyPlus />
                        复制方案
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive-outline"
                        onClick={() =>
                          setPendingDialog({
                            type: "delete",
                            profileId: draft.id,
                            profileName: draft.name,
                          })
                        }
                      >
                        <Trash2 />
                        删除
                      </Button>
                    </div>
                  </div>

                  {/* Zone A: Multi-Client Subscription Export */}
                  <div className="min-w-0 space-y-2.5 border-t border-border/70 pt-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-xs font-semibold tracking-wider text-foreground uppercase">
                          多端订阅导出
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          下方策略组与分流规则一次维护，在此切换客户端获取订阅
                        </span>
                      </div>

                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setPendingDialog({ type: "rotate-token" })}
                      >
                        <KeyRound />
                        重置 Token
                      </Button>
                    </div>

                    <ClientTabBar
                      value={activeClient}
                      onChange={setActiveClient}
                      ariaLabel="订阅客户端切换"
                    />

                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/25 px-2.5 py-2">
                      <ClientIcon client={activeClient} />
                      <Badge variant="secondary" className="shrink-0">
                        {activeClientMeta.desc}
                      </Badge>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                        {activeSubUrl}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {activeClient === "shadowrocket" && (
                          <button
                            type="button"
                            onClick={() => setEditorTab("preset")}
                            className="cursor-pointer rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
                            title="点击前往调整 ShadowRocket 编译参数"
                          >
                            {srPreset.policyMode === "proxy-groups" ? "模式：多策略组" : "模式：经典单代理"}
                          </button>
                        )}
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(activeSubUrl);
                            notify("success", `已复制 ${activeClientMeta.label} 订阅地址`);
                          }}
                        >
                          <Copy /> 复制
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setQrState({ open: true, mode: "config" })}
                        >
                          <QrCode /> 二维码
                        </Button>
                        {onInspectProfile && (
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => onInspectProfile(draft.id, activeClient)}
                          >
                            <Eye /> 预览
                          </Button>
                        )}
                      </div>
                    </div>

                    {activeClient === "shadowrocket" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-2">
                        <Badge variant="info" className="shrink-0">
                          ShadowRocket 整合节点 (Base64)
                        </Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                          {getProfileNodesUrl(draft.token)}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={async () => {
                              await navigator.clipboard.writeText(getProfileNodesUrl(draft.token));
                              notify("success", "已复制 ShadowRocket 整合节点订阅地址");
                            }}
                          >
                            <Copy /> 复制
                          </Button>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setQrState({ open: true, mode: "nodes" })}
                          >
                            <QrCode /> 扫码导入节点
                          </Button>
                        </div>
                      </div>
                    )}

                    {activeClient === "surge" && surgePreset.proxyDelivery === "policy-path" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-2">
                        <Badge variant="info" className="shrink-0">
                          Surge 节点列表 (.list)
                        </Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                          {getProfileSurgeNodesUrl(draft.token)}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(getProfileSurgeNodesUrl(draft.token));
                            notify("success", "已复制 Surge 节点列表订阅地址");
                          }}
                        >
                          <Copy /> 复制
                        </Button>
                      </div>
                    )}

                    {activeClient === "quantumultx" && qxPreset.proxyDelivery === "server-remote" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-2">
                        <Badge variant="info" className="shrink-0">
                          QuanX 节点列表 (.txt)
                        </Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                          {getProfileQxNodesUrl(draft.token)}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(getProfileQxNodesUrl(draft.token));
                            notify("success", "已复制 Quantumult X 节点列表地址");
                          }}
                        >
                          <Copy /> 复制
                        </Button>
                      </div>
                    )}
                  </div>
                </CardPanel>
              </Card>

              {/* Zone B: Shared Rules & Groups vs Per-Client Presets */}
              <Tabs value={editorTab} onValueChange={setEditorTab}>
                <TabsList>
                  <TabsTab value="groups">
                    节点与策略组
                    <Badge size="sm" variant="secondary">
                      {draft.proxyGroups.length}
                    </Badge>
                    <span className="hidden text-[10px] font-normal text-muted-foreground sm:inline">
                      多端共享
                    </span>
                  </TabsTab>
                  <TabsTab value="routing">
                    分流规则顺序
                    <Badge size="sm" variant="secondary">
                      {draft.routingRules.length}
                    </Badge>
                    <span className="hidden text-[10px] font-normal text-muted-foreground sm:inline">
                      多端共享
                    </span>
                  </TabsTab>
                  <TabsTab value="preset">
                    客户端编译参数
                    <span className="hidden text-[10px] font-normal text-muted-foreground sm:inline">
                      按端独立
                    </span>
                  </TabsTab>
                </TabsList>

                {/* Tab 1: Proxy Sources & Proxy Groups */}
                <TabsPanel value="groups" className="space-y-4">
                  {/* Attached Proxy Sources */}
                  {proxySources.length > 0 && (
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm">绑定节点源</CardTitle>
                        <CardDescription>
                          不勾选则默认整合全部已启用订阅源与自建节点（当前节点池共 {poolNodes.length}{" "}
                          个节点）
                        </CardDescription>
                      </CardHeader>
                      <CardPanel>
                        <div className="flex flex-wrap gap-2">
                          {proxySources.map((src) => {
                            const checked = draft.proxySourceIds.includes(src.id);
                            return (
                              <label
                                key={src.id}
                                className={cn(
                                  "inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors",
                                  checked
                                    ? "border-foreground/30 bg-accent text-foreground"
                                    : "border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                                )}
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
                                  className="accent-primary"
                                />
                                <span className="font-medium text-foreground">{src.name}</span>
                                <Badge size="sm" variant="secondary">
                                  {src.nodeCount} 节点
                                </Badge>
                              </label>
                            );
                          })}
                        </div>
                      </CardPanel>
                    </Card>
                  )}

                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">
                        共享策略组 (Proxy Groups: {draft.proxyGroups.length})
                      </CardTitle>
                      <CardDescription>
                        节点源与策略组一次维护，自动适配全部 7 款客户端；点击任意策略组的「编辑」即可勾选节点与正则筛选
                      </CardDescription>
                      <CardAction>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleRequestAutoGroups}
                            loading={generatingGroups}
                          >
                            <Sparkles />
                            按源与地区自动生成
                          </Button>
                          <Button
                            size="sm"
                            onClick={() =>
                              setGroupModal({
                                open: true,
                                editingIndex: null,
                                initialGroup: null,
                              })
                            }
                          >
                            <Plus />
                            新建策略组
                          </Button>
                        </div>
                      </CardAction>
                    </CardHeader>

                    <CardPanel>
                      {draft.proxyGroups.length === 0 ? (
                        <Empty className="py-8">
                          <EmptyTitle>暂无策略组</EmptyTitle>
                          <EmptyDescription>
                            点击右上角「新建策略组」或「按源与地区自动生成」。
                          </EmptyDescription>
                        </Empty>
                      ) : (
                        <div className="space-y-2">
                          {draft.proxyGroups.map((g, idx) => {
                            const effectiveList = computeEffectiveMatches(g);
                            const isEmptyWithPool = effectiveList.length === 0 && poolNodes.length > 0;
                            return (
                              <div
                                key={`${g.name}-${idx}`}
                                className={cn(
                                  "space-y-1.5 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs transition-colors hover:bg-muted/50",
                                  isEmptyWithPool ? "border-warning/45" : "border-border"
                                )}
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2 sm:flex-nowrap">
                                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                                    <span className="font-mono tabular-nums text-muted-foreground">
                                      {idx + 1}.
                                    </span>
                                    <span className="text-sm font-semibold text-foreground">
                                      {g.name}
                                    </span>
                                    <Badge size="sm" variant="outline" className="font-mono">
                                      {g.type}
                                    </Badge>
                                    {isEmptyWithPool ? (
                                      <Badge size="sm" variant="warning">
                                        0 成员 · 将回退 DIRECT
                                      </Badge>
                                    ) : (
                                      <Badge
                                        size="sm"
                                        variant={effectiveList.length > 0 ? "success" : "secondary"}
                                      >
                                        共 {effectiveList.length} 成员
                                      </Badge>
                                    )}
                                    {g.type === "url-test" && (
                                      <Badge size="sm" variant="secondary" className="font-mono">
                                        {g.interval ?? 300}s / ±{g.tolerance ?? 50}ms
                                      </Badge>
                                    )}
                                    {g.type === "load-balance" && (
                                      <Badge size="sm" variant="secondary" className="font-mono">
                                        {g.strategy ?? "consistent-hashing"}
                                      </Badge>
                                    )}
                                    {g.hidden && (
                                      <Badge size="sm" variant="warning">
                                        hidden
                                      </Badge>
                                    )}
                                    {g.sourceIds && g.sourceIds.length > 0 && (
                                      <Badge size="sm" variant="info">
                                        限定源:{" "}
                                        {g.sourceIds
                                          .map(
                                            (id) =>
                                              proxySources.find((s) => s.id === id)?.name ?? id
                                          )
                                          .join(", ")}
                                      </Badge>
                                    )}
                                    {g.filter && (
                                      <span className="max-w-full truncate font-mono text-warning-foreground">
                                        filter: {g.filter}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() => moveProxyGroup(idx, -1)}
                                      disabled={idx === 0}
                                      aria-label="上移策略组"
                                    >
                                      <ArrowUp />
                                    </Button>
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() => moveProxyGroup(idx, 1)}
                                      disabled={idx === draft.proxyGroups.length - 1}
                                      aria-label="下移策略组"
                                    >
                                      <ArrowDown />
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        setGroupModal({
                                          open: true,
                                          editingIndex: idx,
                                          initialGroup: g,
                                        })
                                      }
                                    >
                                      <Pencil />
                                      编辑
                                    </Button>
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() =>
                                        setDraft({
                                          ...draft,
                                          proxyGroups: draft.proxyGroups.filter(
                                            (_, i) => i !== idx
                                          ),
                                        })
                                      }
                                      aria-label="删除策略组"
                                      className="text-muted-foreground hover:text-destructive-foreground"
                                    >
                                      <Trash2 />
                                    </Button>
                                  </div>
                                </div>

                                {effectiveList.length > 0 && (
                                  <p className="truncate font-mono text-[11px] text-muted-foreground">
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
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 2: Routing Rules Order */}
                <TabsPanel value="routing">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">分流规则顺序（多端共享，自上而下匹配）</CardTitle>
                      <CardDescription>
                        排在前面的规则优先命中；各客户端编译器会自动剔除不支持的规则类型并转换最终兜底语法
                      </CardDescription>
                      <CardAction>
                        <div className="flex items-center gap-2 text-xs">
                          <label
                            htmlFor="final-policy-select"
                            className="shrink-0 text-muted-foreground"
                          >
                            兜底 (MATCH / FINAL):
                          </label>
                          <Select
                            id="final-policy-select"
                            size="sm"
                            value={draft.finalPolicy}
                            onChange={(e) => setDraft({ ...draft, finalPolicy: e.target.value })}
                            className="w-auto min-w-28 font-mono"
                          >
                            {Array.from(new Set([...policySuggestions, draft.finalPolicy])).map(
                              (p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              )
                            )}
                          </Select>
                        </div>
                      </CardAction>
                    </CardHeader>

                    <CardPanel className="space-y-4">
                      {draft.routingRules.length === 0 ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                          暂无分流规则，请在下方追加规则集或单条内联规则。
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {draft.routingRules.map((rule, idx) => (
                            <div
                              key={rule.id}
                              className={cn(
                                "flex flex-wrap items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-opacity sm:flex-nowrap sm:items-center",
                                rule.enabled
                                  ? "border-border bg-muted/30"
                                  : "border-border/50 bg-muted/15 opacity-55"
                              )}
                            >
                              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                                <span className="w-5 shrink-0 font-mono tabular-nums text-muted-foreground">
                                  {idx + 1}.
                                </span>
                                <input
                                  type="checkbox"
                                  checked={rule.enabled}
                                  onChange={(e) => {
                                    const next = [...draft.routingRules];
                                    next[idx] = { ...rule, enabled: e.target.checked };
                                    setDraft({ ...draft, routingRules: next });
                                  }}
                                  className="shrink-0 accent-primary"
                                />
                                <Badge size="sm" variant="secondary" className="shrink-0">
                                  {rule.kind}
                                </Badge>
                                <span className="font-mono text-foreground">
                                  {rule.kind === "ruleset"
                                    ? rule.ruleSetSlug
                                    : rule.kind === "inline"
                                      ? `${rule.ruleType},${rule.value}`
                                      : rule.value}
                                </span>
                                <span className="text-muted-foreground">→</span>
                                <Select
                                  size="sm"
                                  value={rule.policy}
                                  onChange={(e) => {
                                    const next = [...draft.routingRules];
                                    next[idx] = { ...rule, policy: e.target.value };
                                    setDraft({ ...draft, routingRules: next });
                                  }}
                                  className="h-6.5 w-auto font-mono text-xs sm:h-6"
                                >
                                  {Array.from(new Set([...policySuggestions, rule.policy])).map(
                                    (p) => (
                                      <option key={p} value={p}>
                                        {p}
                                      </option>
                                    )
                                  )}
                                </Select>
                                {rule.comment && (
                                  <span className="truncate text-muted-foreground"># {rule.comment}</span>
                                )}
                              </div>

                              <div className="flex shrink-0 items-center gap-0.5">
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  onClick={() => moveRoutingRule(idx, -1)}
                                  disabled={idx === 0}
                                  aria-label="上移"
                                >
                                  <ArrowUp />
                                </Button>
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  onClick={() => moveRoutingRule(idx, 1)}
                                  disabled={idx === draft.routingRules.length - 1}
                                  aria-label="下移"
                                >
                                  <ArrowDown />
                                </Button>
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  onClick={() =>
                                    setDraft({
                                      ...draft,
                                      routingRules: draft.routingRules.filter((_, i) => i !== idx),
                                    })
                                  }
                                  aria-label="删除规则"
                                  className="text-muted-foreground hover:text-destructive-foreground"
                                >
                                  <Trash2 />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Add Routing Rule (Clean 2-row form) */}
                      <form
                        onSubmit={handleAddRoutingRule}
                        className="space-y-2 border-t border-border pt-4"
                      >
                        <div className="grid gap-2 sm:grid-cols-12">
                          <Select
                            aria-label="规则来源类型"
                            size="sm"
                            value={addKind}
                            onChange={(e) => setAddKind(e.target.value as RoutingRuleItem["kind"])}
                            className="sm:col-span-3"
                          >
                            <option value="ruleset">规则集 (ruleset)</option>
                            <option value="inline">单条内联 (inline)</option>
                            <option value="geoip">GEOIP</option>
                            <option value="geosite">GEOSITE</option>
                          </Select>

                          {addKind === "ruleset" ? (
                            <Select
                              aria-label="选择规则集"
                              size="sm"
                              value={addSlug}
                              onChange={(e) => setAddSlug(e.target.value)}
                              className="font-mono sm:col-span-6"
                            >
                              {ruleSets.map((rs) => (
                                <option key={rs.id} value={rs.slug}>
                                  {rs.slug} — {rs.name}
                                </option>
                              ))}
                            </Select>
                          ) : addKind === "inline" ? (
                            <>
                              <Select
                                aria-label="规则匹配类型"
                                size="sm"
                                value={addRuleType}
                                onChange={(e) => setAddRuleType(e.target.value as RuleType)}
                                className="font-mono sm:col-span-3"
                              >
                                {RULE_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </Select>
                              <Input
                                required
                                size="sm"
                                placeholder="域名或 IP"
                                value={addValue}
                                onChange={(e) => setAddValue(e.target.value)}
                                className="font-mono sm:col-span-3"
                              />
                            </>
                          ) : (
                            <Input
                              required
                              size="sm"
                              placeholder={
                                addKind === "geoip" ? "国家代码 (如 CN)" : "站点名 (如 google)"
                              }
                              value={addValue}
                              onChange={(e) => setAddValue(e.target.value)}
                              className="font-mono sm:col-span-6"
                            />
                          )}

                          <Input
                            required
                            size="sm"
                            placeholder="出口策略 (如 AI-US)"
                            value={addPolicy}
                            onChange={(e) => setAddPolicy(e.target.value)}
                            list="policy-suggestions"
                            className="font-mono sm:col-span-3"
                          />
                          <datalist id="policy-suggestions">
                            {policySuggestions.map((p) => (
                              <option key={p} value={p} />
                            ))}
                          </datalist>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            size="sm"
                            placeholder="备注说明（可选）"
                            value={addComment}
                            onChange={(e) => setAddComment(e.target.value)}
                            className="min-w-44 flex-1"
                          />
                          <Button type="submit" size="sm" variant="secondary">
                            <Plus />
                            追加规则
                          </Button>
                        </div>
                      </form>
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 3: Per-Client Compiler Presets */}
                <TabsPanel value="preset">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <ClientIcon client={activeClient} />
                        <span>客户端独立编译参数 — {activeClientMeta.label}</span>
                      </CardTitle>
                      <CardDescription>
                        各客户端底层编译参数彼此隔离互不影响，选择下方客户端分别微调
                      </CardDescription>
                    </CardHeader>
                    <CardPanel className="space-y-4">
                      <ClientTabBar
                        value={activeClient}
                        onChange={setActiveClient}
                        ariaLabel="客户端编译参数切换"
                      />

                      {activeClient === "shadowrocket" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则下发方式</span>
                              <Select
                                size="sm"
                                value={srPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateShadowrocketPreset({
                                    ruleDelivery: e.target.value as "rule-set" | "inline",
                                  })
                                }
                              >
                                <option value="rule-set">远程 RULE-SET（推荐）</option>
                                <option value="inline">内联展开 [Rule]（离线）</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">策略模式</span>
                              <Select
                                size="sm"
                                value={srPreset.policyMode}
                                onChange={(e) =>
                                  updateShadowrocketPreset({
                                    policyMode: e.target.value as "simple" | "proxy-groups",
                                  })
                                }
                              >
                                <option value="simple">经典单代理 (PROXY / DIRECT)</option>
                                <option value="proxy-groups">多策略组 ([Proxy Group])</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-1">
                              <span className="font-medium text-muted-foreground">DNS 服务器</span>
                              <Input
                                size="sm"
                                value={srPreset.dnsServer}
                                onChange={(e) =>
                                  updateShadowrocketPreset({ dnsServer: e.target.value })
                                }
                                className="font-mono"
                              />
                            </label>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={srPreset.includeUpdateUrl}
                                onChange={(e) =>
                                  updateShadowrocketPreset({ includeUpdateUrl: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>写入 update-url（一键更新）</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={srPreset.bypassSystem}
                                onChange={(e) =>
                                  updateShadowrocketPreset({ bypassSystem: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>bypass-system = true</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={srPreset.ipv6}
                                onChange={(e) =>
                                  updateShadowrocketPreset({ ipv6: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>开启 IPv6</span>
                            </label>
                          </div>
                        </div>
                      ) : activeClient === "surge" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">节点下发方式</span>
                              <Select
                                size="sm"
                                value={surgePreset.proxyDelivery}
                                onChange={(e) =>
                                  updateSurgePreset({
                                    proxyDelivery: e.target.value as "inline" | "policy-path",
                                  })
                                }
                              >
                                <option value="inline">内联输出 [Proxy]（推荐）</option>
                                <option value="policy-path">policy-path 远程节点列表</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则下发方式</span>
                              <Select
                                size="sm"
                                value={surgePreset.ruleDelivery}
                                onChange={(e) =>
                                  updateSurgePreset({
                                    ruleDelivery: e.target.value as "rule-set" | "inline",
                                  })
                                }
                              >
                                <option value="rule-set">远程 RULE-SET（推荐）</option>
                                <option value="inline">内联展开到 [Rule]</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DNS 服务器</span>
                              <Input
                                size="sm"
                                value={surgePreset.dnsServer}
                                onChange={(e) => updateSurgePreset({ dnsServer: e.target.value })}
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">加密 DNS (DoH)</span>
                              <Input
                                size="sm"
                                value={surgePreset.dohServer}
                                onChange={(e) => updateSurgePreset({ dohServer: e.target.value })}
                                className="font-mono"
                              />
                            </label>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={surgePreset.includeManagedConfig}
                                onChange={(e) =>
                                  updateSurgePreset({ includeManagedConfig: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>写入 #!MANAGED-CONFIG 头</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={surgePreset.ipv6}
                                onChange={(e) => updateSurgePreset({ ipv6: e.target.checked })}
                                className="accent-primary"
                              />
                              <span>开启 IPv6</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={surgePreset.mitmEnabled}
                                onChange={(e) =>
                                  updateSurgePreset({ mitmEnabled: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>生成 [MITM] 段落</span>
                            </label>
                          </div>
                        </div>
                      ) : activeClient === "loon" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">节点下发方式</span>
                              <Select
                                size="sm"
                                value={loonPreset.proxyDelivery}
                                onChange={(e) =>
                                  updateLoonPreset({
                                    proxyDelivery: e.target.value as "inline" | "remote-proxy",
                                  })
                                }
                              >
                                <option value="inline">内联输出 [Proxy]（推荐）</option>
                                <option value="remote-proxy">[Remote Proxy] + [Remote Filter]</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则下发方式</span>
                              <Select
                                size="sm"
                                value={loonPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateLoonPreset({
                                    ruleDelivery: e.target.value as "remote-rule" | "inline",
                                  })
                                }
                              >
                                <option value="remote-rule">[Remote Rule] 远程分流（推荐）</option>
                                <option value="inline">内联展开到 [Rule]</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DNS 服务器</span>
                              <Input
                                size="sm"
                                value={loonPreset.dnsServer}
                                onChange={(e) => updateLoonPreset({ dnsServer: e.target.value })}
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DoH 服务器</span>
                              <Input
                                size="sm"
                                value={loonPreset.dohServer}
                                onChange={(e) => updateLoonPreset({ dohServer: e.target.value })}
                                className="font-mono"
                              />
                            </label>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={loonPreset.ipv6}
                                onChange={(e) => updateLoonPreset({ ipv6: e.target.checked })}
                                className="accent-primary"
                              />
                              <span>开启 IPv6</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={loonPreset.mitmEnabled}
                                onChange={(e) =>
                                  updateLoonPreset({ mitmEnabled: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>启用 [MITM] 基础段</span>
                            </label>
                          </div>
                        </div>
                      ) : activeClient === "quantumultx" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">节点下发方式</span>
                              <Select
                                size="sm"
                                value={qxPreset.proxyDelivery}
                                onChange={(e) =>
                                  updateQuantumultXPreset({
                                    proxyDelivery: e.target.value as "inline" | "server-remote",
                                  })
                                }
                              >
                                <option value="inline">内联输出 [server_local]（推荐）</option>
                                <option value="server-remote">[server_remote] 远程订阅</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则下发方式</span>
                              <Select
                                size="sm"
                                value={qxPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateQuantumultXPreset({
                                    ruleDelivery: e.target.value as "filter-remote" | "inline",
                                  })
                                }
                              >
                                <option value="filter-remote">[filter_remote] 远程规则（推荐）</option>
                                <option value="inline">内联展开到 [filter_local]</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DNS 服务器</span>
                              <Input
                                size="sm"
                                value={qxPreset.dnsServer}
                                onChange={(e) =>
                                  updateQuantumultXPreset({ dnsServer: e.target.value })
                                }
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DoH 服务器</span>
                              <Input
                                size="sm"
                                value={qxPreset.dohServer}
                                onChange={(e) =>
                                  updateQuantumultXPreset({ dohServer: e.target.value })
                                }
                                className="font-mono"
                              />
                            </label>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-2">
                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={qxPreset.ipv6}
                                onChange={(e) => updateQuantumultXPreset({ ipv6: e.target.checked })}
                                className="accent-primary"
                              />
                              <span>开启 IPv6（取消勾选将写入 no-ipv6）</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={qxPreset.mitmEnabled}
                                onChange={(e) =>
                                  updateQuantumultXPreset({ mitmEnabled: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>生成 [mitm] 段落</span>
                            </label>
                          </div>

                          <p className="text-[11px] text-muted-foreground">
                            提示：Quantumult X 原生语法支持 SS / VMess / Trojan / VLESS / HTTP；Hysteria2 / TUIC / SOCKS5 节点将在导出时自动跳过并附注释说明。
                          </p>
                        </div>
                      ) : activeClient === "singbox" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">Schema 版本</span>
                              <Select
                                size="sm"
                                value={singboxPreset.schemaVersion}
                                onChange={(e) =>
                                  updateSingBoxPreset({
                                    schemaVersion: e.target.value as "1.12" | "1.11",
                                  })
                                }
                              >
                                <option value="1.12">sing-box 1.12+（推荐，新版 DNS / Action）</option>
                                <option value="1.11">sing-box 1.11 兼容模式</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则集下发</span>
                              <Select
                                size="sm"
                                value={singboxPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateSingBoxPreset({
                                    ruleDelivery: e.target.value as "rule-set" | "inline",
                                  })
                                }
                              >
                                <option value="rule-set">远程 Source JSON rule_set（推荐）</option>
                                <option value="inline">内联展开到 route.rules</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">Inbound 监听模式</span>
                              <Select
                                size="sm"
                                value={singboxPreset.inboundMode}
                                onChange={(e) =>
                                  updateSingBoxPreset({
                                    inboundMode: e.target.value as "tun-and-mixed" | "tun" | "mixed",
                                  })
                                }
                              >
                                <option value="tun-and-mixed">TUN + Mixed 混合模式（推荐）</option>
                                <option value="tun">仅 TUN 模式</option>
                                <option value="mixed">仅 Mixed 代理端口</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">远程 DoH DNS</span>
                              <Input
                                size="sm"
                                value={singboxPreset.dnsRemote}
                                onChange={(e) =>
                                  updateSingBoxPreset({ dnsRemote: e.target.value })
                                }
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">国内直连 DNS</span>
                              <Input
                                size="sm"
                                value={singboxPreset.dnsDirect}
                                onChange={(e) =>
                                  updateSingBoxPreset({ dnsDirect: e.target.value })
                                }
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                Clash API 控制地址
                              </span>
                              <Input
                                size="sm"
                                value={singboxPreset.externalController}
                                onChange={(e) =>
                                  updateSingBoxPreset({ externalController: e.target.value })
                                }
                                className="font-mono"
                              />
                            </label>
                          </div>

                          <div className="grid gap-2.5 sm:grid-cols-3">
                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={singboxPreset.enableSniff}
                                onChange={(e) =>
                                  updateSingBoxPreset({ enableSniff: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>启用协议嗅探 (sniff action)</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={singboxPreset.enableClashApi}
                                onChange={(e) =>
                                  updateSingBoxPreset({ enableClashApi: e.target.checked })
                                }
                                className="accent-primary"
                              />
                              <span>开启 Clash API 控制面板</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={singboxPreset.ipv6}
                                onChange={(e) => updateSingBoxPreset({ ipv6: e.target.checked })}
                                className="accent-primary"
                              />
                              <span>开启 IPv6</span>
                            </label>
                          </div>
                        </div>
                      ) : (
                        (() => {
                          const clashTarget: "clash" | "openclash" =
                            activeClient === "openclash" ? "openclash" : "clash";
                          return (
                            <div className="space-y-4">
                              <div className="grid gap-3 sm:grid-cols-2">
                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">节点下发方式</span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.proxyDelivery ?? "merged"}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        proxyDelivery: e.target.value as "merged" | "providers",
                                      })
                                    }
                                  >
                                    <option value="merged">整合直出 proxies（推荐）</option>
                                    <option value="providers">proxy-providers 透传</option>
                                  </Select>
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">运行模板模式</span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.mode}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        mode: e.target.value as ClashClientPreset["mode"],
                                      })
                                    }
                                  >
                                    <option value="desktop">Clash / Mihomo 桌面完整版</option>
                                    <option value="openclash-fakeip">OpenClash Fake-IP 完整版</option>
                                    <option value="openclash-minimal">
                                      OpenClash 精简版（插件覆写）
                                    </option>
                                  </Select>
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">规则下发方式</span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.ruleDelivery}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        ruleDelivery: e.target.value as "rule-providers" | "inline",
                                      })
                                    }
                                  >
                                    <option value="rule-providers">rule-providers（推荐）</option>
                                    <option value="inline">内联展开全部规则</option>
                                  </Select>
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">DNS 增强模式</span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.dnsMode}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        dnsMode: e.target.value as "fake-ip" | "redir-host",
                                      })
                                    }
                                  >
                                    <option value="fake-ip">fake-ip（推荐）</option>
                                    <option value="redir-host">redir-host</option>
                                  </Select>
                                </label>
                              </div>

                              <div className="grid gap-2.5 sm:grid-cols-3">
                                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                                  <input
                                    type="checkbox"
                                    checked={clashPreset.stripProcessName}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        stripProcessName: e.target.checked,
                                      })
                                    }
                                    className="accent-primary"
                                  />
                                  <span>剔除 PROCESS-NAME（OpenClash）</span>
                                </label>

                                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                                  <input
                                    type="checkbox"
                                    checked={clashPreset.enableSniffer}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        enableSniffer: e.target.checked,
                                      })
                                    }
                                    className="accent-primary"
                                  />
                                  <span>启用域名嗅探 Sniffer</span>
                                </label>

                                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                                  <input
                                    type="checkbox"
                                    checked={clashPreset.ipv6}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, { ipv6: e.target.checked })
                                    }
                                    className="accent-primary"
                                  />
                                  <span>开启 IPv6</span>
                                </label>
                              </div>
                            </div>
                          );
                        })()
                      )}
                    </CardPanel>
                  </Card>
                </TabsPanel>
              </Tabs>
            </>
          )}
        </div>
      </div>

      {draft && (
        <>
          <QrModal
            open={qrState.open}
            title={
              qrState.mode === "nodes"
                ? `${draft.name} (整合节点)`
                : `${draft.name} · ${activeClientMeta.shortLabel}`
            }
            url={qrState.mode === "nodes" ? getProfileNodesUrl(draft.token) : activeSubUrl}
            client={qrState.mode === "nodes" ? "shadowrocket" : activeClient}
            mode={qrState.mode}
            onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
          />
          <ProxyGroupModal
            open={groupModal.open}
            editingIndex={groupModal.editingIndex}
            initialGroup={groupModal.initialGroup}
            allGroups={draft.proxyGroups}
            proxySources={proxySources}
            poolNodes={poolNodes}
            onSave={handleSaveGroupFromModal}
            onClose={() => setGroupModal((prev) => ({ ...prev, open: false }))}
          />
        </>
      )}

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={pendingDialog?.type === "switch-profile"}
        title="放弃当前未保存修改？"
        description="当前配置方案存在未保存的编辑内容。您可以先保存再切换，或直接放弃这些修改。"
        cancelLabel="继续编辑"
        secondaryLabel="放弃修改并切换"
        confirmLabel="保存并切换"
        loading={saving}
        onCancel={() => setPendingDialog(null)}
        onSecondary={() => {
          const targetId = pendingDialog?.type === "switch-profile" ? pendingDialog.targetId : null;
          setPendingDialog(null);
          if (targetId) setSelectedId(targetId);
        }}
        onConfirm={async () => {
          if (pendingDialog?.type !== "switch-profile" || !draft) return;
          const targetId = pendingDialog.targetId;
          const ok = await saveDraft(draft);
          if (ok) {
            setPendingDialog(null);
            setSelectedId(targetId);
          }
        }}
      />

      <ConfirmDialog
        open={pendingDialog?.type === "duplicate-dirty"}
        title="复制方案前请先处理未保存修改"
        description="当前方案有未保存的更改。「保存并复制」会先保存修改再创建副本；「仅复制已保存版本」将基于服务器当前版本生成副本。"
        cancelLabel="取消"
        secondaryLabel="仅复制已保存版本"
        confirmLabel="保存并复制"
        loading={saving || duplicating}
        onCancel={() => setPendingDialog(null)}
        onSecondary={async () => {
          const sourceId =
            pendingDialog?.type === "duplicate-dirty" ? pendingDialog.sourceId : null;
          setPendingDialog(null);
          if (sourceId) await runDuplicate(sourceId);
        }}
        onConfirm={async () => {
          if (pendingDialog?.type !== "duplicate-dirty" || !draft) return;
          const sourceId = pendingDialog.sourceId;
          const ok = await saveDraft(draft);
          if (ok) {
            setPendingDialog(null);
            await runDuplicate(sourceId);
          }
        }}
      />

      <ConfirmDialog
        open={pendingDialog?.type === "auto-groups"}
        title="确认覆盖现有策略组？"
        description={`自动生成将基于当前绑定的节点池重新构建推荐策略组，并替换现有的 ${draft?.proxyGroups.length ?? 0} 个策略组（点击「保存配置」后才会写入数据库）。`}
        cancelLabel="取消"
        confirmLabel="确认重新生成"
        onCancel={() => setPendingDialog(null)}
        onConfirm={async () => {
          setPendingDialog(null);
          await runAutoGenerateGroups();
        }}
      />

      <ConfirmDialog
        open={pendingDialog?.type === "rotate-token"}
        title="重置订阅 Token？"
        description="重置后旧的多端订阅链接将立即失效，所有客户端需重新导入新链接。"
        cancelLabel="取消"
        confirmLabel="确认重置"
        variant="destructive"
        onCancel={() => setPendingDialog(null)}
        onConfirm={async () => {
          setPendingDialog(null);
          await runRotateToken();
        }}
      />

      <ConfirmDialog
        open={pendingDialog?.type === "delete"}
        title="删除配置方案？"
        description={`确认删除配置方案「${pendingDialog?.type === "delete" ? pendingDialog.profileName : ""}」吗？删除后对应的多端订阅链接将立即失效且无法恢复。`}
        cancelLabel="取消"
        confirmLabel="确认删除"
        variant="destructive"
        onCancel={() => setPendingDialog(null)}
        onConfirm={async () => {
          const targetId = pendingDialog?.type === "delete" ? pendingDialog.profileId : null;
          setPendingDialog(null);
          if (targetId) await runDelete(targetId);
        }}
      />
    </div>
  );
}
