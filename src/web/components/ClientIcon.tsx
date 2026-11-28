import type { TargetClient } from "@shared/types";
import { cn } from "@web/lib/utils";

interface ClientIconProps {
  client: TargetClient;
  className?: string;
}

const CLIENT_ICON_COLOR: Record<TargetClient, string> = {
  clash: "text-blue-600 dark:text-blue-400",
  openclash: "text-sky-600 dark:text-sky-400",
  shadowrocket: "text-indigo-600 dark:text-indigo-400",
  surge: "text-cyan-600 dark:text-cyan-400",
  loon: "text-teal-600 dark:text-teal-400",
  quantumultx: "text-violet-600 dark:text-violet-400",
  singbox: "text-amber-600 dark:text-amber-400",
};

/**
 * Renders a crisp monochrome/brand-tinted vector emblem for each supported proxy client.
 */
export function ClientIcon({ client, className }: ClientIconProps) {
  const classes = cn("size-3.5 shrink-0", CLIENT_ICON_COLOR[client], className);

  switch (client) {
    case "clash":
      // Stylized geometric cat/shield emblem inspired by Clash/Mihomo
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <path d="M5 9V4.5l3.5 2.7a7.8 7.8 0 0 1 7 0L19 4.5V9a7.5 7.5 0 0 1-7 11.5A7.5 7.5 0 0 1 5 9Z" />
          <path d="M9.5 11.5v.5" />
          <path d="M14.5 11.5v.5" />
          <path d="M10.5 14.5l1.5 1 1.5-1" />
        </svg>
      );
    case "openclash":
      // Router gateway with dual antennas & routing arc
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <rect x="3" y="13" width="18" height="7" rx="2" />
          <path d="M7.5 13V8.5" />
          <path d="M16.5 13V6.5" />
          <path d="M5 6.5a3.5 3.5 0 0 1 5 0" />
          <path d="M7 16.5h2" />
          <path d="M12.5 16.5h.01" />
          <path d="M16.5 16.5h.01" />
        </svg>
      );
    case "shadowrocket":
      // Angled rocket silhouette
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <path d="M12 2.5c3.5 2.5 5 6.2 5 10.2l-2.3 2.3H9.3L7 12.7c0-4 1.5-7.7 5-10.2Z" />
          <circle cx="12" cy="9.5" r="1.5" />
          <path d="M7 12.5 4.5 15v3l3-1.2" />
          <path d="M17 12.5 19.5 15v3l-3-1.2" />
          <path d="M10.5 18.5 12 21.5l1.5-3" />
        </svg>
      );
    case "surge":
      // Dynamic ocean surge / lightning crest
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <path d="M3 16c2.5-5 6.5-8.5 12-9.5-2.2 2.4-2.5 5.2.5 6.5 2.2 1 4.2.2 5.5-1.5" />
          <path d="M3 19.5c3-1.2 6-1.2 9 0s6 1.2 9 0" />
          <path d="M13 4.5 17.5 3l-1.2 4.2" />
        </svg>
      );
    case "loon":
      // Minimalist hot-air balloon / droplet contour
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <path d="M12 3a6.5 6.5 0 0 0-6.5 6.5c0 3.7 2.8 6.4 4.4 7.7h4.2c1.6-1.3 4.4-4 4.4-7.7A6.5 6.5 0 0 0 12 3Z" />
          <path d="M12 3v14.2" />
          <path d="M9.8 20.5h4.4" />
        </svg>
      );
    case "quantumultx":
      // Geometric interlocking X prism
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <path d="M4.5 5.5 19.5 18.5" />
          <path d="M19.5 5.5 4.5 18.5" />
          <path d="M9.5 5.5h5" />
          <path d="M9.5 18.5h5" />
        </svg>
      );
    case "singbox":
      // Isometric 3D box
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={classes}>
          <path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4L12 2.8Z" />
          <path d="M12 21.2V12" />
          <path d="M20 7.4 12 12 4 7.4" />
        </svg>
      );
  }
}
