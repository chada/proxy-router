import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Copy,
  Database,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldMinus,
  ShieldPlus,
  Trash2,
  X,
} from "lucide-react";
import { PARSER_TYPES, RULE_TYPES, type ParserType, type RuleType } from "@shared/types";
import { useI18n, type TranslateFn, type TranslationKey } from "@web/i18n";
import {
  api,
  type RuleSetDetail,
  type RuleSetEntriesResponse,
  type RuleSetListItem,
  type RuleSourceItem,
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
import { Input, Select, Textarea } from "@web/components/ui/input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@web/components/ui/tabs";
import { ClientIcon } from "@web/components/ClientIcon";
import { ConfirmDialog } from "@web/components/ConfirmDialog";

export type RulesPageTab = "sources" | "patches" | "preview";

interface RulesPageProps {
  notify: (type: "success" | "error", text: string) => void;
  initialRuleSetSlug?: string | null;
  initialTab?: RulesPageTab | null;
  onConsumeInitialTarget?: () => void;
}

const CATEGORIES: ReadonlyArray<{ id: string; labelKey: TranslationKey }> = [
  { id: "all", labelKey: "rules.catAll" },
  { id: "ai", labelKey: "rules.catAiShort" },
  { id: "direct", labelKey: "rules.catDirectShort" },
  { id: "proxy", labelKey: "rules.catProxyShort" },
  { id: "reject", labelKey: "rules.catRejectShort" },
  { id: "custom", labelKey: "rules.catCustomShort" },
];

function renderStatusBadge(rs: RuleSetListItem, t: TranslateFn) {
  if (rs.lastSyncStatus === "pending") {
    return (
      <Badge size="sm" variant="secondary">
        {t("rules.status.pending")}
      </Badge>
    );
  }
  if (rs.lastSyncStatus === "error") {
    return (
      <Badge size="sm" variant="error">
        {t("rules.status.error")}
      </Badge>
    );
  }
  if (rs.lastSyncStatus === "partial") {
    return (
      <Badge size="sm" variant="warning">
        {t("rules.status.partial", { count: rs.ruleCount })}
      </Badge>
    );
  }
  if (rs.ruleCount === 0) {
    return (
      <Badge size="sm" variant="outline">
        {t("rules.status.empty")}
      </Badge>
    );
  }
  return (
    <Badge size="sm" variant="success">
      {t("rules.status.count", { count: rs.ruleCount })}
    </Badge>
  );
}

export function RulesPage({
  notify,
  initialRuleSetSlug,
  initialTab,
  onConsumeInitialTarget,
}: RulesPageProps) {
  const { t } = useI18n();
  const [items, setItems] = useState<RuleSetListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RuleSetDetail | null>(null);
  const [activeTab, setActiveTab] = useState<RulesPageTab>("sources");
  const [syncing, setSyncing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  // List filters
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [listSearch, setListSearch] = useState("");

  // Create RuleSet form
  const [newSlug, setNewSlug] = useState("");
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("ai");
  const [newDesc, setNewDesc] = useState("");

  // Edit RuleSet metadata state
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaName, setMetaName] = useState("");
  const [metaCategory, setMetaCategory] = useState("custom");
  const [metaDesc, setMetaDesc] = useState("");
  const [savingMeta, setSavingMeta] = useState(false);

  // Add Source form
  const [srcName, setSrcName] = useState("");
  const [srcParser, setSrcParser] = useState<ParserType>("clash-yaml");
  const [srcUrl, setSrcUrl] = useState("");
  const [srcInline, setSrcInline] = useState("");

  // Unified source editing state
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editSrcName, setEditSrcName] = useState("");
  const [editSrcParser, setEditSrcParser] = useState<ParserType>("clash-yaml");
  const [editSrcUrl, setEditSrcUrl] = useState("");
  const [editSrcInline, setEditSrcInline] = useState("");
  const [savingSource, setSavingSource] = useState(false);

  // Add Patch form
  const [patchAction, setPatchAction] = useState<"include" | "exclude">("include");
  const [patchType, setPatchType] = useState<RuleType>("DOMAIN-SUFFIX");
  const [patchValue, setPatchValue] = useState("");
  const [patchComment, setPatchComment] = useState("");

  // Full-KV Entry search
  const [entrySearch, setEntrySearch] = useState("");
  const [entriesResult, setEntriesResult] = useState<RuleSetEntriesResponse | null>(null);
  const [searchingEntries, setSearchingEntries] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<RuleSetListItem | null>(null);

  const loadList = useCallback(async () => {
    try {
      const res = await api.rulesets.list();
      setItems(res.items);
      setSelectedId((prev) => {
        if (prev && res.items.some((r) => r.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.loadFailed"));
    }
  }, [notify, t]);

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const res = await api.rulesets.get(id);
        setDetail(res);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : t("rules.loadDetailFailed"));
      }
    },
    [notify, t]
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (!initialRuleSetSlug || items.length === 0) return;
    const target = items.find((r) => r.slug === initialRuleSetSlug);
    if (target) {
      setCategoryFilter("all");
      setListSearch("");
      setSelectedId(target.id);
      if (initialTab) setActiveTab(initialTab);
      onConsumeInitialTarget?.();
    }
  }, [initialRuleSetSlug, initialTab, items, onConsumeInitialTarget]);

  useEffect(() => {
    setEditingMeta(false);
    setEditingSourceId(null);
    setEntrySearch("");
    setEntriesResult(null);
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  const previewUpdatedAt = detail?.compiledPreview?.updatedAt ?? null;
  useEffect(() => {
    if (!selectedId || activeTab !== "preview") return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingEntries(true);
      try {
        const res = await api.rulesets.entries(selectedId, entrySearch, 200);
        if (!cancelled) {
          setEntriesResult(res);
        }
      } catch (err) {
        if (!cancelled) {
          notify("error", err instanceof Error ? err.message : t("rules.searchFailed"));
        }
      } finally {
        if (!cancelled) {
          setSearchingEntries(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedId, activeTab, entrySearch, previewUpdatedAt, notify, t]);

  async function handleCreateRuleSet(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.rulesets.create({
        slug: newSlug.trim(),
        name: newName.trim(),
        category: newCategory,
        description: newDesc.trim(),
      });
      notify("success", t("rules.created", { slug: res.ruleSet.slug }));
      setNewSlug("");
      setNewName("");
      setNewDesc("");
      setShowCreate(false);
      await loadList();
      setSelectedId(res.ruleSet.id);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.createFailed"));
    }
  }

  function startEditMeta() {
    if (!detail) return;
    setMetaName(detail.ruleSet.name);
    setMetaCategory(detail.ruleSet.category);
    setMetaDesc(detail.ruleSet.description);
    setEditingMeta(true);
  }

  async function handleSaveMeta(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSavingMeta(true);
    try {
      await api.rulesets.update(detail.ruleSet.id, {
        name: metaName.trim(),
        category: metaCategory,
        description: metaDesc.trim(),
      });
      setEditingMeta(false);
      notify("success", t("rules.metaUpdated"));
      await Promise.all([loadList(), loadDetail(detail.ruleSet.id)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.updateFailed"));
    } finally {
      setSavingMeta(false);
    }
  }

  async function runDeleteRuleSet(id: string) {
    try {
      await api.rulesets.delete(id);
      notify("success", t("rules.deleted"));
      setSelectedId(null);
      await loadList();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.deleteFailed"));
    }
  }

  async function handleSyncCurrent() {
    if (!selectedId) return;
    setSyncing(true);
    try {
      const res = await api.rulesets.sync(selectedId);
      notify(
        "success",
        t("rules.syncSuccess", { count: res.result.ruleCount, ms: res.result.durationMs })
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.syncFailed"));
    } finally {
      setSyncing(false);
    }
  }

  async function handleAddSource(e: FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await api.rulesets.addSource(selectedId, {
        name: srcName.trim(),
        parserType: srcParser,
        url: srcParser === "inline" ? "" : srcUrl.trim(),
        inlineContent: srcParser === "inline" ? srcInline : "",
      });
      setSrcName("");
      setSrcUrl("");
      setSrcInline("");
      notify(
        "success",
        srcParser === "inline"
          ? t("rules.addedInlineSource")
          : t("rules.addedRemoteSource")
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.addSourceFailed"));
    }
  }

  function startEditSource(src: RuleSourceItem) {
    setEditingSourceId(src.id);
    setEditSrcName(src.name);
    setEditSrcParser(src.parserType);
    setEditSrcUrl(src.url ?? "");
    setEditSrcInline(src.inlineContent);
  }

  async function handleSaveSource(srcId: string, alsoSync: boolean) {
    if (!selectedId) return;
    setSavingSource(true);
    try {
      await api.rulesets.updateSource(selectedId, srcId, {
        name: editSrcName.trim(),
        parserType: editSrcParser,
        url: editSrcParser === "inline" ? "" : editSrcUrl.trim(),
        inlineContent: editSrcParser === "inline" ? editSrcInline : "",
      });
      if (alsoSync && editSrcParser !== "inline") {
        await api.rulesets.sync(selectedId);
        notify("success", t("rules.savedSourceSynced"));
      } else {
        notify(
          "success",
          editSrcParser === "inline"
            ? t("rules.savedInlineSource")
            : t("rules.savedSourcePendingSync")
        );
      }
      setEditingSourceId(null);
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.saveSourceFailed"));
    } finally {
      setSavingSource(false);
    }
  }

  async function handleToggleSource(src: RuleSourceItem) {
    if (!selectedId) return;
    try {
      const res = await api.rulesets.updateSource(selectedId, src.id, {
        enabled: !src.enabled,
      });
      const action = src.enabled ? t("common.disable") : t("common.enable");
      notify(
        "success",
        res.needsSync
          ? t("rules.toggledNeedsSync", { action, name: src.name })
          : t("rules.toggledSynced", { action })
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.toggleSourceFailed"));
    }
  }

  async function handleDeleteSource(sourceId: string) {
    if (!selectedId) return;
    try {
      await api.rulesets.deleteSource(selectedId, sourceId);
      notify("success", t("rules.removedSource"));
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.deleteSourceFailed"));
    }
  }

  async function handleAddPatch(e: FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await api.rulesets.addPatch(selectedId, {
        action: patchAction,
        ruleType: patchType,
        value: patchValue.trim(),
        noResolve: ["IP-CIDR", "IP-CIDR6", "IP-ASN", "GEOIP"].includes(patchType),
        comment: patchComment.trim(),
      });
      setPatchValue("");
      setPatchComment("");
      notify("success", t("rules.patchApplied"));
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.addPatchFailed"));
    }
  }

  async function handleDeletePatch(patchId: string) {
    if (!selectedId) return;
    try {
      await api.rulesets.deletePatch(selectedId, patchId);
      notify("success", t("rules.patchRemoved"));
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("rules.deletePatchFailed"));
    }
  }

  async function copyUrl(url: string, label: string) {
    await navigator.clipboard.writeText(url);
    notify("success", t("rules.copiedUrl", { label }));
  }

  const filteredItems = items.filter((rs) => {
    if (categoryFilter !== "all" && rs.category !== categoryFilter) return false;
    if (listSearch.trim()) {
      const q = listSearch.trim().toLowerCase();
      return rs.name.toLowerCase().includes(q) || rs.slug.toLowerCase().includes(q);
    }
    return true;
  });

  const displayedEntries = entriesResult?.entries ?? detail?.compiledPreview?.entries ?? [];
  const totalCompiledCount = entriesResult?.totalEntries ?? detail?.compiledPreview?.totalEntries ?? 0;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            {t("rules.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("rules.subtitle")}</p>
        </div>
        <Button onClick={() => setShowCreate((v) => !v)} variant={showCreate ? "outline" : "default"}>
          {showCreate ? <X /> : <Plus />}
          {showCreate ? t("rules.collapseForm") : t("rules.newRuleSet")}
        </Button>
      </div>

      {/* Collapsible Create Form */}
      {showCreate && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("rules.createTitle")}</CardTitle>
            <CardDescription>
              {t("rules.createDescBefore")}
              <code className="font-mono">/rules/clash/:slug.yaml</code>,{" "}
              <code className="font-mono">/rules/shadowrocket/:slug.list</code>,{" "}
              <code className="font-mono">/rules/qx/:slug.list</code>
              {t("rules.createDescAnd")}
              <code className="font-mono">/rules/sing-box/:slug.json</code>
              {t("rules.createDescAfter")}
            </CardDescription>
          </CardHeader>
          <CardPanel>
            <form onSubmit={handleCreateRuleSet} className="grid gap-3 md:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="rs-slug" className="block text-xs font-medium text-muted-foreground">
                  {t("rules.slugLabel")}
                </label>
                <Input
                  id="rs-slug"
                  required
                  placeholder={t("rules.slugPlaceholder")}
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="rs-name" className="block text-xs font-medium text-muted-foreground">
                  {t("rules.nameLabel")}
                </label>
                <Input
                  id="rs-name"
                  required
                  placeholder={t("rules.namePlaceholder")}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="rs-cat" className="block text-xs font-medium text-muted-foreground">
                  {t("rules.categoryLabel")}
                </label>
                <Select
                  id="rs-cat"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                >
                  <option value="ai">{t("rules.catAi")}</option>
                  <option value="direct">{t("rules.catDirect")}</option>
                  <option value="proxy">{t("rules.catProxy")}</option>
                  <option value="reject">{t("rules.catReject")}</option>
                  <option value="custom">{t("rules.catCustom")}</option>
                </Select>
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="rs-desc"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    {t("rules.noteLabel")}
                  </label>
                  <Input
                    id="rs-desc"
                    placeholder={t("rules.notePlaceholder")}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                </div>
                <Button type="submit">{t("rules.createBtn")}</Button>
              </div>
            </form>
          </CardPanel>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left List */}
        <div className="min-w-0 lg:col-span-4">
          <Frame>
            <div className="space-y-2 px-2.5 pt-2 pb-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  size="sm"
                  placeholder={t("rules.searchPlaceholder")}
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {CATEGORIES.map((cat) => {
                  const active = categoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={cn(
                        "cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-background/70 text-muted-foreground hover:bg-accent hover:text-foreground"
                      )}
                    >
                      {t(cat.labelKey)}
                    </button>
                  );
                })}
              </div>
            </div>

            <FramePanel className="max-h-[640px] space-y-1 overflow-y-auto p-1.5">
              {filteredItems.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                  {items.length === 0 ? t("rules.emptyAll") : t("rules.emptyFiltered")}
                </div>
              ) : (
                filteredItems.map((rs) => {
                  const active = rs.id === selectedId;
                  return (
                    <button
                      key={rs.id}
                      type="button"
                      onClick={() => setSelectedId(rs.id)}
                      className={cn(
                        "w-full cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors",
                        active
                          ? "border-border bg-accent text-foreground shadow-xs/5"
                          : "border-transparent hover:bg-accent/50"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {rs.name}
                        </span>
                        {renderStatusBadge(rs, t)}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                        <span className="truncate font-mono">{rs.slug}</span>
                        <span className="shrink-0">
                          {t("rules.sourceAndPatchCount", {
                            sources: rs.sourceCount,
                            patches: rs.patchCount,
                          })}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </FramePanel>
          </Frame>
        </div>

        {/* Right Detail */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {!detail ? (
            <Empty className="min-h-72">
              <EmptyMedia>
                <Database className="size-5" />
              </EmptyMedia>
              <EmptyTitle>{t("rules.emptyDetailTitle")}</EmptyTitle>
              <EmptyDescription>{t("rules.emptyDetailDesc")}</EmptyDescription>
            </Empty>
          ) : (
            <>
              {/* Header & Public Endpoints Card */}
              <Card className="min-w-0">
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>{detail.ruleSet.name}</CardTitle>
                    <Badge variant="outline" className="font-mono">
                      {detail.ruleSet.slug}
                    </Badge>
                    <Badge variant="secondary">{detail.ruleSet.category}</Badge>
                    {renderStatusBadge(detail.ruleSet, t)}
                  </div>
                  <CardDescription>{detail.ruleSet.description || t("rules.noDesc")}</CardDescription>
                  <CardAction>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={startEditMeta}>
                        <Pencil />
                        {t("rules.editMeta")}
                      </Button>
                      <Button size="sm" onClick={handleSyncCurrent} disabled={syncing}>
                        <RefreshCw className={syncing ? "animate-spin" : ""} />
                        {syncing ? t("rules.syncing") : t("rules.syncAndCompile")}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive-outline"
                        onClick={() => setDeleteTarget(detail.ruleSet)}
                      >
                        <Trash2 />
                        {t("common.delete")}
                      </Button>
                    </div>
                  </CardAction>
                </CardHeader>

                <CardPanel className="space-y-3">
                  {editingMeta && (
                    <form
                      onSubmit={handleSaveMeta}
                      className="grid gap-2.5 rounded-xl border border-border bg-muted/35 p-3 sm:grid-cols-12"
                    >
                      <div className="space-y-1 sm:col-span-4">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          {t("rules.nameLabel")}
                        </label>
                        <Input
                          required
                          size="sm"
                          value={metaName}
                          onChange={(e) => setMetaName(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-3">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          {t("rules.categoryLabel")}
                        </label>
                        <Select
                          size="sm"
                          value={metaCategory}
                          onChange={(e) => setMetaCategory(e.target.value)}
                        >
                          <option value="ai">{t("rules.catAi")}</option>
                          <option value="direct">{t("rules.catDirect")}</option>
                          <option value="proxy">{t("rules.catProxy")}</option>
                          <option value="reject">{t("rules.catReject")}</option>
                          <option value="custom">{t("rules.catCustom")}</option>
                        </Select>
                      </div>
                      <div className="space-y-1 sm:col-span-5">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          {t("rules.descLabel")}
                        </label>
                        <div className="flex gap-1.5">
                          <Input
                            size="sm"
                            value={metaDesc}
                            onChange={(e) => setMetaDesc(e.target.value)}
                            placeholder={t("rules.notePlaceholder")}
                          />
                          <Button type="submit" size="sm" loading={savingMeta}>
                            {t("common.save")}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingMeta(false)}
                          >
                            {t("common.cancel")}
                          </Button>
                        </div>
                      </div>
                    </form>
                  )}

                  {detail.ruleSet.lastSyncError && (
                    <Alert variant="warning">
                      <AlertCircle />
                      <AlertTitle className="text-xs">{t("rules.lastSyncAlert")}</AlertTitle>
                      <AlertDescription>{detail.ruleSet.lastSyncError}</AlertDescription>
                    </Alert>
                  )}

                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        {
                          client: "clash",
                          label: "Clash / OpenClash YAML",
                          url: `${window.location.origin}/rules/clash/${detail.ruleSet.slug}.yaml`,
                        },
                        {
                          client: "shadowrocket",
                          label: "ShadowRocket / Surge / Loon List",
                          url: `${window.location.origin}/rules/shadowrocket/${detail.ruleSet.slug}.list`,
                        },
                        {
                          client: "quantumultx",
                          label: "Quantumult X List",
                          url: `${window.location.origin}/rules/qx/${detail.ruleSet.slug}.list`,
                        },
                        {
                          client: "singbox",
                          label: "sing-box JSON (Source)",
                          url: `${window.location.origin}/rules/sing-box/${detail.ruleSet.slug}.json`,
                        },
                      ] as const
                    ).map((ep) => (
                      <div
                        key={ep.label}
                        className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <ClientIcon client={ep.client} />
                          <div className="min-w-0">
                            <div className="text-[11px] font-medium text-muted-foreground">
                              {ep.label}
                            </div>
                            <div className="truncate font-mono text-xs text-foreground">{ep.url}</div>
                          </div>
                        </div>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => copyUrl(ep.url, ep.label)}
                          aria-label={t("rules.copyEndpointAria", { label: ep.label })}
                        >
                          <Copy />
                        </Button>
                      </div>
                    ))}
                  </div>
                </CardPanel>
              </Card>

              {/* Tabbed Workspace */}
              <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as RulesPageTab)}>
                <TabsList>
                  <TabsTab value="sources">
                    {t("rules.tabSources")}
                    <Badge size="sm" variant="secondary">
                      {detail.sources.length}
                    </Badge>
                  </TabsTab>
                  <TabsTab value="patches">
                    {t("rules.tabPatches")}
                    <Badge size="sm" variant="secondary">
                      {detail.patches.length}
                    </Badge>
                  </TabsTab>
                  <TabsTab value="preview">
                    {t("rules.tabPreview")}
                    <Badge size="sm" variant="secondary">
                      {totalCompiledCount}
                    </Badge>
                  </TabsTab>
                </TabsList>

                {/* Tab 1: Upstream Sources */}
                <TabsPanel value="sources">
                  <Card>
                    <CardPanel className="space-y-4">
                      {detail.sources.length === 0 ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                          {t("rules.noSources")}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {detail.sources.map((src) => {
                            const isEditing = editingSourceId === src.id;
                            return (
                              <div
                                key={src.id}
                                className={cn(
                                  "rounded-xl border border-border bg-muted/30 p-3 transition-opacity",
                                  !src.enabled && "opacity-65"
                                )}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-medium text-foreground">
                                      {src.name}
                                    </span>
                                    <Badge size="sm" variant="outline" className="font-mono">
                                      {src.parserType}
                                    </Badge>
                                    {!src.enabled && (
                                      <Badge size="sm" variant="secondary">
                                        {t("common.disabled")}
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Button
                                      size="xs"
                                      variant="outline"
                                      onClick={() =>
                                        isEditing ? setEditingSourceId(null) : startEditSource(src)
                                      }
                                    >
                                      <Pencil />
                                      {isEditing ? t("rules.collapse") : t("common.edit")}
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      onClick={() => handleToggleSource(src)}
                                    >
                                      {src.enabled ? t("common.disable") : t("common.enable")}
                                    </Button>
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() => handleDeleteSource(src.id)}
                                      aria-label={t("rules.deleteSourceAria")}
                                      className="text-muted-foreground hover:text-destructive-foreground"
                                    >
                                      <Trash2 />
                                    </Button>
                                  </div>
                                </div>
                                {src.url && !isEditing && (
                                  <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                                    {src.url}
                                  </p>
                                )}
                                {isEditing && (
                                  <div className="mt-3 space-y-2.5 border-t border-border/60 pt-3">
                                    <div className="grid gap-2 sm:grid-cols-2">
                                      <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                          {t("rules.sourceName")}
                                        </label>
                                        <Input
                                          size="sm"
                                          value={editSrcName}
                                          onChange={(e) => setEditSrcName(e.target.value)}
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                          {t("rules.parserType")}
                                        </label>
                                        <Select
                                          size="sm"
                                          value={editSrcParser}
                                          onChange={(e) =>
                                            setEditSrcParser(e.target.value as ParserType)
                                          }
                                        >
                                          {PARSER_TYPES.map((p) => (
                                            <option key={p} value={p}>
                                              {p}
                                            </option>
                                          ))}
                                        </Select>
                                      </div>
                                    </div>

                                    {editSrcParser === "inline" ? (
                                      <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                          {t("rules.inlineRules")}
                                        </label>
                                        <Textarea
                                          rows={6}
                                          value={editSrcInline}
                                          onChange={(e) => setEditSrcInline(e.target.value)}
                                          className="font-mono text-xs"
                                        />
                                      </div>
                                    ) : (
                                      <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                          {t("rules.upstreamUrl")}
                                        </label>
                                        <Input
                                          type="url"
                                          size="sm"
                                          value={editSrcUrl}
                                          onChange={(e) => setEditSrcUrl(e.target.value)}
                                          className="font-mono text-xs"
                                        />
                                      </div>
                                    )}

                                    <div className="flex flex-wrap gap-2">
                                      {editSrcParser === "inline" ? (
                                        <Button
                                          size="xs"
                                          loading={savingSource}
                                          onClick={() => handleSaveSource(src.id, false)}
                                        >
                                          {t("rules.saveAndCompile")}
                                        </Button>
                                      ) : (
                                        <>
                                          <Button
                                            size="xs"
                                            loading={savingSource}
                                            onClick={() => handleSaveSource(src.id, true)}
                                          >
                                            {t("rules.saveAndSync")}
                                          </Button>
                                          <Button
                                            size="xs"
                                            variant="outline"
                                            loading={savingSource}
                                            onClick={() => handleSaveSource(src.id, false)}
                                          >
                                            {t("rules.saveOnly")}
                                          </Button>
                                        </>
                                      )}
                                      <Button
                                        size="xs"
                                        variant="ghost"
                                        onClick={() => setEditingSourceId(null)}
                                      >
                                        {t("common.cancel")}
                                      </Button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <form
                        onSubmit={handleAddSource}
                        className="grid gap-2 border-t border-border pt-4 sm:grid-cols-12"
                      >
                        <Input
                          required
                          size="sm"
                          placeholder={t("rules.sourceNamePlaceholder")}
                          value={srcName}
                          onChange={(e) => setSrcName(e.target.value)}
                          className="sm:col-span-3"
                        />
                        <Select
                          size="sm"
                          value={srcParser}
                          onChange={(e) => setSrcParser(e.target.value as ParserType)}
                          className="sm:col-span-3"
                        >
                          {PARSER_TYPES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </Select>
                        {srcParser === "inline" ? (
                          <Input
                            size="sm"
                            placeholder={t("rules.inlineFirstLinePlaceholder")}
                            value={srcInline}
                            onChange={(e) => setSrcInline(e.target.value)}
                            className="font-mono sm:col-span-4"
                          />
                        ) : (
                          <Input
                            required
                            size="sm"
                            type="url"
                            placeholder="https://cdn.jsdelivr.net/..."
                            value={srcUrl}
                            onChange={(e) => setSrcUrl(e.target.value)}
                            className="font-mono sm:col-span-4"
                          />
                        )}
                        <Button type="submit" size="sm" variant="secondary" className="sm:col-span-2">
                          <Plus />
                          {t("rules.addSourceBtn")}
                        </Button>
                      </form>
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 2: Patches */}
                <TabsPanel value="patches">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">{t("rules.patchesTitle")}</CardTitle>
                      <CardDescription>{t("rules.patchesDesc")}</CardDescription>
                    </CardHeader>
                    <CardPanel className="space-y-4">
                      {detail.patches.length === 0 ? (
                        <p className="py-3 text-center text-xs text-muted-foreground">
                          {t("rules.noPatches")}
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {detail.patches.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant={p.action === "include" ? "success" : "error"}>
                                  {p.action === "include" ? (
                                    <>
                                      <ShieldPlus /> {t("rules.patchInclude")}
                                    </>
                                  ) : (
                                    <>
                                      <ShieldMinus /> {t("rules.patchExclude")}
                                    </>
                                  )}
                                </Badge>
                                <span className="font-mono text-foreground">
                                  {p.ruleType},{p.value}
                                </span>
                                {p.comment && (
                                  <span className="text-muted-foreground"># {p.comment}</span>
                                )}
                              </div>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                onClick={() => handleDeletePatch(p.id)}
                                aria-label={t("rules.deletePatchAria")}
                                className="text-muted-foreground hover:text-destructive-foreground"
                              >
                                <Trash2 />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={handleAddPatch}
                        className="grid gap-2 border-t border-border pt-4 sm:grid-cols-12"
                      >
                        <Select
                          size="sm"
                          value={patchAction}
                          onChange={(e) => setPatchAction(e.target.value as "include" | "exclude")}
                          className="sm:col-span-2"
                        >
                          <option value="include">{t("rules.patchInclude")}</option>
                          <option value="exclude">{t("rules.patchExclude")}</option>
                        </Select>
                        <Select
                          size="sm"
                          value={patchType}
                          onChange={(e) => setPatchType(e.target.value as RuleType)}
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
                          placeholder={t("rules.patchValuePlaceholder")}
                          value={patchValue}
                          onChange={(e) => setPatchValue(e.target.value)}
                          className="font-mono sm:col-span-3"
                        />
                        <Input
                          size="sm"
                          placeholder={t("rules.patchCommentPlaceholder")}
                          value={patchComment}
                          onChange={(e) => setPatchComment(e.target.value)}
                          className="sm:col-span-2"
                        />
                        <Button type="submit" size="sm" className="sm:col-span-2">
                          {t("rules.applyPatch")}
                        </Button>
                      </form>
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 3: Full-KV Compiled Preview & Search */}
                <TabsPanel value="preview">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">{t("rules.previewTitle")}</CardTitle>
                      <CardDescription>
                        {entriesResult?.compiled
                          ? entrySearch.trim()
                            ? `${t("rules.previewDescMatched", {
                                total: entriesResult.totalEntries.toLocaleString(),
                                matched: entriesResult.matchedEntries.toLocaleString(),
                              })}${
                                entriesResult.matchedEntries > displayedEntries.length
                                  ? t("rules.previewDescMatchedTruncated", {
                                      shown: displayedEntries.length,
                                    })
                                  : ""
                              }`
                            : t("rules.previewDescAll", {
                                total: entriesResult.totalEntries.toLocaleString(),
                                shown: displayedEntries.length,
                              })
                          : detail.compiledPreview
                            ? t("rules.previewDescFallback", {
                                total: detail.compiledPreview.totalEntries.toLocaleString(),
                              })
                            : t("rules.previewDescUnsynced")}
                      </CardDescription>
                      <CardAction className="w-full sm:w-auto">
                        <div className="relative w-full sm:w-60">
                          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            type="search"
                            size="sm"
                            placeholder={t("rules.searchEntriesPlaceholder")}
                            value={entrySearch}
                            onChange={(e) => setEntrySearch(e.target.value)}
                            className="pl-8"
                          />
                        </div>
                      </CardAction>
                    </CardHeader>

                    <CardPanel>
                      {detail.compiledPreview || entriesResult?.compiled ? (
                        <div className="max-h-80 overflow-y-auto rounded-lg border border-border bg-muted/35 p-2 font-mono text-xs">
                          {searchingEntries ? (
                            <p className="p-4 text-center text-muted-foreground">
                              {t("rules.searchingEntries")}
                            </p>
                          ) : displayedEntries.length === 0 ? (
                            <p className="p-4 text-center text-muted-foreground">
                              {t("rules.noMatchingEntries", {
                                total: totalCompiledCount.toLocaleString(),
                              })}
                            </p>
                          ) : (
                            displayedEntries.map((entry, idx) => (
                              <div
                                key={`${entry.type}-${entry.value}-${idx}`}
                                className="flex items-center justify-between gap-2 border-b border-border/50 px-2 py-1 text-foreground last:border-0"
                              >
                                <span className="min-w-0 truncate">
                                  <span className="font-semibold text-info-foreground">
                                    {entry.type}
                                  </span>
                                  ,{entry.value}
                                  {entry.noResolve ? (
                                    <span className="text-muted-foreground">,no-resolve</span>
                                  ) : null}
                                </span>
                                <div className="flex shrink-0 items-center gap-2">
                                  {entry.source && (
                                    <span className="text-[10px] text-muted-foreground">
                                      {entry.source}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    title={t("rules.quickExcludeTitle")}
                                    onClick={() => {
                                      setPatchAction("exclude");
                                      setPatchType(entry.type);
                                      setPatchValue(entry.value);
                                      setActiveTab("patches");
                                    }}
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive-foreground"
                                  >
                                    <ShieldMinus className="size-3" />
                                    {t("rules.excludeAction")}
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      ) : (
                        <Empty className="py-8">
                          <EmptyDescription>{t("rules.syncPromptEmpty")}</EmptyDescription>
                        </Empty>
                      )}
                    </CardPanel>
                  </Card>
                </TabsPanel>
              </Tabs>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("rules.deleteTitle")}
        description={t("rules.deleteDesc", {
          name: deleteTarget?.name ?? "",
          slug: deleteTarget?.slug ?? "",
        })}
        cancelLabel={t("common.cancel")}
        confirmLabel={t("rules.deleteConfirm")}
        variant="destructive"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const id = deleteTarget?.id;
          setDeleteTarget(null);
          if (id) await runDeleteRuleSet(id);
        }}
      />
    </div>
  );
}
