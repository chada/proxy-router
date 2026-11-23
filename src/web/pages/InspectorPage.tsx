import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Play,
  RefreshCw,
  SearchCheck,
} from "lucide-react";
import type { RuleMatchResult, TargetClient } from "@shared/types";
import { api, type ProfileItem } from "@web/lib/api";
import { Alert, AlertDescription, AlertTitle } from "@web/components/ui/alert";
import { Badge } from "@web/components/ui/badge";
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
      <div className="space-y-0.5">
        <h2 className="font-heading text-xl font-semibold tracking-tight text-foreground">
          在线预览与调试
        </h2>
        <p className="text-sm text-muted-foreground">
          实时查看编译后的 Clash / OpenClash YAML 与 Shadowrocket .conf，并模拟域名/IP 命中路径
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
              className="w-auto min-w-52"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.targetClient})
                </option>
              ))}
            </Select>

            <Input
              type="text"
              placeholder="输入域名、完整 URL 或 IP（如 api.anthropic.com）"
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              className="min-w-[240px] flex-1 font-mono text-xs"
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
                  <Badge variant="outline" className="font-mono">
                    规则集：{matchResult.ruleSetSlug}
                  </Badge>
                )}
              </AlertTitle>
              <AlertDescription className="mt-1">{matchResult.reason}</AlertDescription>
            </Alert>
          )}
        </CardPanel>
      </Card>

      {/* Live Config Preview */}
      <Frame>
        <FrameHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <FrameTitle>实时配置输出预览</FrameTitle>
            <Select
              aria-label="预览格式切换"
              size="sm"
              value={formatOverride}
              onChange={(e) =>
                setFormatOverride(e.target.value as TargetClient | "shadowrocket-nodes" | "auto")
              }
              className="w-auto"
            >
              <option value="auto">跟随方案默认客户端</option>
              <option value="clash">强制预览 Clash YAML</option>
              <option value="openclash">强制预览 OpenClash YAML</option>
              <option value="shadowrocket">强制预览 Shadowrocket .conf</option>
              <option value="shadowrocket-nodes">强制预览 Shadowrocket 整合节点 URI</option>
            </Select>
            <Badge variant="secondary" className="font-mono">
              {previewFilename}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5">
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
        </FrameHeader>

        <FramePanel className="overflow-hidden p-0">
          <pre className="max-h-[560px] overflow-auto bg-muted/30 p-4 font-mono text-xs leading-relaxed text-foreground">
            {loadingPreview ? "# 正在编译配置..." : previewText || "# 请先创建或选择一个配置方案"}
          </pre>
        </FramePanel>
      </Frame>
    </div>
  );
}
