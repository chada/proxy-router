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
import { useI18n } from "@web/i18n";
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
  const { t } = useI18n();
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
      .catch((err) => notify("error", err instanceof Error ? err.message : t("inspector.loadProfilesFailed")));
  }, [initialProfileId, notify, t]);

  const loadPreview = useCallback(async () => {
    if (!selectedId) return;
    setLoadingPreview(true);
    try {
      const res = await api.profiles.preview(selectedId, formatOverride);
      setPreviewText(res.content);
      setPreviewFilename(res.filename);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("inspector.loadPreviewFailed"));
    } finally {
      setLoadingPreview(false);
    }
  }, [selectedId, formatOverride, notify, t]);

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
      notify("error", err instanceof Error ? err.message : t("inspector.matchFailed"));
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
    notify("success", t("inspector.copiedAll"));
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

  function formatMatchReason(res: RuleMatchResult): string {
    if (res.matched && res.ruleSetSlug && res.ruleType && res.ruleValue) {
      return t("inspector.reasonRuleset", {
        slug: res.ruleSetSlug,
        type: res.ruleType,
        value: res.ruleValue,
      });
    }
    if (res.matched && res.ruleType && res.ruleValue) {
      return t("inspector.reasonInline", {
        index: res.ruleIndex + 1,
        type: res.ruleType,
        value: res.ruleValue,
      });
    }
    if (res.ruleIndex === -1) {
      return t("inspector.reasonInvalid");
    }
    if (!res.matched) {
      return t("inspector.reasonFallback", { policy: res.policy });
    }
    return res.reason;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-0.5">
        <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          {t("inspector.title")}
        </h1>
        <p className="text-sm text-muted-foreground">{t("inspector.subtitle")}</p>
      </div>

      {/* Rule Hit Debugger */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <SearchCheck className="size-4 text-muted-foreground" />
            <CardTitle className="text-sm">{t("inspector.debuggerTitle")}</CardTitle>
          </div>
          <CardDescription>{t("inspector.debuggerDesc")}</CardDescription>
        </CardHeader>

        <CardPanel className="space-y-3">
          <form onSubmit={handleMatchSubmit} className="flex flex-wrap gap-2">
            <Select
              aria-label={t("inspector.selectProfileAria")}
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
              placeholder={t("inspector.queryPlaceholder")}
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              className="w-full font-mono text-xs sm:min-w-[240px] sm:flex-1"
            />

            <Button type="submit" disabled={testing || !selectedId} loading={testing}>
              <Play />
              {t("inspector.runTest")}
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">{t("inspector.sampleQueries")}</span>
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
                  {t("inspector.policyBadge", { policy: matchResult.policy })}
                </Badge>
                {matchResult.ruleSetSlug && (
                  <>
                    {onOpenRuleSet ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => onOpenRuleSet(matchResult.ruleSetSlug!, "patches")}
                      >
                        <span className="font-mono">
                          {t("inspector.ruleSetBadge", { slug: matchResult.ruleSetSlug })}
                        </span>
                        <ArrowUpRight className="size-3" />
                        {t("inspector.tunePatchBtn")}
                      </Button>
                    ) : (
                      <Badge variant="outline" className="font-mono">
                        {t("inspector.ruleSetBadge", { slug: matchResult.ruleSetSlug })}
                      </Badge>
                    )}
                  </>
                )}
              </AlertTitle>
              <AlertDescription className="mt-1 space-y-1.5">
                <p>{formatMatchReason(matchResult)}</p>
                {unsyncedRuleSets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-warning-foreground">
                    <span>{t("inspector.unsyncedWarning")}</span>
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
              <FrameTitle>{t("inspector.previewTitle")}</FrameTitle>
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
                  {formatOverride === "shadowrocket-nodes"
                    ? t("inspector.backToConf")
                    : t("inspector.viewSrNodes")}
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
                  {formatOverride === "surge-nodes"
                    ? t("inspector.backToConf")
                    : t("inspector.viewListNodes")}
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
                  {formatOverride === "qx-nodes"
                    ? t("inspector.backToConf")
                    : t("inspector.viewTxtNodes")}
                </Button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={loadPreview} disabled={loadingPreview}>
                <RefreshCw className={loadingPreview ? "animate-spin" : ""} />
                {t("inspector.refresh")}
              </Button>
              <Button size="sm" variant="outline" onClick={handleCopy} disabled={!previewText}>
                {copied ? <Check className="text-success" /> : <Copy />}
                {t("common.copy")}
              </Button>
              <Button size="sm" onClick={handleDownload} disabled={!previewText}>
                <Download />
                {t("inspector.download")}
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
            ariaLabel={t("inspector.switchClientAria")}
            onChange={(nextClient) => setFormatOverride(nextClient)}
          />
        </FrameHeader>

        {/* Preview Quick-Jump & Search Toolbar */}
        {!loadingPreview && previewText && (sections.length > 0 || previewLines.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2">
            <div className="flex flex-wrap items-center gap-1">
              {sections.length > 0 && (
                <>
                  <span className="mr-1 text-[11px] text-muted-foreground">
                    {t("inspector.sectionJump")}
                  </span>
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
                  placeholder={t("inspector.searchPlaceholder")}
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
                      : t("inspector.zeroMatches")}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="outline"
                    disabled={matchingIndices.length === 0}
                    onClick={() => stepMatch(-1)}
                    aria-label={t("inspector.prevMatchAria")}
                  >
                    <ChevronUp />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="outline"
                    disabled={matchingIndices.length === 0}
                    onClick={() => stepMatch(1)}
                    aria-label={t("inspector.nextMatchAria")}
                  >
                    <ChevronDown />
                  </Button>
                  <Button
                    size="xs"
                    variant={onlyMatches ? "default" : "outline"}
                    onClick={() => setOnlyMatches((v) => !v)}
                  >
                    {t("inspector.onlyMatches")}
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
                {loadingPreview
                  ? t("inspector.compiling")
                  : previewText || t("inspector.selectProfileHint")}
              </pre>
            ) : onlyMatches && hasQuery ? (
              matchingIndices.length === 0 ? (
                <div className="p-6 text-center text-muted-foreground">
                  {t("inspector.noMatchingLines", { query: previewQuery })}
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
