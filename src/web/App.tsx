import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import {
  Database,
  FileCode2,
  LayoutDashboard,
  LogOut,
  Server,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { TARGET_CLIENTS, type TargetClient } from "@shared/types";
import { useI18n, type TranslationKey } from "@web/i18n";
import { api, type AuthState } from "@web/lib/api";
import { buildRoute, parseRoute, type TabKey } from "@web/lib/router";
import { cn } from "@web/lib/utils";
import { Button } from "@web/components/ui/button";
import { LanguageSelect } from "@web/components/ui/language-select";
import { Spinner } from "@web/components/ui/spinner";
import { ThemeToggle } from "@web/components/ui/theme-toggle";
import { ConfirmDialog } from "@web/components/ConfirmDialog";
import { LoginScreen } from "@web/components/LoginScreen";
import { ToastContainer, type ToastMessage } from "@web/components/Toast";
import { DashboardPage } from "@web/pages/DashboardPage";
import { RulesPage, type RulesPageTab } from "@web/pages/RulesPage";
import { ProxiesPage } from "@web/pages/ProxiesPage";
import { ProfilesPage } from "@web/pages/ProfilesPage";
import { InspectorPage } from "@web/pages/InspectorPage";

const NAV_ITEMS: Array<{
  key: TabKey;
  labelKey: TranslationKey;
  shortLabelKey: TranslationKey;
  icon: typeof LayoutDashboard;
}> = [
  { key: "dashboard", labelKey: "nav.dashboard", shortLabelKey: "nav.dashboard.short", icon: LayoutDashboard },
  { key: "rules", labelKey: "nav.rules", shortLabelKey: "nav.rules.short", icon: Database },
  { key: "proxies", labelKey: "nav.proxies", shortLabelKey: "nav.proxies.short", icon: Server },
  { key: "profiles", labelKey: "nav.profiles", shortLabelKey: "nav.profiles.short", icon: Sliders },
  { key: "inspector", labelKey: "nav.inspector", shortLabelKey: "nav.inspector.short", icon: FileCode2 },
];

const MAX_VISIBLE_TOASTS = 3;

function isValidRulesTab(val: string | undefined): val is RulesPageTab {
  return val === "sources" || val === "patches" || val === "preview";
}

function isValidTargetClient(val: string | undefined): val is TargetClient {
  return TARGET_CLIENTS.includes(val as TargetClient);
}

export function App() {
  const { t } = useI18n();
  const initialRoute = parseRoute(
    window.location.pathname,
    window.location.search,
    window.location.hash
  );

  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<TabKey>(initialRoute.tab);
  const [inspectProfileId, setInspectProfileId] = useState<string | null>(
    initialRoute.params.profile ?? null
  );
  const [inspectClient, setInspectClient] = useState<TargetClient | null>(
    isValidTargetClient(initialRoute.params.client) ? initialRoute.params.client : null
  );
  const [ruleSetTarget, setRuleSetTarget] = useState<{
    slug: string;
    tab?: RulesPageTab;
  } | null>(
    initialRoute.tab === "rules" && initialRoute.params.slug
      ? {
          slug: initialRoute.params.slug,
          tab: isValidRulesTab(initialRoute.params.tab) ? initialRoute.params.tab : undefined,
        }
      : null
  );
  const [profilesDirty, setProfilesDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    tab: TabKey;
    params?: Record<string, string | null | undefined>;
  } | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [toastAnnouncement, setToastAnnouncement] = useState("");
  const toastTimersRef = useRef<Map<number, number>>(new Map());
  const pausedToastsRef = useRef<Set<number>>(new Set());

  const clearToastTimer = useCallback((id: number) => {
    const existing = toastTimersRef.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      toastTimersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: number) => {
      clearToastTimer(id);
      pausedToastsRef.current.delete(id);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    },
    [clearToastTimer]
  );

  const scheduleToastDismiss = useCallback(
    (id: number, durationMs: number) => {
      clearToastTimer(id);
      if (pausedToastsRef.current.has(id)) return;
      const timerId = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        pausedToastsRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
      toastTimersRef.current.set(id, timerId);
    },
    [clearToastTimer]
  );

  const pauseToast = useCallback(
    (id: number) => {
      pausedToastsRef.current.add(id);
      clearToastTimer(id);
    },
    [clearToastTimer]
  );

  const resumeToast = useCallback(
    (id: number) => {
      if (!pausedToastsRef.current.has(id)) return;
      pausedToastsRef.current.delete(id);
      scheduleToastDismiss(id, 2200);
    },
    [scheduleToastDismiss]
  );

  const notify = useCallback(
    (type: "success" | "error", text: string) => {
      const durationMs = type === "error" ? 6000 : 3400;
      const docWithAriaNotify = document as Document & {
        ariaNotify?: (message: string) => void;
      };
      if (typeof docWithAriaNotify.ariaNotify === "function") {
        docWithAriaNotify.ariaNotify(text);
      } else {
        setToastAnnouncement(text);
      }

      setToasts((prev) => {
        const duplicate = prev.find((t) => t.type === type && t.text === text);
        if (duplicate) {
          scheduleToastDismiss(duplicate.id, durationMs);
          const updated: ToastMessage = { ...duplicate, count: duplicate.count + 1 };
          return [...prev.filter((t) => t.id !== duplicate.id), updated];
        }

        const id = Date.now() + Math.random();
        const next = [...prev, { id, type, text, count: 1 }];
        if (next.length > MAX_VISIBLE_TOASTS) {
          const dropped = next.slice(0, next.length - MAX_VISIBLE_TOASTS);
          for (const d of dropped) {
            clearToastTimer(d.id);
            pausedToastsRef.current.delete(d.id);
          }
          scheduleToastDismiss(id, durationMs);
          return next.slice(next.length - MAX_VISIBLE_TOASTS);
        }
        scheduleToastDismiss(id, durationMs);
        return next;
      });
    },
    [clearToastTimer, scheduleToastDismiss]
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const t of timers.values()) {
        window.clearTimeout(t);
      }
      timers.clear();
    };
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const state = await api.auth.me();
      setAuth(state);
    } catch {
      setAuth({ authenticated: false, authConfigured: true, appName: "Proxy Router" });
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const commitNavigation = useCallback(
    (
      nextTab: TabKey,
      params?: Record<string, string | null | undefined>,
      options?: { replace?: boolean }
    ) => {
      if (nextTab === "rules" && params?.slug) {
        setRuleSetTarget({
          slug: params.slug,
          tab: isValidRulesTab(params.tab ?? undefined)
            ? (params.tab as RulesPageTab)
            : undefined,
        });
      }
      if (nextTab === "inspector") {
        if (params?.profile) setInspectProfileId(params.profile);
        if (isValidTargetClient(params?.client ?? undefined)) {
          setInspectClient(params!.client as TargetClient);
        }
      }
      setTab(nextTab);

      const targetUrl = buildRoute(nextTab, params);
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (currentUrl !== targetUrl) {
        if (options?.replace) {
          window.history.replaceState(null, "", targetUrl);
        } else {
          window.history.pushState(null, "", targetUrl);
        }
      }
    },
    []
  );

  const requestSwitchTab = useCallback(
    (nextTab: TabKey, params?: Record<string, string | null | undefined>) => {
      if (nextTab === tab && !params) return;
      if (tab === "profiles" && nextTab !== "profiles" && profilesDirty) {
        setPendingNav({ tab: nextTab, params });
        return;
      }
      commitNavigation(nextTab, params);
    },
    [commitNavigation, profilesDirty, tab]
  );

  const handleNavClick = useCallback(
    (e: MouseEvent<HTMLAnchorElement>, key: TabKey) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        return;
      }
      e.preventDefault();
      requestSwitchTab(key);
    },
    [requestSwitchTab]
  );

  // Canonicalize initial URL (legacy #/ bookmarks, /dashboard, /rules/, or unknown paths)
  useEffect(() => {
    const parsed = parseRoute(
      window.location.pathname,
      window.location.search,
      window.location.hash
    );
    const canonicalUrl = buildRoute(parsed.tab, parsed.params);
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentUrl !== canonicalUrl) {
      window.history.replaceState(null, "", canonicalUrl);
    }
  }, []);

  // Sync browser back/forward navigation
  useEffect(() => {
    function onPopState() {
      const parsed = parseRoute(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (tab === "profiles" && parsed.tab !== "profiles" && profilesDirty) {
        window.history.pushState(null, "", buildRoute("profiles"));
        setPendingNav({ tab: parsed.tab, params: parsed.params });
        return;
      }
      commitNavigation(parsed.tab, parsed.params, { replace: true });
    }

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [commitNavigation, profilesDirty, tab]);

  const activeNav = NAV_ITEMS.find((item) => item.key === tab) ?? NAV_ITEMS[0];
  const activeNavLabel = t(activeNav.labelKey);

  useEffect(() => {
    if (!auth) return;
    document.title = auth.authenticated ? `${activeNavLabel} — ${auth.appName}` : auth.appName;
  }, [activeNavLabel, auth]);

  function handleInspectProfile(profileId: string, client?: TargetClient) {
    requestSwitchTab("inspector", {
      profile: profileId,
      client: client ?? undefined,
    });
  }

  function handleOpenRuleSet(slug: string, targetTab?: RulesPageTab) {
    requestSwitchTab("rules", {
      slug,
      tab: targetTab ?? undefined,
    });
  }

  async function handleLogout() {
    await api.auth.logout();
    setAuth((prev) => (prev ? { ...prev, authenticated: false } : null));
  }

  if (!auth) {
    return (
      <div className="flex min-h-svh items-center justify-center gap-2 bg-background text-sm text-muted-foreground">
        <Spinner className="size-4" />
        <span>{t("nav.loadingApp")}</span>
      </div>
    );
  }

  if (!auth.authenticated) {
    return (
      <LoginScreen
        appName={auth.appName}
        authConfigured={auth.authConfigured}
        onSuccess={() => void checkAuth()}
      />
    );
  }

  return (
    <div className="flex min-h-dvh w-full bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 start-0 z-20 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4">
          <div className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground shadow-xs/5">
            <ShieldCheck className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-heading text-sm font-semibold text-foreground">
              {auth.appName}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              {t("nav.sidebarSubtitle")}
            </div>
          </div>
        </div>

        <nav
          aria-label={t("nav.sidebarAria")}
          className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-2.5"
        >
          {NAV_ITEMS.map(({ key, labelKey, icon: Icon }) => {
            const active = tab === key;
            return (
              <a
                key={key}
                href={buildRoute(key)}
                onClick={(e) => handleNavClick(e, key)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs/5 ring-1 ring-sidebar-border"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className={cn("size-4 shrink-0", active ? "text-foreground" : "opacity-75")} />
                <span>{t(labelKey)}</span>
              </a>
            );
          })}
        </nav>

        <div className="shrink-0 space-y-2.5 border-t border-sidebar-border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t("nav.language")}</span>
            <LanguageSelect />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t("nav.theme")}</span>
            <ThemeToggle />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            className="w-full justify-start"
          >
            <LogOut className="size-3.5" />
            {t("nav.signOut")}
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:ps-60">
        {/* Mobile & Tablet Header (< lg) */}
        <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md lg:hidden">
          <div className="flex h-12 items-center justify-between gap-2 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-xs/5">
                <ShieldCheck className="size-4" />
              </div>
              <span className="truncate font-heading text-sm font-semibold text-foreground">
                {auth.appName}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <LanguageSelect compact />
              <ThemeToggle />
              <Button
                variant="outline"
                size="icon-sm"
                onClick={handleLogout}
                aria-label={t("nav.signOut")}
              >
                <LogOut className="size-3.5" />
              </Button>
            </div>
          </div>

          <nav
            aria-label={t("nav.mobileAria")}
            className="grid grid-cols-5 gap-1 border-t border-border/60 px-2 py-1.5"
          >
            {NAV_ITEMS.map(({ key, labelKey, shortLabelKey, icon: Icon }) => {
              const active = tab === key;
              return (
                <a
                  key={key}
                  href={buildRoute(key)}
                  onClick={(e) => handleNavClick(e, key)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md px-1 py-1.5 text-[11px] font-medium transition-colors sm:flex-row sm:gap-1.5 sm:text-xs",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate sm:hidden">{t(shortLabelKey)}</span>
                  <span className="hidden truncate sm:inline">{t(labelKey)}</span>
                </a>
              );
            })}
          </nav>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-5 sm:px-6 lg:py-6">
          {tab === "dashboard" && (
            <DashboardPage
              notify={notify}
              onInspectProfile={handleInspectProfile}
              onNavigate={(nextTab) => requestSwitchTab(nextTab)}
              onOpenRuleSet={handleOpenRuleSet}
            />
          )}
          {tab === "rules" && (
            <RulesPage
              notify={notify}
              initialRuleSetSlug={ruleSetTarget?.slug ?? null}
              initialTab={ruleSetTarget?.tab ?? null}
              onConsumeInitialTarget={() => setRuleSetTarget(null)}
            />
          )}
          {tab === "proxies" && <ProxiesPage notify={notify} />}
          {tab === "profiles" && (
            <ProfilesPage
              notify={notify}
              onInspectProfile={handleInspectProfile}
              onDirtyChange={setProfilesDirty}
            />
          )}
          {tab === "inspector" && (
            <InspectorPage
              initialProfileId={inspectProfileId}
              initialClient={inspectClient}
              notify={notify}
              onOpenRuleSet={handleOpenRuleSet}
            />
          )}
        </main>
      </div>

      <ConfirmDialog
        open={pendingNav !== null}
        title={t("nav.leaveEditorTitle")}
        description={t("nav.leaveEditorDesc")}
        cancelLabel={t("nav.leaveEditorCancel")}
        confirmLabel={t("nav.leaveEditorConfirm")}
        variant="destructive"
        onCancel={() => setPendingNav(null)}
        onConfirm={() => {
          const target = pendingNav;
          setPendingNav(null);
          setProfilesDirty(false);
          if (target) commitNavigation(target.tab, target.params);
        }}
      />

      <ToastContainer
        toasts={toasts}
        announcement={toastAnnouncement}
        onDismiss={dismissToast}
        onPause={pauseToast}
        onResume={resumeToast}
      />
    </div>
  );
}

export default App;
