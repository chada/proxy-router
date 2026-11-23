import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { api } from "@web/lib/api";

interface LoginScreenProps {
  appName: string;
  authConfigured: boolean;
  onSuccess: () => void;
}

export function LoginScreen({ appName, authConfigured, onSuccess }: LoginScreenProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.auth.login(password);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-50">{appName}</h1>
            <p className="text-sm text-slate-400">Shadowrocket & Clash / OpenClash 配置中心</p>
          </div>
        </div>

        {!authConfigured && (
          <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            检测到环境变量 <code className="font-mono">ADMIN_PASSWORD</code> 尚未配置。本地开发请复制{" "}
            <code className="font-mono">.dev.vars.example</code> 为{" "}
            <code className="font-mono">.dev.vars</code>；线上部署请运行{" "}
            <code className="font-mono">wrangler secret put ADMIN_PASSWORD</code>。
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Hidden username hint for password managers */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            defaultValue="admin"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
          />

          <div>
            <label
              htmlFor="admin-password"
              className="mb-1.5 block text-sm font-medium text-slate-300"
            >
              管理员密码
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                id="admin-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                enterKeyHint="done"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入 ADMIN_PASSWORD"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2.5 pr-11 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "验证中..." : "登录管理后台"}
          </button>
        </form>
      </div>
    </div>
  );
}
