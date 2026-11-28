import type { TargetClient } from "@shared/types";

export interface ConfigSectionLink {
  label: string;
  lineIndex: number;
}

export type PreviewFormatOption = TargetClient | "shadowrocket-nodes" | "surge-nodes" | "qx-nodes";

const KNOWN_CLASH_SECTIONS = new Set([
  "dns",
  "sniffer",
  "proxies",
  "proxy-providers",
  "proxy-groups",
  "rule-providers",
  "rules",
]);

const KNOWN_SINGBOX_SECTIONS = new Set([
  "log",
  "dns",
  "inbounds",
  "outbounds",
  "route",
  "experimental",
]);

const INI_CLIENTS = new Set<TargetClient>(["shadowrocket", "surge", "loon", "quantumultx"]);

export function parseConfigSections(
  content: string,
  format: PreviewFormatOption
): ConfigSectionLink[] {
  if (
    !content ||
    format === "shadowrocket-nodes" ||
    format === "surge-nodes" ||
    format === "qx-nodes"
  ) {
    return [];
  }

  const lines = content.split("\n");
  const sections: ConfigSectionLink[] = [];

  if (INI_CLIENTS.has(format as TargetClient)) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^\[([^\]]+)\]\s*$/);
      if (m) {
        sections.push({ label: `[${m[1]}]`, lineIndex: i });
      }
    }
    return sections;
  }

  if (format === "singbox") {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^\s{2}"([a-zA-Z0-9_-]+)"\s*:\s*/);
      if (m && KNOWN_SINGBOX_SECTIONS.has(m[1])) {
        sections.push({ label: m[1], lineIndex: i });
      }
    }
    return sections;
  }

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([a-zA-Z0-9_-]+):\s*(?:#.*)?$/);
    if (m && KNOWN_CLASH_SECTIONS.has(m[1])) {
      sections.push({ label: m[1], lineIndex: i });
    }
  }
  return sections;
}

export function findMatchingLineIndices(lines: string[], query: string): number[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().includes(q)) {
      matches.push(i);
    }
  }
  return matches;
}
