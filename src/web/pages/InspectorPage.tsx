import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Download, Play, RefreshCw, SearchCheck } from "lucide-react";
import type { RuleMatchResult, TargetClient } from "@shared/types";
import { api, type ProfileItem } from "@web/lib/api";
import { Badge } from "@web/components/Badge";

interface InspectorPageProps {
  initialProfileId: string | null;
  notify: (type: "success" | "error", text: string) => void;
}

const SAMPLE_QUERIES = [
  "api.openai.com",
  "claude.ai",
  "gemini.google.com",
  "api.deepseek.com",
  "192.168.1.1",
];

export function InspectorPage({ initialProfileId, notify }: InspectorPageProps) {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialProfileId ?? "");
  const [formatOverride, setFormatOverride] = useState<
    TargetClient | "shadowrocket-nodes" | "auto"
  >("auto");
  const [previewText, setPreviewText] = useState("");
  const [previewFilename, setPreviewFilename] = useState("config.yaml");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  // Rule Hit Debugger
  const [testQuery, setTestQuery] = useState("api.openai.com");
  const [testing, setTesting] = useState(false);
  const [matchResult, setMatchResult] = useState<RuleMatchResult | null>(null);

  useEffect(() => {
    api.profiles
      .list()
      .then((res) => {
        setProfiles(res.items);
        if (initialProfileId && res.items.some((p) => p.id === initialProfileId)) {
          setSelectedId(initialProfileId);
        } else if (!selectedId && res.items.length > 0) {
          setSelectedId(res.items[0].id);
        }
      })
      .catch((err) => notify("error", err instanceof Error ? err.message : "加载方案失败"));
  }, [initialProfileId, notify, selectedId]);

  const loadPreview = useCallback(async () => {
    if (!selectedId) return;
    setLoadingPreview(true);
    try {
      const res = await api.profiles.preview(
        selectedId,
        formatOverride === "auto" ? undefined : formatOverride
      );
      setPreviewText(res.content);
      setPreviewFilename(res.filename);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "生成预览失败");
    } finally {
      setLoadingPreview(false);
    }
  }, [selectedId, formatOverride, notify]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  async function runMatchTest(queryValue: string) {
    if (!selectedId || !queryValue.trim()) return;
    setTesting(true);
    try {
      const res = await api.profiles.testMatch(selectedId, queryValue.trim());
      setMatchResult(res.result);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "命中测试失败");
    } finally {
      setTesting(false);
    }
  }

  function handleMatchSubmit(e: FormEvent) {
    e.preventDefault();
    void runMatchTest(testQuery);
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(previewText);
    setCopied(true);
    notify("success", "已复制配置全文");
    setTimeout(() => setCopied(false), 1800);
  }

  function handleDownload() {
    const blob = new Blob([previewText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = previewFilename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-50">配置预览与规则调试 (Inspector)</h2>
        <p className="text-sm text-slate-400">
          实时查看编译后的 Clash / OpenClash YAML 与 Shadowrocket .conf，并模拟域名/IP 命中路径
        </p>
      </div>

      {/* Rule Hit Debugger */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <SearchCheck className="h-4 w-4 text-indigo-400" />
          <h3 className="text-sm font-semibold text-slate-100">规则命中测试器 (Rule Debugger)</h3>
        </div>

        <form onSubmit={handleMatchSubmit} className="flex flex-wrap gap-2">
          <select
            aria-label="选择配置方案"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.targetClient})
              </option>
            ))}
          </select>

          <input
            type="text"
            placeholder="输入域名、完整 URL 或 IP（如 api.anthropic.com）"
            value={testQuery}
            onChange={(e) => setTestQuery(e.target.value)}
            className="min-w-[240px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
          />

          <button
            type="submit"
            disabled={testing || !selectedId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {testing ? "测试中..." : "模拟匹配"}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500">快捷示例：</span>
          {SAMPLE_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setTestQuery(q);
                void runMatchTest(q);
              }}
              className="rounded-md border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-300 hover:border-indigo-500/40 hover:text-indigo-300"
            >
              {q}
            </button>
          ))}
        </div>

        {matchResult && (
          <div
            className={`rounded-lg border p-3 text-xs ${
              matchResult.matched
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
                : "border-amber-500/30 bg-amber-500/10 text-amber-100"
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">{matchResult.query}</span>
              <span>→</span>
              <Badge variant={matchResult.matched ? "success" : "warning"}>
                出口策略：{matchResult.policy}
              </Badge>
              {matchResult.ruleSetSlug && (
                <Badge variant="indigo">规则集：{matchResult.ruleSetSlug}</Badge>
              )}
            </div>
            <p className="mt-1.5 text-slate-300">{matchResult.reason}</p>
          </div>
        )}
      </div>

      {/* Live Config Preview */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-100">实时配置输出预览</h3>
            <select
              aria-label="预览格式切换"
              value={formatOverride}
              onChange={(e) =>
                setFormatOverride(e.target.value as TargetClient | "shadowrocket-nodes" | "auto")
              }
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
            >
              <option value="auto">跟随方案默认客户端</option>
              <option value="clash">强制预览 Clash YAML</option>
              <option value="openclash">强制预览 OpenClash YAML</option>
              <option value="shadowrocket">强制预览 Shadowrocket .conf</option>
              <option value="shadowrocket-nodes">强制预览 Shadowrocket 整合节点 URI</option>
            </select>
            <span className="font-mono text-xs text-slate-500">{previewFilename}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadPreview}
              disabled={loadingPreview}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingPreview ? "animate-spin" : ""}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              复制
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Download className="h-3.5 w-3.5" />
              下载文件
            </button>
          </div>
        </div>

        <pre className="max-h-[540px] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-200">
          {loadingPreview ? "# 正在编译配置..." : previewText || "# 请先创建或选择一个配置方案"}
        </pre>
      </div>
    </div>
  );
}
