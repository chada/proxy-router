import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Copy,
  Database,
  Eye,
  QrCode,
  RefreshCw,
  Server,
  Sliders,
  Sparkles,
} from "lucide-react";
import { TARGET_CLIENTS, type TargetClient } from "@shared/types";
import { useI18n } from "@web/i18n";
import { api, type ProfileItem, type SystemOverview } from "@web/lib/api";
import {
  CLIENT_OPTIONS,
  getClientOption,
  getProfileNodesUrl,
  getProfileSubscribeUrl,
} from "@web/lib/profileUrls";
import { ClientIcon } from "@web/components/ClientIcon";
import { ClientTabBar } from "@web/components/ClientTabBar";
import { Badge } from "@web/components/ui/badge";
import { Button } from "@web/components/ui/button";
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@web/components/ui/card";
import { Empty, EmptyDescription, EmptyMedia, EmptyTitle } from "@web/components/ui/empty";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@web/components/ui/frame";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@web/components/ui/table";
import { QrModal } from "@web/components/QrModal";

interface DashboardPageProps {
  notify: (type: "success" | "error", text: string) => void;
  onInspectProfile: (profileId: string, client?: TargetClient) => void;
  onNavigate: (tab: "rules" | "proxies" | "profiles" | "inspector") => void;
  onOpenRuleSet: (slug: string, tab?: "sources" | "patches" | "preview") => void;
}

function getInitialCardClient(profile: ProfileItem): TargetClient {
  if (TARGET_CLIENTS.includes(profile.targetClient as TargetClient)) {
    return profile.targetClient as TargetClient;
  }
  return "clash";
}

export function DashboardPage({
  notify,
  onInspectProfile,
  onNavigate,
  onOpenRuleSet,
}: DashboardPageProps) {
  const { locale, t } = useI18n();
  const [overview, setOverview] = useState<SystemOverview | null>(null);
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedClients, setSelectedClients] = useState<Record<string, TargetClient>>({});
  const [qrState, setQrState] = useState<{
    open: boolean;
    title: string;
    url: string;
    client: TargetClient;
    mode: "config" | "nodes";
  }>({ open: false, title: "", url: "", client: "clash", mode: "config" });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, prof] = await Promise.all([api.system.overview(), api.profiles.list()]);
      setOverview(ov);
      setProfiles(prof.items);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("dashboard.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [notify, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSeed() {
    setSeeding(true);
    try {
      const res = await api.system.seed();
      notify(
        "success",
        t("dashboard.seedSuccess", {
          ruleSets: res.result.createdRuleSets,
          profiles: res.result.createdProfiles,
        })
      );
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("dashboard.seedFailed"));
    } finally {
      setSeeding(false);
    }
  }

  async function handleSyncAll() {
    setSyncing(true);
    try {
      const res = await api.system.syncAll();
      notify(
        "success",
        t("dashboard.syncSuccess", {
          succeeded: res.succeeded,
          partial: res.partial,
          failed: res.failed,
        })
      );
      await load();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : t("dashboard.syncFailed"));
    } finally {
      setSyncing(false);
    }
  }

  function getActiveClient(profile: ProfileItem): TargetClient {
    return selectedClients[profile.id] ?? getInitialCardClient(profile);
  }

  async function handleCopy(profile: ProfileItem, client: TargetClient) {
    await navigator.clipboard.writeText(getProfileSubscribeUrl(profile.token, client));
    setCopiedId(profile.id);
    notify("success", t("dashboard.copySuccess", { name: profile.name, client }));
    setTimeout(() => setCopiedId(null), 1800);
  }

  const stats = overview?.stats;
  const isCompletelyEmpty =
    !loading && profiles.length === 0 && (stats?.ruleSetCount ?? 0) === 0;
  const hasUnsyncedRuleSets =
    (stats?.ruleSetCount ?? 0) > 0 &&
    (stats?.syncedRuleSets ?? 0) < (stats?.ruleSetCount ?? 0);
  const needsOnboarding =
    !loading &&
    !isCompletelyEmpty &&
    (hasUnsyncedRuleSets ||
      (stats?.proxySourceCount ?? 0) === 0 ||
      (stats?.profileCount ?? 0) === 0);

  const statItems = [
    {
      label: t("dashboard.kpi.ruleSets"),
      value: loading ? "—" : String(stats?.ruleSetCount ?? 0),
      sub: t("dashboard.kpi.ruleSetsSub", { count: (stats?.totalRules ?? 0).toLocaleString(locale) }),
      icon: Database,
      tab: "rules" as const,
    },
    {
      label: t("dashboard.kpi.nodes"),
      value: loading ? "—" : (stats?.totalNodes ?? 0).toLocaleString(locale),
      sub: t("dashboard.kpi.nodesSub", {
        sources: stats?.proxySourceCount ?? 0,
        subs: stats?.subscriptionCount ?? 0,
        static: stats?.staticNodeSourceCount ?? 0,
      }),
      icon: Server,
      tab: "proxies" as const,
    },
    {
      label: t("dashboard.kpi.profiles"),
      value: loading ? "—" : String(stats?.profileCount ?? 0),
      sub: t("dashboard.kpi.profilesSub", { count: CLIENT_OPTIONS.length }),
      icon: Sliders,
      tab: "profiles" as const,
    },
    {
      label: t("dashboard.kpi.fetches"),
      value: loading ? "—" : (stats?.totalFetches ?? 0).toLocaleString(locale),
      sub: t("dashboard.kpi.fetchesSub"),
      icon: Activity,
      tab: "inspector" as const,
    },
  ];

  const isPopulated = (stats?.ruleSetCount ?? 0) > 0 && profiles.length > 0 && !hasUnsyncedRuleSets;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-heading text-xl font-semibold tracking-tight text-foreground">
            {t("dashboard.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("dashboard.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isCompletelyEmpty && (
            <Button
              variant={isPopulated ? "ghost" : "outline"}
              size={isPopulated ? "sm" : "default"}
              onClick={handleSeed}
              loading={seeding}
            >
              <Sparkles />
              {isPopulated ? t("dashboard.fillMissingPresets") : t("dashboard.importAiPresets")}
            </Button>
          )}
          <Button
            variant={
              isCompletelyEmpty || (!hasUnsyncedRuleSets && (stats?.ruleSetCount ?? 0) > 0)
                ? "outline"
                : "default"
            }
            onClick={handleSyncAll}
            disabled={syncing || (stats?.ruleSetCount ?? 0) === 0}
          >
            <RefreshCw className={syncing ? "animate-spin" : ""} />
            {syncing ? t("dashboard.syncingUpstream") : t("dashboard.syncAllRules")}
          </Button>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {statItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => onNavigate(item.tab)}
              className="group min-w-0 cursor-pointer text-left outline-none"
            >
              <Card className="transition-colors group-hover:border-foreground/25 group-focus-visible:ring-2 group-focus-visible:ring-ring">
                <CardPanel className="p-3.5 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground group-hover:text-foreground">
                      {item.label}
                    </span>
                    <div className="flex size-7 items-center justify-center rounded-lg border bg-muted/60 text-muted-foreground transition-colors group-hover:text-foreground">
                      <Icon className="size-3.5" />
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-baseline gap-2">
                      <span className="font-heading text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                        {item.value}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{item.sub}</span>
                    </div>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                  </div>
                </CardPanel>
              </Card>
            </button>
          );
        })}
      </div>

      {/* Onboarding Checklist */}
      {needsOnboarding && (
        <Card>
          <CardPanel className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                {t("dashboard.onboarding.title")}
              </div>
              <span className="text-xs text-muted-foreground">
                {t("dashboard.onboarding.subtitle")}
              </span>
            </div>
            <div className="grid gap-2.5 md:grid-cols-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {!hasUnsyncedRuleSets && (stats?.ruleSetCount ?? 0) > 0 ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      {t("dashboard.onboarding.step1Title")}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {t("dashboard.onboarding.step1Sub", {
                        synced: stats?.syncedRuleSets ?? 0,
                        total: stats?.ruleSetCount ?? 0,
                      })}
                    </div>
                  </div>
                </div>
                {hasUnsyncedRuleSets && (
                  <Button size="xs" onClick={handleSyncAll} disabled={syncing}>
                    {t("dashboard.onboarding.syncNow")}
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {(stats?.proxySourceCount ?? 0) > 0 ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      {t("dashboard.onboarding.step2Title")}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {(stats?.proxySourceCount ?? 0) > 0
                        ? t("dashboard.onboarding.step2SubOk", {
                            count: stats?.proxySourceCount ?? 0,
                          })
                        : t("dashboard.onboarding.step2SubEmpty")}
                    </div>
                  </div>
                </div>
                {(stats?.proxySourceCount ?? 0) === 0 && (
                  <Button size="xs" variant="outline" onClick={() => onNavigate("proxies")}>
                    {t("dashboard.onboarding.goAdd")}
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {(stats?.profileCount ?? 0) > 0 ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                  ) : (
                    <Circle className="size-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">
                      {t("dashboard.onboarding.step3Title")}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {(stats?.profileCount ?? 0) > 0
                        ? t("dashboard.onboarding.step3SubOk")
                        : t("dashboard.onboarding.step3SubEmpty")}
                    </div>
                  </div>
                </div>
                {(stats?.profileCount ?? 0) === 0 && (
                  <Button size="xs" variant="outline" onClick={() => onNavigate("profiles")}>
                    {t("dashboard.onboarding.createProfile")}
                  </Button>
                )}
              </div>
            </div>
          </CardPanel>
        </Card>
      )}

      {/* Empty State CTA */}
      {!loading && profiles.length === 0 && (
        <Empty>
          <EmptyMedia>
            <Sparkles className="size-5" />
          </EmptyMedia>
          <div className="space-y-1">
            <EmptyTitle>{t("dashboard.empty.title")}</EmptyTitle>
            <EmptyDescription>
              {t("dashboard.empty.descBefore")}
              <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                VPSDance/ai-proxy-rules
              </code>
              {t("dashboard.empty.descAfter")}
            </EmptyDescription>
          </div>
          <Button onClick={handleSeed} loading={seeding} size="sm" className="mt-1">
            <Sparkles />
            {t("dashboard.importAiPresets")}
          </Button>
        </Empty>
      )}

      {/* Quick Subscribe Cards */}
      {profiles.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t("dashboard.quickSub.title")}
            </h3>
            <span className="text-xs text-muted-foreground">
              {t("dashboard.quickSub.count", { count: profiles.length })}
            </span>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {profiles.map((profile) => {
              const client = getActiveClient(profile);
              const clientMeta = getClientOption(client);
              const url = getProfileSubscribeUrl(profile.token, client);
              const nodesUrl = getProfileNodesUrl(profile.token);
              return (
                <Card key={profile.id} className="min-w-0 justify-between">
                  <div className="min-w-0">
                    <CardHeader className="pb-2">
                      <CardTitle className="truncate text-sm">{profile.name}</CardTitle>
                      {profile.description && (
                        <CardDescription className="line-clamp-2">
                          {profile.description}
                        </CardDescription>
                      )}
                      <CardAction>
                        <Badge variant={profile.enabled ? "outline" : "secondary"}>
                          {profile.enabled
                            ? t("dashboard.quickSub.universal")
                            : t("common.disabled")}
                        </Badge>
                      </CardAction>
                    </CardHeader>

                    <CardPanel className="min-w-0 space-y-2 pb-4">
                      <ClientTabBar
                        compact
                        value={client}
                        ariaLabel={t("dashboard.quickSub.clientSwitchAria", {
                          name: profile.name,
                        })}
                        onChange={(nextClient) =>
                          setSelectedClients((prev) => ({
                            ...prev,
                            [profile.id]: nextClient,
                          }))
                        }
                      />

                      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-muted/50 px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
                        <ClientIcon client={client} />
                        <span className="shrink-0 font-sans font-medium text-foreground">
                          {clientMeta.shortLabel}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{url}</span>
                      </div>

                      {client === "shadowrocket" && (
                        <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-info/25 bg-info/6 px-2.5 py-1.5 text-[11px]">
                          <span className="min-w-0 flex-1 truncate font-mono text-info-foreground">
                            {t("dashboard.quickSub.nodesPrefix")} {nodesUrl}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={async () => {
                                await navigator.clipboard.writeText(nodesUrl);
                                notify("success", t("dashboard.copyNodesSuccess"));
                              }}
                            >
                              {t("common.copy")}
                            </Button>
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() =>
                                setQrState({
                                  open: true,
                                  title: `${profile.name} ${t("dashboard.quickSub.nodesTitleSuffix")}`,
                                  url: nodesUrl,
                                  client: "shadowrocket",
                                  mode: "nodes",
                                })
                              }
                            >
                              {t("dashboard.quickSub.qr")}
                            </Button>
                          </div>
                        </div>
                      )}
                    </CardPanel>
                  </div>

                  <CardFooter className="flex-wrap justify-between gap-2 border-t border-border/70 py-3">
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {t("dashboard.quickSub.fetches", { count: profile.fetchCount })}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => handleCopy(profile, client)}
                      >
                        {copiedId === profile.id ? (
                          <Check className="text-success" />
                        ) : (
                          <Copy />
                        )}
                        {t("common.copy")}
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          setQrState({
                            open: true,
                            title: `${profile.name} · ${client}`,
                            url,
                            client,
                            mode: "config",
                          })
                        }
                      >
                        <QrCode />
                        {t("dashboard.quickSub.qr")}
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => onInspectProfile(profile.id, client)}
                      >
                        <Eye />
                        {t("dashboard.quickSub.preview")}
                      </Button>
                    </div>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Recent Sync Logs */}
      {overview && overview.recentLogs.length > 0 && (
        <Frame>
          <FrameHeader>
            <FrameTitle>{t("dashboard.logs.title")}</FrameTitle>
            <FrameDescription>{t("dashboard.logs.desc")}</FrameDescription>
          </FrameHeader>
          <FramePanel className="overflow-hidden p-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("dashboard.logs.colTime")}</TableHead>
                  <TableHead>{t("dashboard.logs.colRuleSet")}</TableHead>
                  <TableHead>{t("dashboard.logs.colTrigger")}</TableHead>
                  <TableHead>{t("dashboard.logs.colStatus")}</TableHead>
                  <TableHead>{t("dashboard.logs.colCount")}</TableHead>
                  <TableHead>{t("dashboard.logs.colDuration")}</TableHead>
                  <TableHead>{t("dashboard.logs.colDetails")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.recentLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap font-mono text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString(locale)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {log.ruleSetSlug ? (
                        <button
                          type="button"
                          onClick={() => onOpenRuleSet(log.ruleSetSlug!, "sources")}
                          className="cursor-pointer font-medium text-foreground underline-offset-4 hover:underline"
                        >
                          {log.ruleSetName || log.ruleSetSlug}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{log.trigger}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          log.status === "ok"
                            ? "success"
                            : log.status === "partial"
                              ? "warning"
                              : "error"
                        }
                      >
                        {log.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">{log.ruleCount}</TableCell>
                    <TableCell className="font-mono tabular-nums text-muted-foreground">
                      {log.durationMs} ms
                    </TableCell>
                    <TableCell className="max-w-md truncate text-muted-foreground">
                      {log.message}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </FramePanel>
        </Frame>
      )}

      <QrModal
        open={qrState.open}
        title={qrState.title}
        url={qrState.url}
        client={qrState.client}
        mode={qrState.mode}
        onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
