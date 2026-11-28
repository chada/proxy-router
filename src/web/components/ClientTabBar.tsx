import { useEffect, useRef, type KeyboardEvent } from "react";
import type { TargetClient } from "@shared/types";
import { useI18n } from "@web/i18n";
import { CLIENT_OPTIONS } from "@web/lib/profileUrls";
import { cn } from "@web/lib/utils";
import { ClientIcon } from "@web/components/ClientIcon";

interface ClientTabBarProps {
  value: TargetClient;
  onChange: (client: TargetClient) => void;
  ariaLabel?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Single-row horizontally scrollable tablist for switching between supported proxy clients.
 * Supports roving tabindex, Arrow/Home/End keyboard navigation, scroll-into-view, and
 * scrollability edge fades (scroll-driven CSS animation + IntersectionObserver fallback).
 */
export function ClientTabBar({
  value,
  onChange,
  ariaLabel,
  compact = false,
  className,
}: ClientTabBarProps) {
  const { t } = useI18n();
  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const idx = CLIENT_OPTIONS.findIndex((opt) => opt.id === value);
    const activeEl = idx >= 0 ? tabRefs.current[idx] : null;
    if (activeEl) {
      activeEl.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        container: "nearest",
      } as ScrollIntoViewOptions);
    }
  }, [value]);

  useEffect(() => {
    const scroller = listRef.current;
    if (!scroller) return;
    if (typeof CSS !== "undefined" && CSS.supports("animation-timeline", "scroll()")) return;

    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === first) {
            scroller.classList.toggle("more-start", entry.intersectionRatio < 1);
          } else if (entry.target === last) {
            scroller.classList.toggle("more-end", entry.intersectionRatio < 1);
          }
        }
      },
      { root: scroller, threshold: 1, rootMargin: "1px" }
    );

    observer.observe(first);
    observer.observe(last);
    return () => observer.disconnect();
  }, []);

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex = -1;
    if (e.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % CLIENT_OPTIONS.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + CLIENT_OPTIONS.length) % CLIENT_OPTIONS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = CLIENT_OPTIONS.length - 1;
    }

    if (nextIndex >= 0) {
      e.preventDefault();
      const target = CLIENT_OPTIONS[nextIndex];
      onChange(target.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel ?? t("clients.tabBarAria")}
      className={cn(
        "pr-client-tablist no-scrollbar flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-xl border border-border bg-muted/50 p-1",
        className
      )}
    >
      {CLIENT_OPTIONS.map((opt, idx) => {
        const selected = value === opt.id;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(opt.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "pr-client-tab relative flex flex-none cursor-pointer items-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              compact ? "px-2.5 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs",
              selected
                ? "bg-background text-foreground shadow-xs/5 ring-1 ring-border dark:bg-input/64"
                : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
            )}
          >
            <ClientIcon
              client={opt.id}
              className={cn(
                compact ? "size-3" : "size-3.5",
                selected ? "opacity-100" : "opacity-80"
              )}
            />
            <span>{compact ? opt.shortLabel : opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
