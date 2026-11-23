import { useCallback, useEffect, useState } from "react";
import {
  Database,
  FileCode2,
  LayoutDashboard,
  LogOut,
  Server,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { api, type AuthState } from "@web/lib/api";
import { cn } from "@web/lib/utils";
import { Button } from "@web/components/ui/button";
import { Spinner } from "@web/components/ui/spinner";
import { ThemeToggle } from "@web/components/ui/theme-toggle";
import { LoginScreen } from "@web/components/LoginScreen";
import { ToastContainer, type ToastMessage } from "@web/components/Toast";
import { DashboardPage } from "@web/pages/DashboardPage";
import { RulesPage } from "@web/pages/RulesPage";
import { ProxiesPage } from "@web/pages/ProxiesPage";
import { ProfilesPage } from "@web/pages/ProfilesPage";
import { InspectorPage } from "@web/pages/InspectorPage";

type TabKey = "dashboard" | "rules" | "proxies" | "profiles" | "inspector";

const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  desc: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "dashboard", label: "总览", desc: "快速订阅、同步状态与系统指标", icon: LayoutDashboard },
  { key: "rules", label: "规则中心", desc: "上游规则聚合、Patch 精修与缓存预览", icon: Database },
  { key: "proxies", label: "节点与订阅", desc: "机场订阅拉取、自建节点与整合节点池", icon: Server },
  { key: "profiles", label: "配置方案", desc: "多端策略组编排、分流顺序与编译参数", icon: Sliders },
  { key: "inspector", label: "预览与调试", desc: "实时配置输出与规则命中测试器", icon: FileCode2 },
];

export function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [tab, setTab] = useState<TabKey>("dashboard");
  const [inspectProfileId, setInspectProfileId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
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

  async function handleLogout() {
    await api.auth.logout();
    setAuth((prev) => (prev ? { ...prev, authenticated: false } : null));
  }

  if (!auth) {
    return (
      <div className="flex min-h-svh items-center justify-center gap-2 bg-background text-sm text-muted-foreground">
        <Spinner className="size-4" />
        <span>正在加载 Proxy Router...</span>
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

  const activeNav = NAV_ITEMS.find((item) => item.key === tab) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-svh w-full bg-background text-foreground">
      {/* Desktop coss-ui Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
          <div className="flex size-8 items-center justify-center rounded-lg border border-border bg-background text-foreground shadow-xs/5">
            <ShieldCheck className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate font-heading text-sm font-semibold text-foreground">
              {auth.appName}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              Clash · Shadowrocket
            </div>
          </div>
        </div>

        <nav aria-label="侧边导航" className="flex-1 space-y-1 p-2.5">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-xs/5 ring-1 ring-sidebar-border"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className={cn("size-4 shrink-0", active ? "text-foreground" : "opacity-75")} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-2.5 border-t border-sidebar-border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">主题</span>
            <ThemeToggle />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            className="w-full justify-start"
          >
            <LogOut className="size-3.5" />
            退出登录
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-7 items-center justify-center rounded-lg border border-border bg-card text-foreground shadow-xs/5 lg:hidden">
                <ShieldCheck className="size-4" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate font-heading text-sm font-semibold text-foreground sm:text-base">
                  {activeNav.label}
                </h1>
                <p className="hidden truncate text-xs text-muted-foreground sm:block">
                  {activeNav.desc}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <ThemeToggle className="lg:hidden" />
              <ThemeToggle showLabels className="hidden lg:inline-flex" />
              <Button
                variant="outline"
                size="icon-sm"
                onClick={handleLogout}
                aria-label="退出登录"
                className="lg:hidden"
              >
                <LogOut className="size-3.5" />
              </Button>
            </div>
          </div>

          {/* Mobile Horizontal Nav */}
          <nav
            aria-label="移动端导航"
            className="flex items-center gap-1 overflow-x-auto border-t border-border/60 px-3 py-1.5 lg:hidden"
          >
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  <Icon className="size-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </header>

        {/* Page Container */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
          {tab === "dashboard" && (
            <DashboardPage
              notify={notify}
              onInspectProfile={(id) => {
                setInspectProfileId(id);
                setTab("inspector");
              }}
            />
          )}
          {tab === "rules" && <RulesPage notify={notify} />}
          {tab === "proxies" && <ProxiesPage notify={notify} />}
          {tab === "profiles" && <ProfilesPage notify={notify} />}
          {tab === "inspector" && (
            <InspectorPage initialProfileId={inspectProfileId} notify={notify} />
          )}
        </main>
      </div>

      <ToastContainer toasts={toasts} />
    </div>
  );
}

export default App;
