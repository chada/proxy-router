import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemeMode } from "@web/lib/theme";
import { cn } from "@web/lib/utils";

interface ThemeToggleProps {
  className?: string;
  showLabels?: boolean;
}

export function ThemeToggle({ className, showLabels = false }: ThemeToggleProps) {
  const { theme, systemTheme, setTheme } = useTheme();

  const systemHint = systemTheme === "dark" ? "当前深色" : "当前浅色";

  const options: Array<{
    value: ThemeMode;
    label: string;
    title: string;
    icon: typeof Sun;
  }> = [
    {
      value: "system",
      label: "系统",
      title: `跟随系统（${systemHint}）`,
      icon: Monitor,
    },
    {
      value: "light",
      label: "浅色",
      title: "浅色模式",
      icon: Sun,
    },
    {
      value: "dark",
      label: "深色",
      title: "深色模式",
      icon: Moon,
    },
  ];

  return (
    <div
      role="radiogroup"
      aria-label="外观主题"
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/72 p-0.5",
        className
      )}
    >
      {options.map(({ value, label, title, icon: Icon }) => {
        const active = theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            title={title}
            aria-label={title}
            onClick={() => setTheme(value)}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-background text-foreground shadow-xs/5 ring-1 ring-border dark:bg-input/64"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {showLabels && <span>{label}</span>}
          </button>
        );
      })}
    </div>
  );
}
