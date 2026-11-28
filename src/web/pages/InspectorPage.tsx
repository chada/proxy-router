import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Play,
  RefreshCw,
  Search,
  SearchCheck,
} from "lucide-react";
import type { RuleMatchResult, TargetClient } from "@shared/types";
import { api, type ProfileItem } from "@web/lib/api";
import {
  findMatchingLineIndices,
  parseConfigSections,
  type PreviewFormatOption,
} from "@web/lib/configPreview";
import { cn } from "@web/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert";
import { Badge } from "@web/components/ui/badge";
import { ClientTabBar } from "@web/components/ClientTabBar";
import { Button } from "@web/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@web/components/ui/card";
import {
  Frame,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@web/components/ui/frame";
import { Input, Select } from "@web/components/ui/input";

interface InspectorPageProps {
  initialProfileId: string | null;
  initialClient?: TargetClient | null;
  notify: (type: "success" | "error", text: string) => void;
  onOpenRuleSet?: (slug: string, tab?: "sources" | "patches" | "preview") => void;
}

const SAMPLE_QUERIES = [
  "api.openai.com",
  "claude.ai",
  "gemini.google.com",
  "api.deepseek.com",
  "192.168.1.1",
];

const MAX_INTERACTIVE_LINES = 3000;

export function InspectorPage({
  initialProfileId,
  initialClient,
  notify,
  onOpenRuleSet,
}: InspectorPageProps) {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialProfileId ?? "");
  const [formatOverride, setFormatOverride] = useState<PreviewFormatOption>(
    initialClient ?? "clash"
  );
  const [previewText, setPreviewText] = useState("");
  const [previewFilename, setPreviewFilename] = useState("config.yaml");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [copied, setCopied] = useState(false);

  // Rule Hit Debugger
  const [testQuery, setTestQuery] = useState("api.openai.com");
  const [testing, setTesting] = useState(false);
  const [matchResult, setMatchResult] = useState<RuleMatchResult | null>(null);
  const [unsyncedRuleSets, setUnsyncedRuleSets] = useState<string[]>([]);

  // Config Preview search & quick-jump
  const [previewQuery, setPreviewQuery] = useState("");
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [activeMatchPos, setActiveMatchPos] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  useEffect(() => {
    if (initialClient) {
      setFormatOverride(initialClient);
    }
  }, [initialClient]);

  useEffect(() => {
    api.profiles
      .list()
      .then((res) => {
        setProfiles(res.items);
        setSelectedId((prev) => {
          if (initialProfileId && res.items.some((p) => p.id === initialProfileId)) {
            return initialProfileId;
          }
          if (prev && res.items.some((p) => p.id === prev)) {
            return prev;
          }
          return res.items[0]?.id ?? "";
        });
      })
      .catch((err) => notify("error", err instanceof Error ? err.message : "加载方案失败"));
  }, [initialProfileId, notify]);

  const loadPreview = useCallback(async () => {
    if (!selectedId) return;
    setLoadingPreview(true);
    try {
      const res = await api.profiles.preview(selectedId, formatOverride);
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

  const previewLines = useMemo(
    () => (previewText ? previewText.split("\n") : []),
    [previewText]
  );

  const sections = useMemo(
    () => parseConfigSections(previewText, formatOverride),
    [previewText, formatOverride]
  );

  const matchingIndices = useMemo(
    () => findMatchingLineIndices(previewLines, previewQuery),
    [previewLines, previewQuery]
  );

  const matchingIndexSet = useMemo(() => new Set(matchingIndices), [matchingIndices]);

  useEffect(() => {
    setActiveMatchPos(0);
  }, [previewQuery, previewText]);

  function scrollToLine(lineIndex: number) {
    const lineEl = lineRefs.current.get(lineIndex);
    if (lineEl) {
      lineEl.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const container = scrollContainerRef.current;
    if (container && previewLines.length > 0) {
      const ratio = lineIndex / previewLines.length;
      container.scrollTo({
        top: Math.max(0, ratio * container.scrollHeight - container.clientHeight / 3),
        behavior: "smooth",
      });
    }
  }

  function stepMatch(delta: -1 | 1) {
    if (matchingIndices.length === 0) return;
    const nextPos = (activeMatchPos + delta + matchingIndices.length) % matchingIndices.length;
    setActiveMatchPos(nextPos);
    scrollToLine(matchingIndices[nextPos]);
  }

  async function runMatchTest(queryValue: string) {
    if (!selectedId || !queryValue.trim()) return;
    setTesting(true);
    try {
      const res = await api.profiles.testMatch(selectedId, queryValue.trim());
      setMatchResult(res.result);
      setUnsyncedRuleSets(res.unsyncedRuleSets ?? []);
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

  const activeMatchedLine = matchingIndices[activeMatchPos] ?? -1;
  const hasQuery = previewQuery.trim().length > 0;
  const usePlainPre =
    loadingPreview || !previewText || (previewLines.length > MAX_INTERACTIVE_LINES && !onlyMatches);

  return (
    <div className="space-y-6">
      <div className="space-y-0.5">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          在线预览与调试
        </h1>
        <p className="text-sm text-muted-foreground">
          实时查看编译后的多端配置文件（YAML / INI / sing-box JSON），并模拟域名/IP 命中路径
        </p>
      </div>

      {/* Rule Hit Debugger */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <SearchCheck className="size-4 text-muted-foreground" />
            <CardTitle className="text-sm">规则命中测试器 (Rule Debugger)</CardTitle>
          </div>
          <CardDescription>
            选择配置方案并输入域名、URL 或 IP，模拟自上而下的实际分流决策路径
          </CardDescription>
        </CardHeader>

        <CardPanel className="space-y-3">
          <form onSubmit={handleMatchSubmit} className="flex flex-wrap gap-2">
            <Select
              aria-label="选择配置方案"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full sm:w-auto sm:min-w-52"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>

            <Input
              type="text"
              placeholder="输入域名、完整 URL 或 IP（如 api.anthropic.com）"
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              className="w-full font-mono text-xs sm:min-w-[240px] sm:flex-1"
            />

            <Button type="submit" disabled={testing || !selectedId} loading={testing}>
              <Play />
              模拟匹配
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">快捷示例：</span>
            {SAMPLE_QUERIES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  setTestQuery(q);
                  void runMatchTest(q);
                }}
                className="cursor-pointer rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-foreground/20 hover:bg-accent hover:text-foreground"
              >
                {q}
              </button>
            ))}
          </div>

          {matchResult && (
            <Alert variant={matchResult.matched ? "success" : "warning"}>
              {matchResult.matched ? <CheckCircle2 /> : <AlertTriangle />}
              <AlertTitle className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-semibold">{matchResult.query}</span>
                <span className="text-muted-foreground">→</span>
                <Badge variant={matchResult.matched ? "success" : "warning"}>
                  出口策略：{matchResult.policy}
                </Badge>
                {matchResult.ruleSetSlug && (
                  <>
                    {onOpenRuleSet ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onOpenRuleSet(matchResult.ruleSetSlug!, "patches")}
                      >
                        <span className="font-mono">规则集：{matchResult.ruleSetSlug}</span>
                        <ArrowUpRight className="size-3" />
                        去精修 Patch
                      </Button>
                    ) : (
                      <Badge variant="outline" className="font-mono">
                        规则集：{matchResult.ruleSetSlug}
                      </Badge>
                    )}
                  </>
                )}
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-1.5">
                <p>{matchResult.reason}</p>
                {unsyncedRuleSets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-warning-foreground">
                    <span>提示：以下引用的规则集尚未同步 KV 缓存，未参与本次匹配：</span>
                    {unsyncedRuleSets.map((slug) =>
                      onOpenRuleSet ? (
                        <button
                          key={slug}
                          type="button"
                          onClick={() => onOpenRuleSet(slug, "sources")}
                          className="cursor-pointer rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-mono hover:bg-warning/20"
                        >
                          {slug}
                        </button>
                      ) : (
                        <span key={slug} className="font-mono">
                          {slug}
                        </span>
                      )
                    )}
                  </div>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardPanel>
      </Card>

      {/* Live Config Preview */}
      <Frame>
        <FrameHeader className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <FrameTitle>实时配置输出预览</FrameTitle>
              <Badge variant="secondary" className="font-mono">
                {previewFilename}
              </Badge>
              {(formatOverride === "shadowrocket" || formatOverride === "shadowrocket-nodes") && (
                <Button
                  size="xs"
                  variant={formatOverride === "shadowrocket-nodes" ? "default" : "outline"}
                  onClick={() =>
                    setFormatOverride(
                      formatOverride === "shadowrocket-nodes" ? "shadowrocket" : "shadowrocket-nodes"
                    )
                  }
                >
                  {formatOverride === "shadowrocket-nodes" ? "返回 .conf 配置" : "查看整合节点 (URI)"}
                </Button>
              )}
              {(formatOverride === "surge" || formatOverride === "surge-nodes") && (
                <Button
                  size="xs"
                  variant={formatOverride === "surge-nodes" ? "default" : "outline"}
                  onClick={() =>
                    setFormatOverride(formatOverride === "surge-nodes" ? "surge" : "surge-nodes")
                  }
                >
                  {formatOverride === "surge-nodes" ? "返回 .conf 配置" : "查看节点列表 (.list)"}
                </Button>
              )}
              {(formatOverride === "quantumultx" || formatOverride === "qx-nodes") && (
                <Button
                  size="xs"
                  variant={formatOverride === "qx-nodes" ? "default" : "outline"}
                  onClick={() =>
                    setFormatOverride(
                      formatOverride === "qx-nodes" ? "quantumultx" : "qx-nodes"
                    )
                  }
                >
                  {formatOverride === "qx-nodes" ? "返回 .conf 配置" : "查看节点列表 (.txt)"}
                </Button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={loadPreview} disabled={loadingPreview}>
                <RefreshCw className={loadingPreview ? "animate-spin" : ""} />
                刷新
              </Button>
              <Button size="sm" variant="outline" onClick={handleCopy} disabled={!previewText}>
                {copied ? <Check className="text-success" /> : <Copy />}
                复制
              </Button>
              <Button size="sm" onClick={handleDownload} disabled={!previewText}>
                <Download />
                下载文件
              </Button>
            </div>
          </div>

          <ClientTabBar
            value={
              formatOverride === "shadowrocket-nodes"
                ? "shadowrocket"
                : formatOverride === "surge-nodes"
                  ? "surge"
                  : formatOverride === "qx-nodes"
                    ? "quantumultx"
                    : formatOverride
            }
            ariaLabel="预览客户端切换"
            onChange={(nextClient) => setFormatOverride(nextClient)}
          />
        </FrameHeader>

        {/* Preview Quick-Jump & Search Toolbar */}
        {!loadingPreview && previewText && (sections.length > 0 || previewLines.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2">
            <div className="flex flex-wrap items-center gap-1">
              {sections.length > 0 && (
                <>
                  <span className="mr-1 text-[11px] text-muted-foreground">段落跳转：</span>
                  {sections.map((sec) => (
                    <button
                      key={`${sec.label}-${sec.lineIndex}`}
                      type="button"
                      onClick={() => {
                        if (onlyMatches) setOnlyMatches(false);
                        setTimeout(() => scrollToLine(sec.lineIndex), 0);
                      }}
                      className="cursor-pointer rounded-md border border-border bg-background/80 px-2 py-0.5 font-mono text-[11px] text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground"
                    >
                      {sec.label}
                    </button>
                  ))}
                </>
              )}
            </div>

            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
              <div className="relative w-full sm:w-52">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  size="sm"
                  placeholder="配置内搜索..."
                  value={previewQuery}
                  onChange={(e) => setPreviewQuery(e.target.value)}
                  className="pl-8 font-mono"
                />
              </div>

              {hasQuery && (
                <>
                  <span className="min-w-14 text-center font-mono text-[11px] tabular-nums text-muted-foreground">
                    {matchingIndices.length > 0
                      ? `${activeMatchPos + 1} / ${matchingIndices.length}`
                      : "0 匹配"}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="outline"
                    disabled={matchingIndices.length === 0}
                    onClick={() => stepMatch(-1)}
                    aria-label="上一个匹配"
                  >
                    <ChevronUp />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="outline"
                    disabled={matchingIndices.length === 0}
                    onClick={() => stepMatch(1)}
                    aria-label="下一个匹配"
                  >
                    <ChevronDown />
                  </Button>
                  <Button
                    size="xs"
                    variant={onlyMatches ? "default" : "outline"}
                    onClick={() => setOnlyMatches((v) => !v)}
                  >
                    仅看匹配行
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <FramePanel className="overflow-hidden p-0">
          <div
            ref={scrollContainerRef}
            className="max-h-[560px] overflow-auto bg-muted/30 font-mono text-xs leading-relaxed text-foreground"
          >
            {usePlainPre ? (
              <pre className="p-4">
                {loadingPreview ? "# 正在编译配置..." : previewText || "# 请先创建或选择一个配置方案"}
              </pre>
            ) : onlyMatches && hasQuery ? (
              matchingIndices.length === 0 ? (
                <div className="p-6 text-center text-muted-foreground">
                  未在配置中找到包含「{previewQuery}」的行
                </div>
              ) : (
                <div className="py-2">
                  {matchingIndices.map((idx) => (
                    <div
                      key={idx}
                      ref={(el) => {
                        if (el) lineRefs.current.set(idx, el);
                        else lineRefs.current.delete(idx);
                      }}
                      className={cn(
                        "flex gap-3 px-4 py-0.5 whitespace-pre",
                        idx === activeMatchedLine ? "bg-warning/20" : "bg-info/8"
                      )}
                    >
                      <span className="w-10 shrink-0 select-none text-right tabular-nums text-muted-foreground/70">
                        {idx + 1}
                      </span>
                      <span>{previewLines[idx]}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="py-2">
                {previewLines.map((line, idx) => {
                  const isMatch = hasQuery && matchingIndexSet.has(idx);
                  const isActive = idx === activeMatchedLine;
                  return (
                    <div
                      key={idx}
                      ref={(el) => {
                        if (el) lineRefs.current.set(idx, el);
                        else lineRefs.current.delete(idx);
                      }}
                      className={cn(
                        "flex gap-3 px-4 py-0.5 whitespace-pre",
                        isActive ? "bg-warning/25" : isMatch ? "bg-info/10" : ""
                      )}
                    >
                      <span className="w-10 shrink-0 select-none text-right tabular-nums text-muted-foreground/60">
                        {idx + 1}
                      </span>
                      <span>{line}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </FramePanel>
      </Frame>
    </div>
  );
}
