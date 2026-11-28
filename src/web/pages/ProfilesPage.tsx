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
import { useI18n } from "@web/i18n";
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
  const { t } = useI18n();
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
      notify("error", err instanceof Error ? err.message : t("profiles.loadFailed"));
    }
  }, [notify, t]);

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
        t("profiles.autoGroupsDone", {
          nodes: res.totalNodes,
          groups: res.proxyGroups.length,
        })
      );
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("profiles.autoGroupsFailed"));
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
      notify("success", t("profiles.created", { name: res.profile.name }));
      setProfiles((prev) => [...prev, res.profile]);
      setSelectedId(res.profile.id);
      setDraft(structuredClone(res.profile));
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("profiles.createFailed"));
    }
  }

  async function saveDraft(targetDraft: ProfileItem): Promise<boolean> {
    if (!targetDraft.name.trim()) {
      notify("error", t("profiles.emptyNameError"));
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
      notify("success", t("profiles.saved"));
      return true;
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("profiles.saveFailed"));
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
      notify("success", t("profiles.duplicated", { name: res.profile.name }));
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("profiles.duplicateFailed"));
    } finally {
      setDuplicating(false);
    }
  }

  async function runDelete(id: string) {
    try {
      await api.profiles.delete(id);
      notify("success", t("profiles.deleted"));
      const remaining = profiles.filter((p) => p.id !== id);
      setProfiles(remaining);
      const next = remaining[0] ?? null;
      setSelectedId(next?.id ?? null);
      setDraft(next ? structuredClone(next) : null);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("profiles.deleteFailed"));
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
      notify("success", t("profiles.tokenRotated"));
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("profiles.rotateFailed"));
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
    notify("success", t("profiles.discarded"));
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
      notify("success", t("profiles.groupAdded", { name: updatedGroup.name }));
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
      renamed && oldName
        ? t("profiles.groupUpdatedRenamed", { oldName, newName: updatedGroup.name })
        : t("profiles.groupUpdated", { name: updatedGroup.name })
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
            {t("profiles.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("profiles.subtitle")}</p>
        </div>
        <Button onClick={() => setShowCreate((v) => !v)} variant={showCreate ? "outline" : "default"}>
          {showCreate ? <X /> : <Plus />}
          {showCreate ? t("profiles.collapseForm") : t("profiles.newProfile")}
        </Button>
      </div>

      {/* Collapsible Create Profile Form */}
      {showCreate && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("profiles.createTitle")}</CardTitle>
            <CardDescription>{t("profiles.createDesc")}</CardDescription>
          </CardHeader>
          <CardPanel>
            <form onSubmit={handleCreateProfile} className="grid gap-3 md:grid-cols-12">
              <div className="space-y-1 md:col-span-4">
                <label htmlFor="np-name" className="block text-xs font-medium text-muted-foreground">
                  {t("profiles.nameLabel")}
                </label>
                <Input
                  id="np-name"
                  required
                  placeholder={t("profiles.namePlaceholder")}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-1 md:col-span-3">
                <label
                  htmlFor="np-template"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  {t("profiles.templateLabel")}
                </label>
                <Select
                  id="np-template"
                  value={newTemplate}
                  onChange={(e) => setNewTemplate(e.target.value as "ai-preset" | "blank")}
                >
                  <option value="ai-preset">{t("profiles.templatePreset")}</option>
                  <option value="blank">{t("profiles.templateBlank")}</option>
                </Select>
              </div>
              <div className="flex items-end gap-2 md:col-span-5">
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="np-desc"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    {t("profiles.noteLabel")}
                  </label>
                  <Input
                    id="np-desc"
                    placeholder={t("profiles.notePlaceholder")}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                </div>
                <Button type="submit">{t("profiles.createBtn")}</Button>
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
                  {t("profiles.emptyList")}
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
                              {t("profiles.unsavedBadge")}
                            </Badge>
                          )}
                          {!p.enabled && (
                            <Badge size="sm" variant="secondary">
                              {t("common.disabled")}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="truncate">
                          {t("profiles.listSummary", {
                            groups: p.proxyGroups.length,
                            rules: p.routingRules.length,
                            finalPolicy: p.finalPolicy,
                          })}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {t("profiles.listFetches", { count: p.fetchCount })}
                        </span>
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
              <EmptyTitle>{t("profiles.emptySelectTitle")}</EmptyTitle>
              <EmptyDescription>{t("profiles.emptySelectDesc")}</EmptyDescription>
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
                          aria-label={t("profiles.nameAria")}
                          className="h-8 w-full sm:max-w-sm border-transparent bg-transparent px-1.5 font-heading text-base font-semibold shadow-none hover:border-border focus-visible:border-ring focus-visible:bg-background"
                        />
                        <Badge variant="outline">{t("profiles.universalBadge")}</Badge>
                        {isDirty && <Badge variant="warning">{t("profiles.dirtyBadge")}</Badge>}
                      </div>
                      <Input
                        value={draft.description}
                        placeholder={t("profiles.descPlaceholder")}
                        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                        aria-label={t("profiles.descAria")}
                        className="h-7 border-transparent bg-transparent px-1.5 text-xs text-muted-foreground shadow-none hover:border-border focus-visible:border-ring focus-visible:bg-background focus-visible:text-foreground"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant={draft.enabled ? "outline" : "secondary"}
                        onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
                      >
                        {draft.enabled ? t("profiles.enabledBadge") : t("common.disabled")}
                      </Button>
                      {isDirty && (
                        <Button size="sm" variant="ghost" onClick={handleDiscardChanges}>
                          <RotateCcw />
                          {t("profiles.discardChanges")}
                        </Button>
                      )}
                      <Button size="sm" onClick={handleSave} loading={saving}>
                        <Save />
                        {t("profiles.saveProfile")}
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
                        {t("profiles.duplicateProfile")}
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
                        {t("common.delete")}
                      </Button>
                    </div>
                  </div>

                  {/* Zone A: Multi-Client Subscription Export */}
                  <div className="min-w-0 space-y-2.5 border-t border-border/70 pt-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-xs font-semibold tracking-wider text-foreground uppercase">
                          {t("profiles.exportTitle")}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {t("profiles.exportHint")}
                        </span>
                      </div>

                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => setPendingDialog({ type: "rotate-token" })}
                      >
                        <KeyRound />
                        {t("profiles.rotateToken")}
                      </Button>
                    </div>

                    <ClientTabBar
                      value={activeClient}
                      onChange={setActiveClient}
                      ariaLabel={t("profiles.switchClientAria")}
                    />

                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/25 px-2.5 py-2">
                      <ClientIcon client={activeClient} />
                      <Badge variant="secondary" className="shrink-0">
                        {t(activeClientMeta.descKey)}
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
                            title={t("profiles.srModeTooltip")}
                          >
                            {srPreset.policyMode === "proxy-groups"
                              ? t("profiles.srModeGroup")
                              : t("profiles.srModeSimple")}
                          </button>
                        )}
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(activeSubUrl);
                            notify("success", t("profiles.copiedSub", { client: activeClientMeta.label }));
                          }}
                        >
                          <Copy /> {t("common.copy")}
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setQrState({ open: true, mode: "config" })}
                        >
                          <QrCode /> {t("profiles.qrCode")}
                        </Button>
                        {onInspectProfile && (
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => onInspectProfile(draft.id, activeClient)}
                          >
                            <Eye /> {t("profiles.preview")}
                          </Button>
                        )}
                      </div>
                    </div>

                    {activeClient === "shadowrocket" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-2">
                        <Badge variant="info" className="shrink-0">
                          {t("profiles.srNodesBadge")}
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
                              notify("success", t("profiles.copiedSrNodes"));
                            }}
                          >
                            <Copy /> {t("common.copy")}
                          </Button>
                          <Button
                            size="xs"
                            variant="secondary"
                            onClick={() => setQrState({ open: true, mode: "nodes" })}
                          >
                            <QrCode /> {t("profiles.scanImportNodes")}
                          </Button>
                        </div>
                      </div>
                    )}

                    {activeClient === "surge" && surgePreset.proxyDelivery === "policy-path" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-2">
                        <Badge variant="info" className="shrink-0">
                          {t("profiles.surgeNodesBadge")}
                        </Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                          {getProfileSurgeNodesUrl(draft.token)}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(getProfileSurgeNodesUrl(draft.token));
                            notify("success", t("profiles.copiedSurgeNodes"));
                          }}
                        >
                          <Copy /> {t("common.copy")}
                        </Button>
                      </div>
                    )}

                    {activeClient === "quantumultx" && qxPreset.proxyDelivery === "server-remote" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-2">
                        <Badge variant="info" className="shrink-0">
                          {t("profiles.qxNodesBadge")}
                        </Badge>
                        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                          {getProfileQxNodesUrl(draft.token)}
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={async () => {
                            await navigator.clipboard.writeText(getProfileQxNodesUrl(draft.token));
                            notify("success", t("profiles.copiedQxNodes"));
                          }}
                        >
                          <Copy /> {t("common.copy")}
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
                    {t("profiles.tabGroups")}
                    <Badge size="sm" variant="secondary">
                      {draft.proxyGroups.length}
                    </Badge>
                    <span className="hidden text-[10px] font-normal text-muted-foreground sm:inline">
                      {t("profiles.sharedBadge")}
                    </span>
                  </TabsTab>
                  <TabsTab value="routing">
                    {t("profiles.tabRouting")}
                    <Badge size="sm" variant="secondary">
                      {draft.routingRules.length}
                    </Badge>
                    <span className="hidden text-[10px] font-normal text-muted-foreground sm:inline">
                      {t("profiles.sharedBadge")}
                    </span>
                  </TabsTab>
                  <TabsTab value="preset">
                    {t("profiles.tabPreset")}
                    <span className="hidden text-[10px] font-normal text-muted-foreground sm:inline">
                      {t("profiles.perClientBadge")}
                    </span>
                  </TabsTab>
                </TabsList>

                {/* Tab 1: Proxy Sources & Proxy Groups */}
                <TabsPanel value="groups" className="space-y-4">
                  {/* Attached Proxy Sources */}
                  {proxySources.length > 0 && (
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-sm">{t("profiles.boundSourcesTitle")}</CardTitle>
                        <CardDescription>
                          {t("profiles.boundSourcesDesc", { count: poolNodes.length })}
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
                                  {t("profiles.nodeCountBadge", { count: src.nodeCount })}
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
                        {t("profiles.groupsTitle", { count: draft.proxyGroups.length })}
                      </CardTitle>
                      <CardDescription>{t("profiles.groupsDesc")}</CardDescription>
                      <CardAction>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={handleRequestAutoGroups}
                            loading={generatingGroups}
                          >
                            <Sparkles />
                            {t("profiles.autoGenerate")}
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
                            {t("profiles.newGroup")}
                          </Button>
                        </div>
                      </CardAction>
                    </CardHeader>

                    <CardPanel>
                      {draft.proxyGroups.length === 0 ? (
                        <Empty className="py-8">
                          <EmptyTitle>{t("profiles.noGroupsTitle")}</EmptyTitle>
                          <EmptyDescription>{t("profiles.noGroupsDesc")}</EmptyDescription>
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
                                        {t("profiles.emptyGroupWarn")}
                                      </Badge>
                                    ) : (
                                      <Badge
                                        size="sm"
                                        variant={effectiveList.length > 0 ? "success" : "secondary"}
                                      >
                                        {t("profiles.memberCountBadge", {
                                          count: effectiveList.length,
                                        })}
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
                                        {t("profiles.sourceScopeBadge", {
                                          names: g.sourceIds
                                            .map(
                                              (id) =>
                                                proxySources.find((s) => s.id === id)?.name ?? id
                                            )
                                            .join(", "),
                                        })}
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
                                      aria-label={t("profiles.moveGroupUpAria")}
                                    >
                                      <ArrowUp />
                                    </Button>
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() => moveProxyGroup(idx, 1)}
                                      disabled={idx === draft.proxyGroups.length - 1}
                                      aria-label={t("profiles.moveGroupDownAria")}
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
                                      {t("common.edit")}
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
                                      aria-label={t("profiles.deleteGroupAria")}
                                      className="text-muted-foreground hover:text-destructive-foreground"
                                    >
                                      <Trash2 />
                                    </Button>
                                  </div>
                                </div>

                                {effectiveList.length > 0 && (
                                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                                    {t("profiles.effectiveMembers", {
                                      items: effectiveList.slice(0, 7).join(" · "),
                                    })}
                                    {effectiveList.length > 7
                                      ? t("profiles.effectiveMembersMore", {
                                          count: effectiveList.length,
                                        })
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
                      <CardTitle className="text-sm">{t("profiles.routingTitle")}</CardTitle>
                      <CardDescription>{t("profiles.routingDesc")}</CardDescription>
                      <CardAction>
                        <div className="flex items-center gap-2 text-xs">
                          <label
                            htmlFor="final-policy-select"
                            className="shrink-0 text-muted-foreground"
                          >
                            {t("profiles.finalPolicyLabel")}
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
                          {t("profiles.noRoutingRules")}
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
                                  aria-label={t("profiles.moveUpAria")}
                                >
                                  <ArrowUp />
                                </Button>
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  onClick={() => moveRoutingRule(idx, 1)}
                                  disabled={idx === draft.routingRules.length - 1}
                                  aria-label={t("profiles.moveDownAria")}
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
                                  aria-label={t("profiles.deleteRuleAria")}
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
                            aria-label={t("profiles.ruleKindAria")}
                            size="sm"
                            value={addKind}
                            onChange={(e) => setAddKind(e.target.value as RoutingRuleItem["kind"])}
                            className="sm:col-span-3"
                          >
                            <option value="ruleset">{t("profiles.kindRuleset")}</option>
                            <option value="inline">{t("profiles.kindInline")}</option>
                            <option value="geoip">{t("profiles.kindGeoip")}</option>
                            <option value="geosite">{t("profiles.kindGeosite")}</option>
                          </Select>

                          {addKind === "ruleset" ? (
                            <Select
                              aria-label={t("profiles.selectRuleSetAria")}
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
                                aria-label={t("profiles.ruleTypeAria")}
                                size="sm"
                                value={addRuleType}
                                onChange={(e) => setAddRuleType(e.target.value as RuleType)}
                                className="font-mono sm:col-span-3"
                              >
                                {RULE_TYPES.map((rt) => (
                                  <option key={rt} value={rt}>
                                    {rt}
                                  </option>
                                ))}
                              </Select>
                              <Input
                                required
                                size="sm"
                                placeholder={t("profiles.domainOrIpPlaceholder")}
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
                                addKind === "geoip"
                                  ? t("profiles.geoipPlaceholder")
                                  : t("profiles.geositePlaceholder")
                              }
                              value={addValue}
                              onChange={(e) => setAddValue(e.target.value)}
                              className="font-mono sm:col-span-6"
                            />
                          )}

                          <Input
                            required
                            size="sm"
                            placeholder={t("profiles.policyPlaceholder")}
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
                            placeholder={t("profiles.ruleCommentPlaceholder")}
                            value={addComment}
                            onChange={(e) => setAddComment(e.target.value)}
                            className="min-w-44 flex-1"
                          />
                          <Button type="submit" size="sm" variant="secondary">
                            <Plus />
                            {t("profiles.appendRule")}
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
                        <span>
                          {t("profiles.presetTitle", { client: activeClientMeta.label })}
                        </span>
                      </CardTitle>
                      <CardDescription>{t("profiles.presetDesc")}</CardDescription>
                    </CardHeader>
                    <CardPanel className="space-y-4">
                      <ClientTabBar
                        value={activeClient}
                        onChange={setActiveClient}
                        ariaLabel={t("profiles.switchPresetClientAria")}
                      />

                      {activeClient === "shadowrocket" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.ruleDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={srPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateShadowrocketPreset({
                                    ruleDelivery: e.target.value as "rule-set" | "inline",
                                  })
                                }
                              >
                                <option value="rule-set">{t("profiles.preset.sr.ruleSet")}</option>
                                <option value="inline">{t("profiles.preset.sr.ruleInline")}</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.sr.policyMode")}
                              </span>
                              <Select
                                size="sm"
                                value={srPreset.policyMode}
                                onChange={(e) =>
                                  updateShadowrocketPreset({
                                    policyMode: e.target.value as "simple" | "proxy-groups",
                                  })
                                }
                              >
                                <option value="simple">{t("profiles.preset.sr.policySimple")}</option>
                                <option value="proxy-groups">
                                  {t("profiles.preset.sr.policyGroups")}
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-1">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dnsServer")}
                              </span>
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
                              <span>{t("profiles.preset.sr.includeUpdateUrl")}</span>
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
                              <span>{t("profiles.preset.sr.bypassSystem")}</span>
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
                              <span>{t("profiles.preset.enableIpv6")}</span>
                            </label>
                          </div>
                        </div>
                      ) : activeClient === "surge" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.proxyDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={surgePreset.proxyDelivery}
                                onChange={(e) =>
                                  updateSurgePreset({
                                    proxyDelivery: e.target.value as "inline" | "policy-path",
                                  })
                                }
                              >
                                <option value="inline">{t("profiles.preset.surge.proxyInline")}</option>
                                <option value="policy-path">
                                  {t("profiles.preset.surge.proxyPath")}
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.ruleDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={surgePreset.ruleDelivery}
                                onChange={(e) =>
                                  updateSurgePreset({
                                    ruleDelivery: e.target.value as "rule-set" | "inline",
                                  })
                                }
                              >
                                <option value="rule-set">{t("profiles.preset.surge.ruleSet")}</option>
                                <option value="inline">{t("profiles.preset.surge.ruleInline")}</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dnsServer")}
                              </span>
                              <Input
                                size="sm"
                                value={surgePreset.dnsServer}
                                onChange={(e) => updateSurgePreset({ dnsServer: e.target.value })}
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dohServer")}
                              </span>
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
                              <span>{t("profiles.preset.surge.managedConfig")}</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={surgePreset.ipv6}
                                onChange={(e) => updateSurgePreset({ ipv6: e.target.checked })}
                                className="accent-primary"
                              />
                              <span>{t("profiles.preset.enableIpv6")}</span>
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
                              <span>{t("profiles.preset.surge.mitm")}</span>
                            </label>
                          </div>
                        </div>
                      ) : activeClient === "loon" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.proxyDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={loonPreset.proxyDelivery}
                                onChange={(e) =>
                                  updateLoonPreset({
                                    proxyDelivery: e.target.value as "inline" | "remote-proxy",
                                  })
                                }
                              >
                                <option value="inline">{t("profiles.preset.loon.proxyInline")}</option>
                                <option value="remote-proxy">
                                  {t("profiles.preset.loon.proxyRemote")}
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.ruleDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={loonPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateLoonPreset({
                                    ruleDelivery: e.target.value as "remote-rule" | "inline",
                                  })
                                }
                              >
                                <option value="remote-rule">
                                  {t("profiles.preset.loon.ruleRemote")}
                                </option>
                                <option value="inline">{t("profiles.preset.loon.ruleInline")}</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dnsServer")}
                              </span>
                              <Input
                                size="sm"
                                value={loonPreset.dnsServer}
                                onChange={(e) => updateLoonPreset({ dnsServer: e.target.value })}
                                className="font-mono"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dohServer")}
                              </span>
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
                              <span>{t("profiles.preset.enableIpv6")}</span>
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
                              <span>{t("profiles.preset.loon.mitm")}</span>
                            </label>
                          </div>
                        </div>
                      ) : activeClient === "quantumultx" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.proxyDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={qxPreset.proxyDelivery}
                                onChange={(e) =>
                                  updateQuantumultXPreset({
                                    proxyDelivery: e.target.value as "inline" | "server-remote",
                                  })
                                }
                              >
                                <option value="inline">{t("profiles.preset.qx.proxyInline")}</option>
                                <option value="server-remote">
                                  {t("profiles.preset.qx.proxyRemote")}
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.ruleDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={qxPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateQuantumultXPreset({
                                    ruleDelivery: e.target.value as "filter-remote" | "inline",
                                  })
                                }
                              >
                                <option value="filter-remote">
                                  {t("profiles.preset.qx.ruleRemote")}
                                </option>
                                <option value="inline">{t("profiles.preset.qx.ruleInline")}</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dnsServer")}
                              </span>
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
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.dohServer")}
                              </span>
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
                              <span>{t("profiles.preset.qx.ipv6")}</span>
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
                              <span>{t("profiles.preset.qx.mitm")}</span>
                            </label>
                          </div>

                          <p className="text-[11px] text-muted-foreground">
                            {t("profiles.preset.qx.note")}
                          </p>
                        </div>
                      ) : activeClient === "singbox" ? (
                        <div className="space-y-4">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.singbox.schemaVersion")}
                              </span>
                              <Select
                                size="sm"
                                value={singboxPreset.schemaVersion}
                                onChange={(e) =>
                                  updateSingBoxPreset({
                                    schemaVersion: e.target.value as "1.12" | "1.11",
                                  })
                                }
                              >
                                <option value="1.12">{t("profiles.preset.singbox.schema112")}</option>
                                <option value="1.11">{t("profiles.preset.singbox.schema111")}</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.ruleDelivery")}
                              </span>
                              <Select
                                size="sm"
                                value={singboxPreset.ruleDelivery}
                                onChange={(e) =>
                                  updateSingBoxPreset({
                                    ruleDelivery: e.target.value as "rule-set" | "inline",
                                  })
                                }
                              >
                                <option value="rule-set">{t("profiles.preset.singbox.ruleSet")}</option>
                                <option value="inline">{t("profiles.preset.singbox.ruleInline")}</option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.singbox.inboundMode")}
                              </span>
                              <Select
                                size="sm"
                                value={singboxPreset.inboundMode}
                                onChange={(e) =>
                                  updateSingBoxPreset({
                                    inboundMode: e.target.value as "tun-and-mixed" | "tun" | "mixed",
                                  })
                                }
                              >
                                <option value="tun-and-mixed">
                                  {t("profiles.preset.singbox.inboundBoth")}
                                </option>
                                <option value="tun">{t("profiles.preset.singbox.inboundTun")}</option>
                                <option value="mixed">
                                  {t("profiles.preset.singbox.inboundMixed")}
                                </option>
                              </Select>
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.singbox.dnsRemote")}
                              </span>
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
                              <span className="font-medium text-muted-foreground">
                                {t("profiles.preset.singbox.dnsDirect")}
                              </span>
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
                                {t("profiles.preset.singbox.clashApi")}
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
                              <span>{t("profiles.preset.singbox.enableSniff")}</span>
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
                              <span>{t("profiles.preset.singbox.enableClashApi")}</span>
                            </label>

                            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-muted/25 px-3 py-2.5 text-xs text-foreground">
                              <input
                                type="checkbox"
                                checked={singboxPreset.ipv6}
                                onChange={(e) => updateSingBoxPreset({ ipv6: e.target.checked })}
                                className="accent-primary"
                              />
                              <span>{t("profiles.preset.enableIpv6")}</span>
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
                                  <span className="font-medium text-muted-foreground">
                                    {t("profiles.preset.proxyDelivery")}
                                  </span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.proxyDelivery ?? "merged"}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        proxyDelivery: e.target.value as "merged" | "providers",
                                      })
                                    }
                                  >
                                    <option value="merged">
                                      {t("profiles.preset.clash.proxyMerged")}
                                    </option>
                                    <option value="providers">
                                      {t("profiles.preset.clash.proxyProviders")}
                                    </option>
                                  </Select>
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">
                                    {t("profiles.preset.clash.templateMode")}
                                  </span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.mode}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        mode: e.target.value as ClashClientPreset["mode"],
                                      })
                                    }
                                  >
                                    <option value="desktop">
                                      {t("profiles.preset.clash.modeDesktop")}
                                    </option>
                                    <option value="openclash-fakeip">
                                      {t("profiles.preset.clash.modeOpenclashFakeip")}
                                    </option>
                                    <option value="openclash-minimal">
                                      {t("profiles.preset.clash.modeOpenclashMinimal")}
                                    </option>
                                  </Select>
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">
                                    {t("profiles.preset.ruleDelivery")}
                                  </span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.ruleDelivery}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        ruleDelivery: e.target.value as "rule-providers" | "inline",
                                      })
                                    }
                                  >
                                    <option value="rule-providers">
                                      {t("profiles.preset.clash.ruleProviders")}
                                    </option>
                                    <option value="inline">
                                      {t("profiles.preset.clash.ruleInline")}
                                    </option>
                                  </Select>
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="font-medium text-muted-foreground">
                                    {t("profiles.preset.clash.dnsMode")}
                                  </span>
                                  <Select
                                    size="sm"
                                    value={clashPreset.dnsMode}
                                    onChange={(e) =>
                                      updateClashPreset(clashTarget, {
                                        dnsMode: e.target.value as "fake-ip" | "redir-host",
                                      })
                                    }
                                  >
                                    <option value="fake-ip">
                                      {t("profiles.preset.clash.dnsFakeip")}
                                    </option>
                                    <option value="redir-host">
                                      {t("profiles.preset.clash.dnsRedir")}
                                    </option>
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
                                  <span>{t("profiles.preset.clash.stripProcess")}</span>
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
                                  <span>{t("profiles.preset.clash.enableSniffer")}</span>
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
                                  <span>{t("profiles.preset.enableIpv6")}</span>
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
                ? t("profiles.nodesQrTitle", { name: draft.name })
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
        title={t("profiles.dialog.switchTitle")}
        description={t("profiles.dialog.switchDesc")}
        cancelLabel={t("profiles.dialog.switchCancel")}
        secondaryLabel={t("profiles.dialog.switchSecondary")}
        confirmLabel={t("profiles.dialog.switchConfirm")}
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
        title={t("profiles.dialog.dupTitle")}
        description={t("profiles.dialog.dupDesc")}
        cancelLabel={t("common.cancel")}
        secondaryLabel={t("profiles.dialog.dupSecondary")}
        confirmLabel={t("profiles.dialog.dupConfirm")}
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
        title={t("profiles.dialog.autoTitle")}
        description={t("profiles.dialog.autoDesc", { count: draft?.proxyGroups.length ?? 0 })}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("profiles.dialog.autoConfirm")}
        onCancel={() => setPendingDialog(null)}
        onConfirm={async () => {
          setPendingDialog(null);
          await runAutoGenerateGroups();
        }}
      />

      <ConfirmDialog
        open={pendingDialog?.type === "rotate-token"}
        title={t("profiles.dialog.rotateTitle")}
        description={t("profiles.dialog.rotateDesc")}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("profiles.dialog.rotateConfirm")}
        variant="destructive"
        onCancel={() => setPendingDialog(null)}
        onConfirm={async () => {
          setPendingDialog(null);
          await runRotateToken();
        }}
      />

      <ConfirmDialog
        open={pendingDialog?.type === "delete"}
        title={t("profiles.dialog.deleteTitle")}
        description={t("profiles.dialog.deleteDesc", {
          name: pendingDialog?.type === "delete" ? pendingDialog.profileName : "",
        })}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("profiles.dialog.deleteConfirm")}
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
