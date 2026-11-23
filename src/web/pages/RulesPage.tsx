import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Copy,
  Database,
  Plus,
  RefreshCw,
  Search,
  ShieldMinus,
  ShieldPlus,
  Trash2,
} from "lucide-react";
import { PARSER_TYPES, RULE_TYPES, type ParserType, type RuleType } from "@shared/types";
import { api, type RuleSetDetail, type RuleSetListItem } from "@web/lib/api";
import { Badge } from "@web/components/Badge";

interface RulesPageProps {
  notify: (type: "success" | "error", text: string) => void;
}

export function RulesPage({ notify }: RulesPageProps) {
  const [items, setItems] = useState<RuleSetListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RuleSetDetail | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  // Create RuleSet form
  const [newSlug, setNewSlug] = useState("");
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("ai");
  const [newDesc, setNewDesc] = useState("");

  // Add Source form
  const [srcName, setSrcName] = useState("");
  const [srcParser, setSrcParser] = useState<ParserType>("clash-yaml");
  const [srcUrl, setSrcUrl] = useState("");
  const [srcInline, setSrcInline] = useState("");

  // Inline source editing
  const [editingInlineId, setEditingInlineId] = useState<string | null>(null);
  const [editingInlineText, setEditingInlineText] = useState("");

  // Add Patch form
  const [patchAction, setPatchAction] = useState<"include" | "exclude">("include");
  const [patchType, setPatchType] = useState<RuleType>("DOMAIN-SUFFIX");
  const [patchValue, setPatchValue] = useState("");
  const [patchComment, setPatchComment] = useState("");

  // Entry preview filter
  const [entrySearch, setEntrySearch] = useState("");

  const loadList = useCallback(async () => {
    try {
      const res = await api.rulesets.list();
      setItems(res.items);
      if (!selectedId && res.items.length > 0) {
        setSelectedId(res.items[0].id);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "加载规则集失败");
    }
  }, [notify, selectedId]);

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
    if (selectedId) {
      void loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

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

  async function handleDeleteRuleSet(id: string) {
    if (!confirm("确认删除此规则集及其所有来源和补丁吗？")) return;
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
      notify("success", "已添加规则源");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "添加来源失败");
    }
  }

  async function handleSaveInline(sourceId: string) {
    if (!selectedId) return;
    try {
      await api.rulesets.updateSource(selectedId, sourceId, {
        inlineContent: editingInlineText,
      });
      setEditingInlineId(null);
      notify("success", "已保存内联规则并重新编译");
      await Promise.all([loadList(), loadDetail(selectedId)]);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "保存失败");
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

  const filteredEntries =
    detail?.compiledPreview?.entries.filter((e) => {
      if (!entrySearch.trim()) return true;
      const q = entrySearch.trim().toLowerCase();
      return e.value.toLowerCase().includes(q) || e.type.toLowerCase().includes(q);
    }) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">规则集中心 (Rule Hub)</h2>
          <p className="text-sm text-slate-400">
            聚合上游规则源、通过 Patch 精准增删防误杀，自动对外提供 Clash YAML 与 Shadowrocket List
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          <Plus className="h-4 w-4" />
          新建规则集
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateRuleSet}
          className="grid gap-3 rounded-xl border border-indigo-500/40 bg-slate-900 p-4 md:grid-cols-4"
        >
          <div>
            <label htmlFor="rs-slug" className="mb-1 block text-xs text-slate-400">
              Slug（URL 标识）
            </label>
            <input
              id="rs-slug"
              required
              placeholder="如 ai-cursor"
              value={newSlug}
              onChange={(e) => setNewSlug(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rs-name" className="mb-1 block text-xs text-slate-400">
              名称
            </label>
            <input
              id="rs-name"
              required
              placeholder="如 Cursor IDE"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rs-cat" className="mb-1 block text-xs text-slate-400">
              分类
            </label>
            <select
              id="rs-cat"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100"
            >
              <option value="ai">ai (AI 服务)</option>
              <option value="direct">direct (直连)</option>
              <option value="proxy">proxy (代理)</option>
              <option value="reject">reject (拦截)</option>
              <option value="custom">custom (自定义)</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="rs-desc" className="mb-1 block text-xs text-slate-400">
                备注
              </label>
              <input
                id="rs-desc"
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
        <div className="space-y-2 lg:col-span-4">
          {items.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center text-sm text-slate-400">
              暂无规则集，可前往总览页一键导入预设或点击右上角新建。
            </div>
          ) : (
            items.map((rs) => {
              const active = rs.id === selectedId;
              return (
                <button
                  key={rs.id}
                  type="button"
                  onClick={() => setSelectedId(rs.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    active
                      ? "border-indigo-500/60 bg-indigo-500/10"
                      : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-100">{rs.name}</span>
                    <Badge
                      variant={
                        rs.lastSyncStatus === "ok"
                          ? "success"
                          : rs.lastSyncStatus === "partial"
                            ? "warning"
                            : rs.lastSyncStatus === "error"
                              ? "danger"
                              : "neutral"
                      }
                    >
                      {rs.ruleCount} 条
                    </Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
                    <span className="font-mono">{rs.slug}</span>
                    <span>
                      {rs.sourceCount} 源 · {rs.patchCount} 补丁
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail */}
        <div className="space-y-4 lg:col-span-8">
          {!detail ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 text-sm text-slate-500">
              <Database className="mr-2 h-4 w-4" />
              请从左侧选择一个规则集进行管理
            </div>
          ) : (
            <>
              {/* Header & Public URLs */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold text-slate-50">
                        {detail.ruleSet.name}
                      </h3>
                      <Badge variant="indigo">{detail.ruleSet.slug}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {detail.ruleSet.description || "无描述"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncCurrent}
                      disabled={syncing}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                      {syncing ? "同步中..." : "同步并编译"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRuleSet(detail.ruleSet.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  </div>
                </div>

                {/* Standalone RuleSet Endpoints */}
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {[
                    {
                      label: "Clash YAML",
                      url: `${window.location.origin}/rules/clash/${detail.ruleSet.slug}.yaml`,
                    },
                    {
                      label: "Shadowrocket List",
                      url: `${window.location.origin}/rules/shadowrocket/${detail.ruleSet.slug}.list`,
                    },
                  ].map((ep) => (
                    <div
                      key={ep.label}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-medium text-slate-400">{ep.label}</div>
                        <div className="truncate font-mono text-xs text-slate-200">{ep.url}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyUrl(ep.url, ep.label)}
                        aria-label={`复制 ${ep.label} 地址`}
                        className="shrink-0 rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Upstream Sources */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <h4 className="text-sm font-semibold text-slate-200">
                  上游规则源 ({detail.sources.length})
                </h4>

                <div className="space-y-2">
                  {detail.sources.map((src) => (
                    <div
                      key={src.id}
                      className="rounded-lg border border-slate-800 bg-slate-950/80 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-100">{src.name}</span>
                          <Badge variant="neutral">{src.parserType}</Badge>
                        </div>
                        <div className="flex items-center gap-2">
                          {src.parserType === "inline" && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingInlineId(src.id);
                                setEditingInlineText(src.inlineContent);
                              }}
                              className="text-xs text-indigo-400 hover:text-indigo-300"
                            >
                              编辑规则文本
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteSource(src.id)}
                            className="text-slate-500 hover:text-rose-400"
                            aria-label="删除来源"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {src.url && (
                        <p className="mt-1 truncate font-mono text-xs text-slate-400">{src.url}</p>
                      )}
                      {src.parserType === "inline" && editingInlineId === src.id && (
                        <div className="mt-2 space-y-2">
                          <textarea
                            rows={6}
                            value={editingInlineText}
                            onChange={(e) => setEditingInlineText(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 font-mono text-xs text-slate-100"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveInline(src.id)}
                              className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                            >
                              保存并编译
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingInlineId(null)}
                              className="rounded-md bg-slate-800 px-3 py-1 text-xs text-slate-300"
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleAddSource}
                  className="grid gap-2 border-t border-slate-800 pt-3 sm:grid-cols-12"
                >
                  <input
                    required
                    placeholder="来源名称"
                    value={srcName}
                    onChange={(e) => setSrcName(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 sm:col-span-3"
                  />
                  <select
                    value={srcParser}
                    onChange={(e) => setSrcParser(e.target.value as ParserType)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 sm:col-span-3"
                  >
                    {PARSER_TYPES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  {srcParser === "inline" ? (
                    <input
                      placeholder="首行规则，如 DOMAIN-SUFFIX,example.com"
                      value={srcInline}
                      onChange={(e) => setSrcInline(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 sm:col-span-4"
                    />
                  ) : (
                    <input
                      required
                      type="url"
                      placeholder="https://cdn.jsdelivr.net/..."
                      value={srcUrl}
                      onChange={(e) => setSrcUrl(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 sm:col-span-4"
                    />
                  )}
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 sm:col-span-2"
                  >
                    + 添加源
                  </button>
                </form>
              </div>

              {/* Patches (Include / Exclude) */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-200">
                    精准补丁 Patch ({detail.patches.length})
                  </h4>
                  <p className="text-xs text-slate-400">
                    参考 VPSDance/ai-proxy-rules 的 patch 机制：对上游结果追加遗漏项或剔除误杀域名/ASN
                  </p>
                </div>

                {detail.patches.length > 0 && (
                  <div className="space-y-1.5">
                    {detail.patches.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={p.action === "include" ? "success" : "danger"}>
                            {p.action === "include" ? (
                              <span className="inline-flex items-center gap-1">
                                <ShieldPlus className="h-3 w-3" /> 追加
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <ShieldMinus className="h-3 w-3" /> 剔除
                              </span>
                            )}
                          </Badge>
                          <span className="font-mono text-slate-200">
                            {p.ruleType},{p.value}
                          </span>
                          {p.comment && <span className="text-slate-500"># {p.comment}</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeletePatch(p.id)}
                          aria-label="删除补丁"
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleAddPatch}
                  className="grid gap-2 border-t border-slate-800 pt-3 sm:grid-cols-12"
                >
                  <select
                    value={patchAction}
                    onChange={(e) => setPatchAction(e.target.value as "include" | "exclude")}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100 sm:col-span-2"
                  >
                    <option value="include">追加 (include)</option>
                    <option value="exclude">剔除 (exclude)</option>
                  </select>
                  <select
                    value={patchType}
                    onChange={(e) => setPatchType(e.target.value as RuleType)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-slate-100 sm:col-span-3"
                  >
                    {RULE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="域名 / CIDR / ASN"
                    value={patchValue}
                    onChange={(e) => setPatchValue(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 sm:col-span-3"
                  />
                  <input
                    placeholder="备注（可选）"
                    value={patchComment}
                    onChange={(e) => setPatchComment(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 sm:col-span-2"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 sm:col-span-2"
                  >
                    应用补丁
                  </button>
                </form>
              </div>

              {/* Compiled Rules Preview */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-200">
                    已编译规则预览（KV 缓存
                    {detail.compiledPreview
                      ? `：共 ${detail.compiledPreview.totalEntries} 条，展示前 200 条`
                      : "：尚未同步"}
                    ）
                  </h4>
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      placeholder="筛选规则..."
                      value={entrySearch}
                      onChange={(e) => setEntrySearch(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 py-1 pr-3 pl-8 text-xs text-slate-100"
                    />
                  </div>
                </div>

                {detail.compiledPreview ? (
                  <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-xs">
                    {filteredEntries.length === 0 ? (
                      <p className="p-3 text-center text-slate-500">无匹配规则条目</p>
                    ) : (
                      filteredEntries.map((entry, idx) => (
                        <div
                          key={`${entry.type}-${entry.value}-${idx}`}
                          className="flex items-center justify-between border-b border-slate-900 px-2 py-1 text-slate-300 last:border-0"
                        >
                          <span>
                            <span className="text-indigo-400">{entry.type}</span>,{entry.value}
                            {entry.noResolve ? (
                              <span className="text-slate-500">,no-resolve</span>
                            ) : null}
                          </span>
                          {entry.source && (
                            <span className="text-[10px] text-slate-500">{entry.source}</span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    点击右上角「同步并编译」拉取上游规则并写入 KV 缓存。
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
