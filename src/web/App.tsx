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
import { LoginScreen } from "@web/components/LoginScreen";
import { ToastContainer, type ToastMessage } from "@web/components/Toast";
import { DashboardPage } from "@web/pages/DashboardPage";
import { RulesPage } from "@web/pages/RulesPage";
import { ProxiesPage } from "@web/pages/ProxiesPage";
import { ProfilesPage } from "@web/pages/ProfilesPage";
import { InspectorPage } from "@web/pages/InspectorPage";

type TabKey = "dashboard" | "rules" | "proxies" | "profiles" | "inspector";

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: "dashboard", label: "总览", icon: LayoutDashboard },
  { key: "rules", label: "规则中心", icon: Database },
  { key: "proxies", label: "节点与订阅", icon: Server },
  { key: "profiles", label: "配置方案", icon: Sliders },
  { key: "inspector", label: "预览与调试", icon: FileCode2 },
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
    }, 3200);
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
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-400">
        正在加载 Proxy Router...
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
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-semibold text-slate-50">{auth.appName}</h1>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Cloudflare Workers · Shadowrocket & Clash / OpenClash
              </p>
            </div>
          </div>

          <nav aria-label="主导航" className="flex items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-400 hover:border-slate-700 hover:text-slate-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">退出</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6">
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

      <ToastContainer toasts={toasts} />
    </div>
  );
}

export default App;
