import type { TargetClient } from "@shared/types";
import type { TranslationKey } from "@web/i18n";

export interface ClientOptionMeta {
  id: TargetClient;
  label: string;
  shortLabel: string;
  desc: string;
  descKey: TranslationKey;
  ext: string;
}

export const CLIENT_OPTIONS: ClientOptionMeta[] = [
  {
    id: "clash",
    label: "Clash / Mihomo",
    shortLabel: "Clash",
    desc: "Desktop (.yaml)",
    descKey: "clients.clash.desc",
    ext: "clash.yaml",
  },
  {
    id: "openclash",
    label: "OpenClash",
    shortLabel: "OpenClash",
    desc: "OpenWrt Router (.yaml)",
    descKey: "clients.openclash.desc",
    ext: "openclash.yaml",
  },
  {
    id: "shadowrocket",
    label: "ShadowRocket",
    shortLabel: "ShadowRocket",
    desc: "iOS / macOS (.conf)",
    descKey: "clients.shadowrocket.desc",
    ext: "shadowrocket.conf",
  },
  {
    id: "surge",
    label: "Surge",
    shortLabel: "Surge",
    desc: "iOS / macOS (.conf)",
    descKey: "clients.surge.desc",
    ext: "surge.conf",
  },
  {
    id: "loon",
    label: "Loon",
    shortLabel: "Loon",
    desc: "iOS / macOS (.conf)",
    descKey: "clients.loon.desc",
    ext: "loon.conf",
  },
  {
    id: "quantumultx",
    label: "Quantumult X",
    shortLabel: "QuanX",
    desc: "iOS / macOS (.conf)",
    descKey: "clients.quantumultx.desc",
    ext: "qx.conf",
  },
  {
    id: "singbox",
    label: "sing-box",
    shortLabel: "sing-box",
    desc: "Cross-platform JSON (.json)",
    descKey: "clients.singbox.desc",
    ext: "sing-box.json",
  },
];

export function getClientOption(client: TargetClient): ClientOptionMeta {
  return CLIENT_OPTIONS.find((item) => item.id === client) ?? CLIENT_OPTIONS[0];
}

export function getProfileSubscribeUrl(token: string, client: TargetClient): string {
  const option = getClientOption(client);
  return `${window.location.origin}/sub/${token}/${option.ext}`;
}

export function getProfileNodesUrl(token: string): string {
  return `${window.location.origin}/sub/${token}/nodes`;
}

export function getProfileSurgeNodesUrl(token: string): string {
  return `${window.location.origin}/sub/${token}/surge-nodes.list`;
}

export function getProfileQxNodesUrl(token: string): string {
  return `${window.location.origin}/sub/${token}/qx-nodes.txt`;
}
