import { Globe } from "lucide-react";
import { LOCALE_META, SUPPORTED_LOCALES, useI18n, type Locale } from "@web/i18n";
import { Select } from "@web/components/ui/input";
import { cn } from "@web/lib/utils";

interface LanguageSelectProps {
  compact?: boolean;
  className?: string;
}

export function LanguageSelect({ compact = false, className }: LanguageSelectProps) {
  const { locale, setLocale, t } = useI18n();

  return (
    <div className={cn("relative inline-flex items-center", className)}>
      <Globe
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
          compact ? "left-2 size-3.5" : "left-2.5 size-3.5"
        )}
        aria-hidden="true"
      />
      <Select
        size="sm"
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
        aria-label={t("language.ariaLabel")}
        className={cn(
          "h-8 w-auto text-xs font-medium",
          compact ? "pr-6 pl-7" : "pr-7 pl-8"
        )}
      >
        {SUPPORTED_LOCALES.map((loc) => (
          <option key={loc} value={loc}>
            {compact ? LOCALE_META[loc].shortLabel : LOCALE_META[loc].label}
          </option>
        ))}
      </Select>
    </div>
  );
}
