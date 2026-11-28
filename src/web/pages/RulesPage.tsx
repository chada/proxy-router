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

const CATEGORIES = [
  { id: "all", label: "全部" },
  { id: "ai", label: "AI" },
  { id: "direct", label: "直连" },
  { id: "proxy", label: "代理" },
  { id: "reject", label: "拦截" },
  { id: "custom", label: "自定义" },
] as const;

function renderStatusBadge(rs: RuleSetListItem) {
  if (rs.lastSyncStatus === "pending") {
    return (
      <Badge size="sm" variant="secondary">
        未同步
      </Badge>
    );
  }
  if (rs.lastSyncStatus === "error") {
    return (
      <Badge size="sm" variant="error">
        同步失败
      </Badge>
    );
  }
  if (rs.lastSyncStatus === "partial") {
    return (
      <Badge size="sm" variant="warning">
        部分 · {rs.ruleCount} 条
      </Badge>
    );
  }
  if (rs.ruleCount === 0) {
    return (
      <Badge size="sm" variant="outline">
        0 条 (空)
      </Badge>
    );
  }
  return (
    <Badge size="sm" variant="success">
      {rs.ruleCount} 条
    </Badge>
  );
}

export function RulesPage({
  notify,
  initialRuleSetSlug,
  initialTab,
  onConsumeInitialTarget,
}: RulesPageProps) {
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
      notify("error", err instanceof Error ? err.message : "加载规则集失败");
    }
  }, [notify]);

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const res = await api.rulesets.get(id);
        setDetail(res);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : "加载规则集详情失败");
      }
    },
    [notify]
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
          notify("error", err instanceof Error ? err.message : "检索规则条目失败");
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
  }, [selectedId, activeTab, entrySearch, previewUpdatedAt, notify]);

  async function handleCreateRuleSet(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await api.rulesets.create({
        slug: newSlug.trim(),
        name: newName.trim(),
        category: newCategory,
        description: newDesc.trim(),
      });
      notify("success", `已创建规则集 ${res.ruleSet.slug}`);
      setNewSlug("");
      setNewName("");
      setNewDesc("");
      setShowCreate(false);
      await loadList();
      setSelectedId(res.ruleSet.id);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "创建失败");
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
      notify("success", "规则集信息已更新");
      await Promise.all([loadList(), loadDetail(detail.ruleSet.id)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "更新失败");
    } finally {
      setSavingMeta(false);
    }
  }

  async function runDeleteRuleSet(id: string) {
    try {
      await api.rulesets.delete(id);
      notify("success", "规则集已删除");
      setSelectedId(null);
      await loadList();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "删除失败");
    }
  }

  async function handleSyncCurrent() {
    if (!selectedId) return;
    setSyncing(true);
    try {
      const res = await api.rulesets.sync(selectedId);
      notify(
        "success",
        `同步完成：${res.result.ruleCount} 条规则 (${res.result.durationMs}ms)`
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "同步失败");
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
          ? "已添加内联规则源并编译"
          : "已添加远程规则源，请点击右上角「同步并编译」拉取规则"
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "添加来源失败");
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
        notify("success", "已保存规则源并同步编译");
      } else {
        notify(
          "success",
          editSrcParser === "inline"
            ? "已保存内联规则并重新编译"
            : "已更新规则源（点击「同步并编译」生效）"
        );
      }
      setEditingSourceId(null);
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "保存来源失败");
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
      notify(
        "success",
        res.needsSync
          ? `已${src.enabled ? "停用" : "启用"}「${src.name}」，点击「同步并编译」更新缓存`
          : `已${src.enabled ? "停用" : "启用"}并重新编译`
      );
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "切换来源状态失败");
    }
  }

  async function handleDeleteSource(sourceId: string) {
    if (!selectedId) return;
    try {
      await api.rulesets.deleteSource(selectedId, sourceId);
      notify("success", "已移除来源");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "删除来源失败");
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
      notify("success", "补丁已生效并更新 KV 缓存");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "添加补丁失败");
    }
  }

  async function handleDeletePatch(patchId: string) {
    if (!selectedId) return;
    try {
      await api.rulesets.deletePatch(selectedId, patchId);
      notify("success", "补丁已移除并重新编译");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "移除补丁失败");
    }
  }

  async function copyUrl(url: string, label: string) {
    await navigator.clipboard.writeText(url);
    notify("success", `已复制 ${label} 地址`);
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
            规则集中心
          </h1>
          <p className="text-sm text-muted-foreground">
            聚合上游规则源、通过 Patch 精准增删防误杀，自动对外提供 Clash YAML、ShadowRocket / Surge / Loon / QuanX List 与 sing-box JSON
          </p>
        </div>
        <Button onClick={() => setShowCreate((v) => !v)} variant={showCreate ? "outline" : "default"}>
          {showCreate ? <X /> : <Plus />}
          {showCreate ? "收起表单" : "新建规则集"}
        </Button>
      </div>

      {/* Collapsible Create Form */}
      {showCreate && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">新建规则集</CardTitle>
            <CardDescription>
              创建后会生成独立的 <code className="font-mono">/rules/clash/:slug.yaml</code>、
              <code className="font-mono">/rules/shadowrocket/:slug.list</code>、
              <code className="font-mono">/rules/qx/:slug.list</code> 与{" "}
              <code className="font-mono">/rules/sing-box/:slug.json</code> 等多端分发地址
            </CardDescription>
          </CardHeader>
          <CardPanel>
            <form onSubmit={handleCreateRuleSet} className="grid gap-3 md:grid-cols-4">
              <div className="space-y-1">
                <label htmlFor="rs-slug" className="block text-xs font-medium text-muted-foreground">
                  Slug（URL 标识）
                </label>
                <Input
                  id="rs-slug"
                  required
                  placeholder="如 ai-cursor"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="rs-name" className="block text-xs font-medium text-muted-foreground">
                  名称
                </label>
                <Input
                  id="rs-name"
                  required
                  placeholder="如 Cursor IDE"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="rs-cat" className="block text-xs font-medium text-muted-foreground">
                  分类
                </label>
                <Select
                  id="rs-cat"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                >
                  <option value="ai">ai (AI 服务)</option>
                  <option value="direct">direct (直连)</option>
                  <option value="proxy">proxy (代理)</option>
                  <option value="reject">reject (拦截)</option>
                  <option value="custom">custom (自定义)</option>
                </Select>
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <label
                    htmlFor="rs-desc"
                    className="block text-xs font-medium text-muted-foreground"
                  >
                    备注
                  </label>
                  <Input
                    id="rs-desc"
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
            <div className="space-y-2 px-2.5 pt-2 pb-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  size="sm"
                  placeholder="搜索规则集名称或 slug..."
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
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <FramePanel className="max-h-[640px] space-y-1 overflow-y-auto p-1.5">
              {filteredItems.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-muted-foreground">
                  {items.length === 0
                    ? "暂无规则集，可前往总览页一键导入预设或点击右上角新建。"
                    : "没有匹配当前筛选条件的规则集"}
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
                        {renderStatusBadge(rs)}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                        <span className="truncate font-mono">{rs.slug}</span>
                        <span className="shrink-0">
                          {rs.sourceCount} 源 · {rs.patchCount} 补丁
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
              <EmptyTitle>未选择规则集</EmptyTitle>
              <EmptyDescription>请从规则集列表中选择一个规则集进行管理与预览。</EmptyDescription>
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
                    {renderStatusBadge(detail.ruleSet)}
                  </div>
                  <CardDescription>{detail.ruleSet.description || "无描述"}</CardDescription>
                  <CardAction>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={startEditMeta}>
                        <Pencil />
                        编辑信息
                      </Button>
                      <Button size="sm" onClick={handleSyncCurrent} disabled={syncing}>
                        <RefreshCw className={syncing ? "animate-spin" : ""} />
                        {syncing ? "同步中..." : "同步并编译"}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive-outline"
                        onClick={() => setDeleteTarget(detail.ruleSet)}
                      >
                        <Trash2 />
                        删除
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
                          名称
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
                          分类
                        </label>
                        <Select
                          size="sm"
                          value={metaCategory}
                          onChange={(e) => setMetaCategory(e.target.value)}
                        >
                          <option value="ai">ai (AI 服务)</option>
                          <option value="direct">direct (直连)</option>
                          <option value="proxy">proxy (代理)</option>
                          <option value="reject">reject (拦截)</option>
                          <option value="custom">custom (自定义)</option>
                        </Select>
                      </div>
                      <div className="space-y-1 sm:col-span-5">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          描述
                        </label>
                        <div className="flex gap-1.5">
                          <Input
                            size="sm"
                            value={metaDesc}
                            onChange={(e) => setMetaDesc(e.target.value)}
                            placeholder="可选备注"
                          />
                          <Button type="submit" size="sm" loading={savingMeta}>
                            保存
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingMeta(false)}
                          >
                            取消
                          </Button>
                        </div>
                      </div>
                    </form>
                  )}

                  {detail.ruleSet.lastSyncError && (
                    <Alert variant="warning">
                      <AlertCircle />
                      <AlertTitle className="text-xs">最近同步提示</AlertTitle>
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
                          aria-label={`复制 ${ep.label} 地址`}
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
                    上游规则源
                    <Badge size="sm" variant="secondary">
                      {detail.sources.length}
                    </Badge>
                  </TabsTab>
                  <TabsTab value="patches">
                    精准补丁 Patch
                    <Badge size="sm" variant="secondary">
                      {detail.patches.length}
                    </Badge>
                  </TabsTab>
                  <TabsTab value="preview">
                    编译预览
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
                          尚未配置上游规则源，可在下方添加一个远程规则链接或内联规则文本。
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
                                        已停用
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
                                      {isEditing ? "收起" : "编辑"}
                                    </Button>
                                    <Button
                                      size="xs"
                                      variant="ghost"
                                      onClick={() => handleToggleSource(src)}
                                    >
                                      {src.enabled ? "停用" : "启用"}
                                    </Button>
                                    <Button
                                      size="icon-xs"
                                      variant="ghost"
                                      onClick={() => handleDeleteSource(src.id)}
                                      aria-label="删除来源"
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
                                          来源名称
                                        </label>
                                        <Input
                                          size="sm"
                                          value={editSrcName}
                                          onChange={(e) => setEditSrcName(e.target.value)}
                                        />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="block text-[11px] font-medium text-muted-foreground">
                                          解析器类型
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
                                          内联规则文本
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
                                          上游规则 URL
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
                                          保存并编译
                                        </Button>
                                      ) : (
                                        <>
                                          <Button
                                            size="xs"
                                            loading={savingSource}
                                            onClick={() => handleSaveSource(src.id, true)}
                                          >
                                            保存并同步
                                          </Button>
                                          <Button
                                            size="xs"
                                            variant="outline"
                                            loading={savingSource}
                                            onClick={() => handleSaveSource(src.id, false)}
                                          >
                                            仅保存
                                          </Button>
                                        </>
                                      )}
                                      <Button
                                        size="xs"
                                        variant="ghost"
                                        onClick={() => setEditingSourceId(null)}
                                      >
                                        取消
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
                          placeholder="来源名称"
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
                            placeholder="首行规则，如 DOMAIN-SUFFIX,example.com"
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
                          添加源
                        </Button>
                      </form>
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 2: Patches */}
                <TabsPanel value="patches">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">精准补丁 (Include / Exclude)</CardTitle>
                      <CardDescription>
                        参考 VPSDance/ai-proxy-rules 的 patch 机制：对上游结果追加遗漏项或剔除误杀域名/ASN
                      </CardDescription>
                    </CardHeader>
                    <CardPanel className="space-y-4">
                      {detail.patches.length === 0 ? (
                        <p className="py-3 text-center text-xs text-muted-foreground">
                          当前没有补丁项，可在下方追加或剔除指定规则。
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
                                      <ShieldPlus /> 追加
                                    </>
                                  ) : (
                                    <>
                                      <ShieldMinus /> 剔除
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
                                aria-label="删除补丁"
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
                          <option value="include">追加</option>
                          <option value="exclude">剔除</option>
                        </Select>
                        <Select
                          size="sm"
                          value={patchType}
                          onChange={(e) => setPatchType(e.target.value as RuleType)}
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
                          placeholder="域名 / CIDR / ASN"
                          value={patchValue}
                          onChange={(e) => setPatchValue(e.target.value)}
                          className="font-mono sm:col-span-3"
                        />
                        <Input
                          size="sm"
                          placeholder="备注（可选）"
                          value={patchComment}
                          onChange={(e) => setPatchComment(e.target.value)}
                          className="sm:col-span-2"
                        />
                        <Button type="submit" size="sm" className="sm:col-span-2">
                          应用补丁
                        </Button>
                      </form>
                    </CardPanel>
                  </Card>
                </TabsPanel>

                {/* Tab 3: Full-KV Compiled Preview & Search */}
                <TabsPanel value="preview">
                  <Card>
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm">已编译规则全量检索与预览</CardTitle>
                      <CardDescription>
                        {entriesResult?.compiled
                          ? entrySearch.trim()
                            ? `在 KV 全量 ${entriesResult.totalEntries.toLocaleString()} 条规则中匹配 ${entriesResult.matchedEntries.toLocaleString()} 条${entriesResult.matchedEntries > displayedEntries.length ? `（展示前 ${displayedEntries.length} 条）` : ""}`
                            : `KV 缓存共 ${entriesResult.totalEntries.toLocaleString()} 条规则，此处展示前 ${displayedEntries.length} 条（支持全量关键词搜索）`
                          : detail.compiledPreview
                            ? `KV 缓存共 ${detail.compiledPreview.totalEntries} 条规则，此处展示前 200 条`
                            : "尚未同步，点击右上角「同步并编译」拉取上游规则并写入 KV 缓存"}
                      </CardDescription>
                      <CardAction className="w-full sm:w-auto">
                        <div className="relative w-full sm:w-60">
                          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            type="search"
                            size="sm"
                            placeholder="全量检索域名 / 类型..."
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
                            <p className="p-4 text-center text-muted-foreground">正在检索全量规则...</p>
                          ) : displayedEntries.length === 0 ? (
                            <p className="p-4 text-center text-muted-foreground">
                              在全部 {totalCompiledCount.toLocaleString()} 条规则中未找到匹配项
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
                                    title="快捷添加剔除补丁"
                                    onClick={() => {
                                      setPatchAction("exclude");
                                      setPatchType(entry.type);
                                      setPatchValue(entry.value);
                                      setActiveTab("patches");
                                    }}
                                    className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive-foreground"
                                  >
                                    <ShieldMinus className="size-3" />
                                    剔除
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      ) : (
                        <Empty className="py-8">
                          <EmptyDescription>
                            点击右上角「同步并编译」拉取上游规则并写入 KV 缓存。
                          </EmptyDescription>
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
        title="删除规则集？"
        description={`确认删除规则集「${deleteTarget?.name ?? ""} (${deleteTarget?.slug ?? ""})」及其所有规则源与补丁吗？`}
        cancelLabel="取消"
        confirmLabel="确认删除"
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
