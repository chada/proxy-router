import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Info,
  KeyRound,
  Pencil,
  Plus,
  QrCode,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  X,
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
import { Frame, FramePanel } from "@web/components/ui/frame";
import { Input, Select } from "@web/components/ui/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@web/components/ui/tabs";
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
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            配置方案编排
          </h2>
          <p className="text-sm text-muted-foreground">
            为不同设备（iPhone 小火箭、Mac Clash、OpenWrt OpenClash）定制策略组、分流顺序与内核参数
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
            <CardTitle className="text-sm">新建配置方案</CardTitle>
            <CardDescription>每个配置方案都会生成独立的随机订阅 Token</CardDescription>
          </CardHeader>
          <CardPanel>
            <form onSubmit={handleCreateProfile} className="grid gap-3 md:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="np-name" className="block text-xs font-medium text-muted-foreground">
                  方案名称
                </label>
                <Input
                  id="np-name"
                  required
                  placeholder="如 书房 OpenClash"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="np-client"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  目标客户端
                </label>
                <Select
                  id="np-client"
                  value={newClient}
                  onChange={(e) => setNewClient(e.target.value as TargetClient)}
                >
                  <option value="clash">Clash / Mihomo (桌面端)</option>
                  <option value="openclash">OpenClash (OpenWrt 路由器)</option>
                  <option value="shadowrocket">Shadowrocket (iOS 小火箭)</option>
                </Select>
              </div>
              <div className="flex items-end gap-2 md:col-span-2">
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
        <div className="lg:col-span-3">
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
                      onClick={() => setSelectedId(p.id)}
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
                        <Badge
                          size="sm"
                          variant={
                            p.targetClient === "shadowrocket"
                              ? "info"
                              : p.targetClient === "openclash"
                                ? "warning"
                                : "outline"
                          }
                        >
                          {p.targetClient}
                        </Badge>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {p.routingRules.length} 条分流 · 兜底 {p.finalPolicy}
                      </div>
                    </button>
                  );
                })
              )}
            </FramePanel>
          </Frame>
        </div>

        {/* Right Editor */}
        <div className="space-y-4 lg:col-span-9">
          {!draft ? (
            <Empty className="min-h-72">
              <EmptyMedia>
                <Sliders className="size-5" />
              </EmptyMedia>
              <EmptyTitle>未选择配置方案</EmptyTitle>
              <EmptyDescription>请从左侧列表选择一个配置方案进行编辑。</EmptyDescription>
            </Empty>
          ) : (
            <>
              {/* Header & Subscription Token Card */}
              <Card>
                <CardPanel className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Input
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                        aria-label="方案名称"
                        className="h-8 max-w-xs border-transparent bg-transparent px-1.5 font-heading text-base font-semibold shadow-none hover:border-border focus-visible:border-ring focus-visible:bg-background"
                      />
                      <Badge
                        variant={
                          draft.targetClient === "shadowrocket"
                            ? "info"
                            : draft.targetClient === "openclash"
                              ? "warning"
                              : "outline"
                        }
                      >
                        {draft.targetClient}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="sm" onClick={handleSave} loading={saving}>
                        <Save />
                        保存配置
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive-outline"
                        onClick={() => handleDelete(draft.id)}
                      >
                        <Trash2 />
                        删除
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 p-2">
                      <Badge variant="outline">
                        {draft.targetClient === "shadowrocket"
                          ? "分流配置 (.conf)"
                          : "统一订阅 (.yaml)"}
                      </Badge>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                        {getSubUrl(draft)}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(getSubUrl(draft));
                            notify("success", "已复制订阅地址");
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
                        <Button size="xs" variant="ghost" onClick={handleRotateToken}>
                          <KeyRound /> 重置 Token
                        </Button>
                      </div>
                    </div>

                    {draft.targetClient === "shadowrocket" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 p-2">
                        <Badge variant="info">整合节点订阅 (Base64)</Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                          {getNodesSubUrl(draft)}
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={async () => {
                              await navigator.clipboard.writeText(getNodesSubUrl(draft));
                              notify("success", "已复制 Shadowrocket 整合节点订阅地址");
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
                  </div>
                </CardPanel>
              </Card>

              {/* Tabbed Profile Editor */}
              <Tabs defaultValue="groups">
                <TabsList>
                  <TabsTab value="groups">
                    节点与策略组
                    <Badge size="sm" variant="secondary">
                      {draft.proxyGroups.length}
                    </Badge>
                  </TabsTab>
                  <TabsTab value="routing">
                    分流规则顺序
                    <Badge size="sm" variant="secondary">
                      {draft.routingRules.length}
                    </Badge>
                  </TabsTab>
                  <TabsTab value="preset">客户端编译参数</TabsTab>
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

                  {/* Proxy Groups */}
                  {draft.targetClient === "shadowrocket" && srPreset.policyMode !== "proxy-groups" ? (
                    <Alert variant="info">
                      <Info />
                      <AlertTitle className="text-xs">当前为经典单代理模式 (simple)</AlertTitle>
                      <AlertDescription>
                        Shadowrocket 经典模式下仅使用 PROXY / DIRECT / REJECT 策略。如需输出自定义{" "}
                        <code className="font-mono">[Proxy Group]</code>，请前往「客户端编译参数」标签页将策略模式切换为「多策略组模式」。
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Card>
                      <CardHeader className="pb-3">
                        <CardTitle className="text-sm">
                          策略组 (Proxy Groups: {draft.proxyGroups.length})
                        </CardTitle>
                        <CardDescription>
                          点击任意策略组的「编辑」即可在弹窗中勾选节点、配置测速/负载均衡参数与正则筛选
                        </CardDescription>
                        <CardAction>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleAutoGenerateGroups}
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
                              return (
                                <div
                                  key={`${g.name}-${idx}`}
                                  className="space-y-1.5 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs transition-colors hover:bg-muted/50"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-mono tabular-nums text-muted-foreground">
                                        {idx + 1}.
                                      </span>
                                      <span className="text-sm font-semibold text-foreground">
                                        {g.name}
                                      </span>
                                      <Badge size="sm" variant="outline" className="font-mono">
                                        {g.type}
                                      </Badge>
                                      <Badge
                                        size="sm"
                                        variant={effectiveList.length > 0 ? "success" : "secondary"}
                                      >
                                        共 {effectiveList.length} 成员
                                      </Badge>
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
                                        <span className="font-mono text-warning-foreground">
                                          filter: {g.filter}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1">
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
                  )}
                </TabsPanel>

                {/* Tab 2: Routing Rules Order */}
                <TabsPanel value="routing">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">分流规则顺序（从上往下匹配）</CardTitle>
                      <CardDescription>
                        排在前面的规则优先命中，例如将 OpenAI / Claude 置于通用海外 AI 之前
                      </CardDescription>
                      <CardAction>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground">
                            兜底 ({draft.targetClient === "shadowrocket" ? "FINAL" : "MATCH"}):
                          </span>
                          <Input
                            size="sm"
                            value={draft.finalPolicy}
                            onChange={(e) => setDraft({ ...draft, finalPolicy: e.target.value })}
                            className="w-28 font-mono"
                          />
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
                                "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-opacity",
                                rule.enabled
                                  ? "border-border bg-muted/30"
                                  : "border-border/50 bg-muted/15 opacity-55"
                              )}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="w-5 font-mono tabular-nums text-muted-foreground">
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
                                  className="accent-primary"
                                />
                                <Badge size="sm" variant="secondary">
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
                                  <span className="text-muted-foreground"># {rule.comment}</span>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5">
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

                      {/* Add Routing Rule */}
                      <form
                        onSubmit={handleAddRoutingRule}
                        className="grid gap-2 border-t border-border pt-4 sm:grid-cols-12"
                      >
                        <Select
                          size="sm"
                          value={addKind}
                          onChange={(e) => setAddKind(e.target.value as RoutingRuleItem["kind"])}
                          className="sm:col-span-2"
                        >
                          <option value="ruleset">规则集 (ruleset)</option>
                          <option value="inline">单条内联 (inline)</option>
                          <option value="geoip">GEOIP</option>
                          <option value="geosite">GEOSITE</option>
                        </Select>

                        {addKind === "ruleset" ? (
                          <Select
                            size="sm"
                            value={addSlug}
                            onChange={(e) => setAddSlug(e.target.value)}
                            className="font-mono sm:col-span-4"
                          >
                            {ruleSets.map((rs) => (
                              <option key={rs.id} value={rs.slug}>
                                {rs.slug} ({rs.name})
                              </option>
                            ))}
                          </Select>
                        ) : addKind === "inline" ? (
                          <>
                            <Select
                              size="sm"
                              value={addRuleType}
                              onChange={(e) => setAddRuleType(e.target.value as RuleType)}
                              className="font-mono sm:col-span-2"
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
                              className="font-mono sm:col-span-2"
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
                            className="font-mono sm:col-span-4"
                          />
                        )}

                        <Input
                          required
                          size="sm"
                          placeholder="策略组 (如 AI-US)"
                          value={addPolicy}
                          onChange={(e) => setAddPolicy(e.target.value)}
                          list="policy-suggestions"
                          className="font-mono sm:col-span-2"
                        />
                        <datalist id="policy-suggestions">
                          {policySuggestions.map((p) => (
                            <option key={p} value={p} />
                          ))}
                        </datalist>

                        <Input
                          size="sm"
                          placeholder="备注（可选）"
                          value={addComment}
                          onChange={(e) => setAddComment(e.target.value)}
                          className="sm:col-span-2"
                        />

                        <Button
                          type="submit"
                          size="sm"
                          variant="secondary"
                          className="sm:col-span-2"
                        >
                          <Plus />
                          追加规则
                        </Button>
                      </form>
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 3: Client Preset Settings */}
                <TabsPanel value="preset">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">
                        客户端编译选项 ({draft.targetClient})
                      </CardTitle>
                      <CardDescription>
                        控制生成配置文件的内核模式、规则下发格式、DNS 与高级特性开关
                      </CardDescription>
                    </CardHeader>
                    <CardPanel>
                      {draft.targetClient === "shadowrocket" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则下发方式</span>
                              <Select
                                size="sm"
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
                              >
                                <option value="rule-set">远程 RULE-SET（推荐，体积小）</option>
                                <option value="inline">内联展开到 [Rule]（离线零依赖）</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">策略模式</span>
                              <Select
                                size="sm"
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
                              >
                                <option value="simple">经典单代理模式 (PROXY / DIRECT / REJECT)</option>
                                <option value="proxy-groups">
                                  多策略组模式 ([Proxy Group] 正则选节点)
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DNS 服务器</span>
                              <Input
                                size="sm"
                                value={srPreset.dnsServer}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    clientPreset: { ...srPreset, dnsServer: e.target.value },
                                  })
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
                                  setDraft({
                                    ...draft,
                                    clientPreset: {
                                      ...srPreset,
                                      includeUpdateUrl: e.target.checked,
                                    },
                                  })
                                }
                                className="accent-primary"
                              />
                              <span>写入 update-url（App 内一键更新）</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={srPreset.bypassSystem}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    clientPreset: { ...srPreset, bypassSystem: e.target.checked },
                                  })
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
                                  setDraft({
                                    ...draft,
                                    clientPreset: { ...srPreset, ipv6: e.target.checked },
                                  })
                                }
                                className="accent-primary"
                              />
                              <span>开启 IPv6</span>
                            </label>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">节点下发方式</span>
                              <Select
                                size="sm"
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
                              >
                                <option value="merged">整合直出 proxies + proxy-groups（推荐）</option>
                                <option value="providers">proxy-providers 透传模式</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">运行模板模式</span>
                              <Select
                                size="sm"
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
                              >
                                <option value="desktop">Clash / Mihomo 桌面完整版</option>
                                <option value="openclash-fakeip">OpenClash Fake-IP 完整版</option>
                                <option value="openclash-minimal">
                                  OpenClash 精简版（交由插件覆写端口/DNS）
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">规则下发方式</span>
                              <Select
                                size="sm"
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
                              >
                                <option value="rule-providers">rule-providers（推荐，低内存）</option>
                                <option value="inline">内联展开全部规则</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">DNS 增强模式</span>
                              <Select
                                size="sm"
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
                                  setDraft({
                                    ...draft,
                                    clientPreset: {
                                      ...clashPreset,
                                      stripProcessName: e.target.checked,
                                    },
                                  })
                                }
                                className="accent-primary"
                              />
                              <span>剔除 PROCESS-NAME（OpenClash 推荐）</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={clashPreset.enableSniffer}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    clientPreset: {
                                      ...clashPreset,
                                      enableSniffer: e.target.checked,
                                    },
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
                                  setDraft({
                                    ...draft,
                                    clientPreset: { ...clashPreset, ipv6: e.target.checked },
                                  })
                                }
                                className="accent-primary"
                              />
                              <span>开启 IPv6</span>
                            </label>
                          </div>
                        </div>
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
