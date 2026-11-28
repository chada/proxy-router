import { useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { api } from "@web/lib/api";
import { Alert, AlertDescription } from "@web/components/ui/alert";
import { Button } from "@web/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardPanel,
  CardTitle,
} from "@web/components/ui/card";
import { Input } from "@web/components/ui/input";
import { ThemeToggle } from "@web/components/ui/theme-toggle";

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
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-sidebar/60 px-4 py-10">
      <div className="absolute top-4 right-4">
        <ThemeToggle showLabels />
      </div>

      <Card className="w-full max-w-sm">
        <CardHeader className="gap-3 pb-4">
          <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-background text-foreground shadow-xs/5">
            <ShieldCheck className="size-5" />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-lg">{appName}</CardTitle>
            <CardDescription>
              多端代理分流与订阅编排中心（Clash / OpenClash / ShadowRocket / Surge / Loon / QuanX / sing-box）
            </CardDescription>
          </div>
        </CardHeader>

        <CardPanel className="space-y-4">
          {!authConfigured && (
            <Alert variant="warning">
              <AlertCircle />
              <AlertDescription>
                检测到安全密钥尚未完整配置。本地开发请配置{" "}
                <code className="font-mono">.dev.vars</code>；线上部署请执行{" "}
                <code className="font-mono">wrangler secret put</code>。
              </AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="text"
              name="username"
              autoComplete="username"
              defaultValue="admin"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />

            <div className="space-y-1.5">
              <label
                htmlFor="admin-password"
                className="block text-xs font-medium text-foreground"
              >
                管理员密码
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="admin-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  size="lg"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入 ADMIN_PASSWORD"
                  className="pr-10 pl-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {error && (
              <Alert variant="error">
                <AlertCircle />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <Button type="submit" size="lg" loading={loading} className="w-full">
              登录管理后台
            </Button>
          </form>
        </CardPanel>
      </Card>
    </div>
  );
}
