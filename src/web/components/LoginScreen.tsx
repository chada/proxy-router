import { useState, type FormEvent } from "react";
import { AlertCircle, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { useI18n } from "@web/i18n";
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
import { LanguageSelect } from "@web/components/ui/language-select";
import { ThemeToggle } from "@web/components/ui/theme-toggle";

interface LoginScreenProps {
  appName: string;
  authConfigured: boolean;
  onSuccess: () => void;
}

export function LoginScreen({ appName, authConfigured, onSuccess }: LoginScreenProps) {
  const { t } = useI18n();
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
      setError(err instanceof Error ? err.message : t("login.failed"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-sidebar/60 px-4 py-10">
      <div className="absolute top-4 right-4 flex flex-wrap items-center gap-2">
        <LanguageSelect />
        <ThemeToggle showLabels />
      </div>

      <Card className="w-full max-w-sm">
        <CardHeader className="gap-3 pb-4">
          <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-background text-foreground shadow-xs/5">
            <ShieldCheck className="size-5" />
          </div>
          <div className="space-y-1">
            <CardTitle className="text-lg">{appName}</CardTitle>
            <CardDescription>{t("login.description")}</CardDescription>
          </div>
        </CardHeader>

        <CardPanel className="space-y-4">
          {!authConfigured && (
            <Alert variant="warning">
              <AlertCircle />
              <AlertDescription>
                {t("login.missingSecretsBefore")}
                <code className="font-mono">.dev.vars</code>
                {t("login.missingSecretsMid")}
                <code className="font-mono">wrangler secret put</code>
                {t("login.missingSecretsAfter")}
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
                {t("login.passwordLabel")}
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
                  placeholder={t("login.passwordPlaceholder")}
                  className="pr-10 pl-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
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
              {t("login.submit")}
            </Button>
          </form>
        </CardPanel>
      </Card>
    </div>
  );
}
