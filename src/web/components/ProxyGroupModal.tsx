import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  Layers,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  LOAD_BALANCE_STRATEGIES,
  type LoadBalanceStrategy,
  type ProxyGroupConfig,
  type ProxyGroupType,
} from "@shared/types";
import {
  hasValidationErrors,
  testNodeMatchesGroupRegex,
  validateProxyGroup,
  type ProxyGroupValidationErrors,
  type ProxyGroupValidationMessages,
} from "@shared/proxyGroupValidation";
import { useI18n, type TranslationKey } from "@web/i18n";
import type { AggregatedNodesResponse, ProxySourceListItem } from "@web/lib/api";
import { cn } from "@web/lib/utils";
import { Alert, AlertDescription } from "@web/components/ui/alert";
import { Badge } from "@web/components/ui/badge";
import { Button } from "@web/components/ui/button";
import { Input, Select } from "@web/components/ui/input";

interface ProxyGroupModalProps {
  open: boolean;
  editingIndex: number | null;
  initialGroup: ProxyGroupConfig | null;
  allGroups: ProxyGroupConfig[];
  proxySources: ProxySourceListItem[];
  poolNodes: AggregatedNodesResponse["nodes"];
  onSave: (group: ProxyGroupConfig, editingIndex: number | null) => void;
  onClose: () => void;
}

const GROUP_TYPE_META: Array<{
  type: ProxyGroupType;
  labelKey: TranslationKey;
  descKey: TranslationKey;
}> = [
  { type: "select", labelKey: "proxyGroupModal.types.select.label", descKey: "proxyGroupModal.types.select.desc" },
  { type: "url-test", labelKey: "proxyGroupModal.types.urlTest.label", descKey: "proxyGroupModal.types.urlTest.desc" },
  { type: "fallback", labelKey: "proxyGroupModal.types.fallback.label", descKey: "proxyGroupModal.types.fallback.desc" },
  { type: "load-balance", labelKey: "proxyGroupModal.types.loadBalance.label", descKey: "proxyGroupModal.types.loadBalance.desc" },
];

const STRATEGY_LABEL_KEYS: Record<
  LoadBalanceStrategy,
  { titleKey: TranslationKey; hintKey: TranslationKey }
> = {
  "consistent-hashing": {
    titleKey: "proxyGroupModal.strategies.consistentHashing.title",
    hintKey: "proxyGroupModal.strategies.consistentHashing.hint",
  },
  "sticky-sessions": {
    titleKey: "proxyGroupModal.strategies.stickySessions.title",
    hintKey: "proxyGroupModal.strategies.stickySessions.hint",
  },
  "round-robin": {
    titleKey: "proxyGroupModal.strategies.roundRobin.title",
    hintKey: "proxyGroupModal.strategies.roundRobin.hint",
  },
};

const REGION_FILTER_PRESETS: Array<{ labelKey: TranslationKey; regex: string }> = [
  { labelKey: "proxyGroupModal.regions.hk", regex: "(?i)🇭🇰|港|HK|Hong\\s?Kong" },
  { labelKey: "proxyGroupModal.regions.tw", regex: "(?i)🇹🇼|台|TW|Taiwan|Taipei|台北|高雄" },
  { labelKey: "proxyGroupModal.regions.jp", regex: "(?i)🇯🇵|日本|日区|JP|Japan|Tokyo|Osaka|大阪" },
  { labelKey: "proxyGroupModal.regions.sg", regex: "(?i)🇸🇬|新|SG|Singapore|狮城" },
  {
    labelKey: "proxyGroupModal.regions.us",
    regex:
      "(?i)🇺🇸|美|US|United\\s?States|America|纽约|洛杉矶|圣何塞|西雅图|凤凰城|硅谷|达拉斯|芝加哥|Los\\s?Angeles|San\\s?Jose|Seattle|New\\s?York|Phoenix|Silicon",
  },
  {
    labelKey: "proxyGroupModal.regions.eu",
    regex:
      "(?i)🇬🇧|🇩🇪|🇫🇷|🇳🇱|🇪🇺|欧|英|德|法|荷|UK|DE|FR|NL|Germany|London|Frankfurt|Europe|伦敦|法兰克福|阿姆斯特丹|巴黎",
  },
  {
    labelKey: "proxyGroupModal.regions.ai",
    regex:
      "(?i)🇺🇸|美|US|United\\s?States|America|纽约|洛杉矶|圣何塞|西雅图|凤凰城|硅谷|SG|JP|AI|住宅|Clean",
  },
];

const DEFAULT_EXCLUDE_JUNK = "(?i)过期|剩余|官网|流量|重置|套餐|到期|通知|群组|频道";

function createEmptyGroup(): ProxyGroupConfig {
  return {
    name: "",
    type: "select",
    proxies: [],
    useProviders: [],
    sourceIds: [],
    includeAllProxies: false,
    filter: "",
    excludeFilter: "",
    url: "https://www.gstatic.com/generate_204",
    interval: 300,
    tolerance: 50,
    strategy: "consistent-hashing",
    lazy: true,
    hidden: false,
  };
}

export function ProxyGroupModal({
  open,
  editingIndex,
  initialGroup,
  allGroups,
  proxySources,
  poolNodes,
  onSave,
  onClose,
}: ProxyGroupModalProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const excludeInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const intervalInputRef = useRef<HTMLInputElement>(null);
  const toleranceInputRef = useRef<HTMLInputElement>(null);

  const titleId = useId();
  const baseId = useId();

  const [form, setForm] = useState<ProxyGroupConfig>(createEmptyGroup);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const [nodeQuery, setNodeQuery] = useState("");
  const [nodeSourceFilter, setNodeSourceFilter] = useState("all");
  const [nodeProtoFilter, setNodeProtoFilter] = useState("all");

  useEffect(() => {
    if (open) {
      const base = initialGroup ? structuredClone(initialGroup) : createEmptyGroup();
      setForm({
        ...createEmptyGroup(),
        ...base,
        proxies: [...(base.proxies ?? [])],
        sourceIds: [...(base.sourceIds ?? [])],
        useProviders: [...(base.useProviders ?? [])],
        url: base.url || "https://www.gstatic.com/generate_204",
        interval: base.interval ?? 300,
        tolerance: base.tolerance ?? 50,
        strategy: base.strategy ?? "consistent-hashing",
        lazy: base.lazy ?? true,
        hidden: base.hidden ?? false,
      });
      setTouched({});
      setSubmitted(false);
      setLiveAnnouncement("");
      setNodeQuery("");
      setNodeSourceFilter("all");
      setNodeProtoFilter("all");
    }
  }, [open, initialGroup]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointerup", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointerup", onUp);
    };
  }, []);

  const validationMessages = useMemo<ProxyGroupValidationMessages>(
    () => ({
      regexTooLong: (max) => t("proxyGroupModal.validation.regexTooLong", { max }),
      regexControlChars: t("proxyGroupModal.validation.regexControlChars"),
      regexBackref: t("proxyGroupModal.validation.regexBackref"),
      regexLookaround: t("proxyGroupModal.validation.regexLookaround"),
      regexNestedQuantifier: t("proxyGroupModal.validation.regexNestedQuantifier"),
      regexAdjacentQuantifier: t("proxyGroupModal.validation.regexAdjacentQuantifier"),
      regexInvalid: t("proxyGroupModal.validation.regexInvalid"),
      nameRequired: t("proxyGroupModal.validation.nameRequired"),
      nameTooLong: t("proxyGroupModal.validation.nameTooLong"),
      nameControlChars: t("proxyGroupModal.validation.nameControlChars"),
      nameComma: t("proxyGroupModal.validation.nameComma"),
      nameReserved: (name) => t("proxyGroupModal.validation.nameReserved", { name }),
      nameDuplicate: (name) => t("proxyGroupModal.validation.nameDuplicate", { name }),
      filterInvalid: (reason) => t("proxyGroupModal.validation.filterInvalid", { reason }),
      excludeInvalid: (reason) => t("proxyGroupModal.validation.excludeInvalid", { reason }),
      urlRequired: t("proxyGroupModal.validation.urlRequired"),
      urlScheme: t("proxyGroupModal.validation.urlScheme"),
      urlInvalid: t("proxyGroupModal.validation.urlInvalid"),
      intervalRange: t("proxyGroupModal.validation.intervalRange"),
      toleranceRange: t("proxyGroupModal.validation.toleranceRange"),
      membersRequired: t("proxyGroupModal.validation.membersRequired"),
      cycle: (cycle) => t("proxyGroupModal.validation.cycle", { cycle }),
    }),
    [t]
  );

  const errors: ProxyGroupValidationErrors = useMemo(
    () => validateProxyGroup(form, allGroups, editingIndex, validationMessages),
    [form, allGroups, editingIndex, validationMessages]
  );

  const showError = (field: keyof ProxyGroupValidationErrors): string | undefined => {
    if (!errors[field]) return undefined;
    if (submitted || touched[field]) return errors[field];
    return undefined;
  };

  function markTouched(field: keyof ProxyGroupValidationErrors) {
    setTouched((prev) => ({ ...prev, [field]: true }));
    if (errors[field]) {
      setLiveAnnouncement(errors[field] || "");
    }
  }

  const otherGroupNames = useMemo(
    () =>
      allGroups
        .filter((_, idx) => idx !== editingIndex)
        .map((g) => g.name)
        .filter((n) => n !== form.name.trim()),
    [allGroups, editingIndex, form.name]
  );

  const builtInPolicies = ["DIRECT", "REJECT"];

  const allProtocols = useMemo(
    () => Array.from(new Set(poolNodes.map((n) => n.type))).sort(),
    [poolNodes]
  );

  const filteredPickerNodes = useMemo(() => {
    const q = nodeQuery.trim().toLowerCase();
    return poolNodes.filter((n) => {
      if (nodeSourceFilter !== "all" && n.sourceId !== nodeSourceFilter) return false;
      if (nodeProtoFilter !== "all" && n.type !== nodeProtoFilter) return false;
      if (q) {
        return (
          n.name.toLowerCase().includes(q) ||
          n.server.toLowerCase().includes(q) ||
          n.sourceName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [poolNodes, nodeQuery, nodeSourceFilter, nodeProtoFilter]);

  const dynamicMatchedNodes = useMemo(() => {
    if (errors.filter || errors.excludeFilter) return [];
    const hasSourceScope = (form.sourceIds ?? []).length > 0;
    const shouldIncludePool =
      form.includeAllProxies ||
      Boolean((form.filter ?? "").trim()) ||
      hasSourceScope ||
      form.type !== "select";

    if (!shouldIncludePool) return [];

    return poolNodes
      .filter((item) => {
        if (hasSourceScope && !form.sourceIds!.includes(item.sourceId)) return false;
        return testNodeMatchesGroupRegex(item.name, form.filter, form.excludeFilter);
      })
      .map((item) => item.name);
  }, [
    poolNodes,
    form.sourceIds,
    form.includeAllProxies,
    form.filter,
    form.excludeFilter,
    form.type,
    errors.filter,
    errors.excludeFilter,
  ]);

  const effectiveMembers = useMemo(() => {
    const list = [...(form.proxies ?? [])];
    for (const nodeName of dynamicMatchedNodes) {
      if (!list.includes(nodeName)) list.push(nodeName);
    }
    return list;
  }, [form.proxies, dynamicMatchedNodes]);

  function toggleExplicitMember(memberName: string) {
    setTouched((prev) => ({ ...prev, members: true, cycle: true }));
    setForm((prev) => {
      const exists = prev.proxies.includes(memberName);
      return {
        ...prev,
        proxies: exists
          ? prev.proxies.filter((p) => p !== memberName)
          : [...prev.proxies, memberName],
      };
    });
  }

  function moveExplicitMember(index: number, delta: -1 | 1) {
    setForm((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.proxies.length) return prev;
      const next = [...prev.proxies];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return { ...prev, proxies: next };
    });
  }

  function selectAllFilteredNodes() {
    setTouched((prev) => ({ ...prev, members: true }));
    setForm((prev) => {
      const next = [...prev.proxies];
      for (const n of filteredPickerNodes) {
        if (!next.includes(n.name)) next.push(n.name);
      }
      return { ...prev, proxies: next };
    });
  }

  function deselectAllFilteredNodes() {
    const removeSet = new Set(filteredPickerNodes.map((n) => n.name));
    setForm((prev) => ({
      ...prev,
      proxies: prev.proxies.filter((p) => !removeSet.has(p)),
    }));
  }

  function toggleSourceId(sourceId: string) {
    setTouched((prev) => ({ ...prev, members: true }));
    setForm((prev) => {
      const curr = prev.sourceIds ?? [];
      const next = curr.includes(sourceId)
        ? curr.filter((id) => id !== sourceId)
        : [...curr, sourceId];
      return { ...prev, sourceIds: next };
    });
  }

  function handleDialogClose() {
    const dialog = dialogRef.current;
    if (dialog) dialog.returnValue = "";
    onClose();
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);

    if (hasValidationErrors(errors)) {
      if (errors.name) nameInputRef.current?.focus();
      else if (errors.url) urlInputRef.current?.focus();
      else if (errors.interval) intervalInputRef.current?.focus();
      else if (errors.tolerance) toleranceInputRef.current?.focus();
      else if (errors.filter) filterInputRef.current?.focus();
      else if (errors.excludeFilter) excludeInputRef.current?.focus();

      const firstErr = Object.values(errors).find(Boolean) || t("proxyGroupModal.validationFailedFallback");
      setLiveAnnouncement(firstErr);
      return;
    }

    const cleaned: ProxyGroupConfig = {
      ...form,
      name: form.name.trim(),
      filter: (form.filter ?? "").trim(),
      excludeFilter: (form.excludeFilter ?? "").trim(),
      url: (form.url ?? "https://www.gstatic.com/generate_204").trim(),
      interval: Number(form.interval ?? 300),
      tolerance: Number(form.tolerance ?? 50),
    };

    onSave(cleaned, editingIndex);
    dialogRef.current?.close();
  }

  const nameErr = showError("name");
  const filterErr = showError("filter");
  const excludeErr = showError("excludeFilter");
  const urlErr = showError("url");
  const intervalErr = showError("interval");
  const toleranceErr = showError("tolerance");
  const membersErr = showError("members");
  const cycleErr = showError("cycle");

  const isHealthCheckType = form.type !== "select";

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={handleDialogClose}
      className="m-auto max-h-[90vh] w-[min(96vw,54rem)] overflow-hidden rounded-2xl border border-border bg-popover p-0 text-popover-foreground shadow-xl"
    >
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
        <div>
          <h2 id={titleId} className="font-heading text-base font-semibold text-foreground">
            {editingIndex === null
              ? t("proxyGroupModal.createTitle")
              : t("proxyGroupModal.editTitle", { name: initialGroup?.name ?? "" })}
          </h2>
          <p className="text-xs text-muted-foreground">{t("proxyGroupModal.subtitle")}</p>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => dialogRef.current?.close()}
          aria-label={t("common.closeDialog")}
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* Scrollable Body */}
      <form
        id={`${baseId}-form`}
        noValidate
        onSubmit={handleSubmit}
        className="flex-1 space-y-5 overflow-y-auto px-5 py-5"
      >
        {/* 1. Basic Info */}
        <section className="space-y-4">
          <div className="grid gap-4 md:grid-cols-12">
            <div className="md:col-span-6">
              <label
                htmlFor={`${baseId}-name`}
                className="mb-1 block text-xs font-medium text-foreground"
              >
                {t("proxyGroupModal.nameLabel")} <span className="text-destructive">*</span>
              </label>
              <span id={`${baseId}-name-hint`} className="mb-1.5 block text-[11px] text-muted-foreground">
                {t("proxyGroupModal.nameHint")}
              </span>
              <Input
                ref={nameInputRef}
                id={`${baseId}-name`}
                type="text"
                required
                maxLength={60}
                autoFocus
                placeholder={t("proxyGroupModal.namePlaceholder")}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                onBlur={() => markTouched("name")}
                aria-invalid={nameErr ? "true" : "false"}
                aria-describedby={
                  nameErr ? `${baseId}-name-hint ${baseId}-name-err` : `${baseId}-name-hint`
                }
                className="pr-field"
              />
              {nameErr && (
                <p
                  id={`${baseId}-name-err`}
                  className="mt-1 flex items-center gap-1 text-xs text-destructive-foreground"
                >
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("proxyGroupModal.errorPrefix", { error: nameErr })}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col justify-end gap-2 md:col-span-6">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={Boolean(form.hidden)}
                  onChange={(e) => setForm({ ...form, hidden: e.target.checked })}
                />
                <span>
                  <strong className="font-semibold">hidden</strong> — {t("proxyGroupModal.hiddenDesc")}
                </span>
              </label>
              {isHealthCheckType && (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
                  <input
                    type="checkbox"
                    checked={form.lazy !== false}
                    onChange={(e) => setForm({ ...form, lazy: e.target.checked })}
                  />
                  <span>
                    <strong className="font-semibold">lazy</strong> — {t("proxyGroupModal.lazyDesc")}
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* Strategy Type */}
          <div>
            <span className="mb-1.5 block text-xs font-medium text-foreground">
              {t("proxyGroupModal.strategyType")}
            </span>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {GROUP_TYPE_META.map((item) => {
                const active = form.type === item.type;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => setForm({ ...form, type: item.type })}
                    className={cn(
                      "cursor-pointer rounded-xl border p-2.5 text-left transition-all",
                      active
                        ? "border-foreground/40 bg-accent text-foreground shadow-xs/5 ring-1 ring-foreground/15"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/20 hover:text-foreground"
                    )}
                  >
                    <div className="text-xs font-semibold text-foreground">{t(item.labelKey)}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {t(item.descKey)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* 2. Health Check Settings */}
        {isHealthCheckType && (
          <section className="space-y-3 rounded-xl border border-border bg-muted/32 p-4">
            <h3 className="text-xs font-semibold tracking-wide text-foreground uppercase">
              {t("proxyGroupModal.healthCheckTitle", { type: form.type })}
            </h3>

            <div className="grid gap-3 md:grid-cols-12">
              <div className="md:col-span-6">
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor={`${baseId}-url`} className="text-xs font-medium text-foreground">
                    {t("proxyGroupModal.testUrlLabel")} <span className="text-destructive">*</span>
                  </label>
                  <div className="flex gap-1">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        setForm({ ...form, url: "https://www.gstatic.com/generate_204" })
                      }
                    >
                      gstatic
                    </Button>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        setForm({ ...form, url: "https://cp.cloudflare.com/generate_204" })
                      }
                    >
                      cloudflare
                    </Button>
                  </div>
                </div>
                <span id={`${baseId}-url-hint`} className="mb-1 block text-[11px] text-muted-foreground">
                  {t("proxyGroupModal.testUrlHint")}
                </span>
                <Input
                  ref={urlInputRef}
                  id={`${baseId}-url`}
                  type="url"
                  size="sm"
                  required
                  value={form.url ?? ""}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  onBlur={() => markTouched("url")}
                  aria-invalid={urlErr ? "true" : "false"}
                  aria-describedby={
                    urlErr ? `${baseId}-url-hint ${baseId}-url-err` : `${baseId}-url-hint`
                  }
                  className="pr-field font-mono"
                />
                {urlErr && (
                  <p
                    id={`${baseId}-url-err`}
                    className="mt-1 flex items-center gap-1 text-xs text-destructive-foreground"
                  >
                    <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("proxyGroupModal.errorPrefix", { error: urlErr })}</span>
                  </p>
                )}
              </div>

              <div className="md:col-span-3">
                <label
                  htmlFor={`${baseId}-interval`}
                  className="mb-1 block text-xs font-medium text-foreground"
                >
                  {t("proxyGroupModal.intervalLabel")} <span className="text-destructive">*</span>
                </label>
                <span
                  id={`${baseId}-interval-hint`}
                  className="mb-1 block text-[11px] text-muted-foreground"
                >
                  {t("proxyGroupModal.intervalHint")}
                </span>
                <Input
                  ref={intervalInputRef}
                  id={`${baseId}-interval`}
                  type="number"
                  size="sm"
                  min={30}
                  max={86400}
                  step={1}
                  required
                  value={form.interval ?? 300}
                  onChange={(e) => setForm({ ...form, interval: Number(e.target.value) })}
                  onBlur={() => markTouched("interval")}
                  aria-invalid={intervalErr ? "true" : "false"}
                  aria-describedby={
                    intervalErr
                      ? `${baseId}-interval-hint ${baseId}-interval-err`
                      : `${baseId}-interval-hint`
                  }
                  className="pr-field font-mono"
                />
                {intervalErr && (
                  <p
                    id={`${baseId}-interval-err`}
                    className="mt-1 flex items-center gap-1 text-xs text-destructive-foreground"
                  >
                    <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("proxyGroupModal.errorPrefix", { error: intervalErr })}</span>
                  </p>
                )}
              </div>

              {form.type === "url-test" && (
                <div className="md:col-span-3">
                  <label
                    htmlFor={`${baseId}-tolerance`}
                    className="mb-1 block text-xs font-medium text-foreground"
                  >
                    {t("proxyGroupModal.toleranceLabel")}
                  </label>
                  <span
                    id={`${baseId}-tolerance-hint`}
                    className="mb-1 block text-[11px] text-muted-foreground"
                  >
                    {t("proxyGroupModal.toleranceHint")}
                  </span>
                  <Input
                    ref={toleranceInputRef}
                    id={`${baseId}-tolerance`}
                    type="number"
                    size="sm"
                    min={0}
                    max={2000}
                    step={1}
                    value={form.tolerance ?? 50}
                    onChange={(e) => setForm({ ...form, tolerance: Number(e.target.value) })}
                    onBlur={() => markTouched("tolerance")}
                    aria-invalid={toleranceErr ? "true" : "false"}
                    aria-describedby={
                      toleranceErr
                        ? `${baseId}-tolerance-hint ${baseId}-tolerance-err`
                        : `${baseId}-tolerance-hint`
                    }
                    className="pr-field font-mono"
                  />
                  {toleranceErr && (
                    <p
                      id={`${baseId}-tolerance-err`}
                      className="mt-1 flex items-center gap-1 text-xs text-destructive-foreground"
                    >
                      <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{t("proxyGroupModal.errorPrefix", { error: toleranceErr })}</span>
                    </p>
                  )}
                </div>
              )}

              {form.type === "load-balance" && (
                <div className="md:col-span-3">
                  <label
                    htmlFor={`${baseId}-strategy`}
                    className="mb-1 block text-xs font-medium text-foreground"
                  >
                    {t("proxyGroupModal.lbStrategyLabel")}
                  </label>
                  <span className="mb-1 block text-[11px] text-muted-foreground">
                    {t("proxyGroupModal.lbStrategyHint")}
                  </span>
                  <Select
                    id={`${baseId}-strategy`}
                    size="sm"
                    value={form.strategy ?? "consistent-hashing"}
                    onChange={(e) =>
                      setForm({ ...form, strategy: e.target.value as LoadBalanceStrategy })
                    }
                  >
                    {LOAD_BALANCE_STRATEGIES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>

            {form.type === "load-balance" && (
              <p className="text-[11px] text-muted-foreground">
                {t(STRATEGY_LABEL_KEYS[form.strategy ?? "consistent-hashing"].titleKey)}:{" "}
                {t(STRATEGY_LABEL_KEYS[form.strategy ?? "consistent-hashing"].hintKey)}
              </p>
            )}
          </section>
        )}

        {/* 3. Explicit Selection */}
        <section className="space-y-4 rounded-xl border border-border bg-muted/32 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-foreground uppercase">
                {t("proxyGroupModal.explicitTitle")}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {t("proxyGroupModal.explicitDesc")}
              </p>
            </div>
            <Badge variant={form.proxies.length > 0 ? "default" : "secondary"}>
              {t("proxyGroupModal.explicitCount", { count: form.proxies.length })}
            </Badge>
          </div>

          {form.proxies.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {t("proxyGroupModal.explicitOrderLabel")}
              </span>
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2">
                {form.proxies.map((member, idx) => {
                  const isBuiltIn = builtInPolicies.includes(member);
                  return (
                    <div
                      key={`${member}-${idx}`}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
                        isBuiltIn
                          ? "border-success/30 bg-success/8 text-success-foreground"
                          : "border-border bg-muted/60 text-foreground"
                      )}
                    >
                      <span className="font-mono text-[10px] text-muted-foreground">{idx + 1}.</span>
                      <span className="max-w-[180px] truncate">{member}</span>
                      <button
                        type="button"
                        onClick={() => moveExplicitMember(idx, -1)}
                        disabled={idx === 0}
                        aria-label={t("proxyGroupModal.moveUpAria", { member })}
                        className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowUp className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveExplicitMember(idx, 1)}
                        disabled={idx === form.proxies.length - 1}
                        aria-label={t("proxyGroupModal.moveDownAria", { member })}
                        className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowDown className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleExplicitMember(member)}
                        aria-label={t("proxyGroupModal.removeAria", { member })}
                        className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-destructive-foreground"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Downstream Proxy Groups & Built-in Policies */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("proxyGroupModal.quickRefsLabel")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[...otherGroupNames, ...builtInPolicies].map((item) => {
                const selected = form.proxies.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleExplicitMember(item)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-foreground hover:bg-accent"
                    )}
                  >
                    {selected && <Check className="size-3" />}
                    <span>{item}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Searchable Explicit Node Picker */}
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <CheckSquare className="size-3.5 text-muted-foreground" />
                {t("proxyGroupModal.nodePickerTitle", { count: poolNodes.length })}
              </span>
              {filteredPickerNodes.length > 0 && (
                <div className="flex gap-1.5">
                  <Button variant="outline" size="xs" onClick={selectAllFilteredNodes}>
                    {t("proxyGroupModal.selectAllFiltered", { count: filteredPickerNodes.length })}
                  </Button>
                  <Button variant="ghost" size="xs" onClick={deselectAllFilteredNodes}>
                    {t("proxyGroupModal.deselectAllFiltered")}
                  </Button>
                </div>
              )}
            </div>

            {poolNodes.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                {t("proxyGroupModal.noPoolNodes")}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <div className="relative min-w-[160px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      size="sm"
                      placeholder={t("proxyGroupModal.searchNodesPlaceholder")}
                      value={nodeQuery}
                      onChange={(e) => setNodeQuery(e.target.value)}
                      className="pl-8"
                    />
                  </div>
                  <Select
                    aria-label={t("proxyGroupModal.filterBySourceAria")}
                    size="sm"
                    value={nodeSourceFilter}
                    onChange={(e) => setNodeSourceFilter(e.target.value)}
                    className="w-auto"
                  >
                    <option value="all">{t("proxyGroupModal.allSources")}</option>
                    {proxySources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label={t("proxyGroupModal.filterByProtoAria")}
                    size="sm"
                    value={nodeProtoFilter}
                    onChange={(e) => setNodeProtoFilter(e.target.value)}
                    className="w-auto font-mono"
                  >
                    <option value="all">{t("proxyGroupModal.allProtocols")}</option>
                    {allProtocols.map((p) => (
                      <option key={p} value={p}>
                        {p.toUpperCase()}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="grid max-h-48 gap-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2 sm:grid-cols-2">
                  {filteredPickerNodes.length === 0 ? (
                    <p className="col-span-2 py-4 text-center text-xs text-muted-foreground">
                      {t("proxyGroupModal.noMatchingNodes")}
                    </p>
                  ) : (
                    filteredPickerNodes.map((n) => {
                      const checked = form.proxies.includes(n.name);
                      return (
                        <label
                          key={`${n.sourceId}-${n.name}`}
                          className={cn(
                            "flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                            checked
                              ? "border-foreground/30 bg-accent text-foreground"
                              : "border-border bg-card text-foreground hover:bg-accent/50"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleExplicitMember(n.name)}
                            />
                            <span className="truncate font-medium">{n.name}</span>
                          </span>
                          <Badge variant="secondary" size="sm" className="font-mono">
                            {n.type.toUpperCase()}
                          </Badge>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </section>

        {/* 4. Dynamic Matching Rules */}
        <section className="space-y-3 rounded-xl border border-border bg-muted/32 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-foreground uppercase">
                {t("proxyGroupModal.dynamicTitle")}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {t("proxyGroupModal.dynamicDesc")}
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={form.includeAllProxies}
                onChange={(e) => {
                  setTouched((prev) => ({ ...prev, members: true }));
                  setForm({ ...form, includeAllProxies: e.target.checked });
                }}
              />
              <span>{t("proxyGroupModal.includeAllProxies")}</span>
            </label>
          </div>

          {proxySources.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[11px] text-muted-foreground">
                {t("proxyGroupModal.limitSourcesLabel")}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {proxySources.map((s) => {
                  const active = (form.sourceIds ?? []).includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSourceId(s.id)}
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                        active
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-border bg-background text-foreground hover:bg-accent"
                      )}
                    >
                      {active && <Check className="size-3" />}
                      <span>{s.name}</span>
                      <span className="text-[10px] opacity-70">({s.nodeCount})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label
                htmlFor={`${baseId}-filter`}
                className="mb-1 block text-xs font-medium text-foreground"
              >
                {t("proxyGroupModal.filterLabel")}
              </label>
              <span id={`${baseId}-filter-hint`} className="mb-1 block text-[11px] text-muted-foreground">
                {t("proxyGroupModal.filterHint")}
              </span>
              <Input
                ref={filterInputRef}
                id={`${baseId}-filter`}
                type="text"
                size="sm"
                placeholder={t("proxyGroupModal.filterPlaceholder")}
                value={form.filter ?? ""}
                onChange={(e) => setForm({ ...form, filter: e.target.value })}
                onBlur={() => markTouched("filter")}
                aria-invalid={filterErr ? "true" : "false"}
                aria-describedby={
                  filterErr ? `${baseId}-filter-hint ${baseId}-filter-err` : `${baseId}-filter-hint`
                }
                className="pr-field font-mono"
              />
              {filterErr && (
                <p
                  id={`${baseId}-filter-err`}
                  className="mt-1 flex items-center gap-1 text-xs text-destructive-foreground"
                >
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("proxyGroupModal.errorPrefix", { error: filterErr })}</span>
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap gap-1">
                {REGION_FILTER_PRESETS.map((p) => (
                  <button
                    key={p.labelKey}
                    type="button"
                    onClick={() => {
                      setTouched((prev) => ({ ...prev, filter: true, members: true }));
                      setForm({ ...form, filter: p.regex });
                    }}
                    className="cursor-pointer rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {t(p.labelKey)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor={`${baseId}-exclude`}
                  className="text-xs font-medium text-foreground"
                >
                  {t("proxyGroupModal.excludeLabel")}
                </label>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setTouched((prev) => ({ ...prev, excludeFilter: true }));
                    setForm({ ...form, excludeFilter: DEFAULT_EXCLUDE_JUNK });
                  }}
                >
                  <Sparkles className="size-3" />
                  {t("proxyGroupModal.excludeJunkBtn")}
                </Button>
              </div>
              <span id={`${baseId}-exclude-hint`} className="mb-1 block text-[11px] text-muted-foreground">
                {t("proxyGroupModal.excludeHint")}
              </span>
              <Input
                ref={excludeInputRef}
                id={`${baseId}-exclude`}
                type="text"
                size="sm"
                placeholder={t("proxyGroupModal.excludePlaceholder")}
                value={form.excludeFilter ?? ""}
                onChange={(e) => setForm({ ...form, excludeFilter: e.target.value })}
                onBlur={() => markTouched("excludeFilter")}
                aria-invalid={excludeErr ? "true" : "false"}
                aria-describedby={
                  excludeErr
                    ? `${baseId}-exclude-hint ${baseId}-exclude-err`
                    : `${baseId}-exclude-hint`
                }
                className="pr-field font-mono"
              />
              {excludeErr && (
                <p
                  id={`${baseId}-exclude-err`}
                  className="mt-1 flex items-center gap-1 text-xs text-destructive-foreground"
                >
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t("proxyGroupModal.errorPrefix", { error: excludeErr })}</span>
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 5. Live Effective Members Preview */}
        <section className="space-y-2 rounded-xl border border-border bg-muted/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Layers className="size-3.5 text-success" />
              {t("proxyGroupModal.previewTitle", {
                explicit: form.proxies.length,
                dynamic: dynamicMatchedNodes.length,
                total: effectiveMembers.length,
              })}
            </span>
            {effectiveMembers.length === 0 && !membersErr && (
              <Badge variant="warning">{t("proxyGroupModal.previewEmptyBadge")}</Badge>
            )}
          </div>

          {effectiveMembers.length > 0 && (
            <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
              {effectiveMembers.slice(0, 40).map((m) => (
                <Badge key={m} variant="outline" size="sm" className="font-mono font-normal">
                  {m}
                </Badge>
              ))}
              {effectiveMembers.length > 40 && (
                <span className="px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {t("proxyGroupModal.previewMore", { count: effectiveMembers.length })}
                </span>
              )}
            </div>
          )}

          {(membersErr || cycleErr) && (
            <div className="space-y-1.5 pt-1">
              {cycleErr && (
                <Alert variant="error">
                  <AlertCircle />
                  <AlertDescription>
                    {t("proxyGroupModal.errorPrefix", { error: cycleErr })}
                  </AlertDescription>
                </Alert>
              )}
              {membersErr && (
                <Alert variant="error">
                  <AlertCircle />
                  <AlertDescription>
                    {t("proxyGroupModal.errorPrefix", { error: membersErr })}
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </section>
      </form>

      {/* Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
        <span className="text-[11px] text-muted-foreground">
          {t("proxyGroupModal.footerHint")}
        </span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => dialogRef.current?.close()}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" size="sm" form={`${baseId}-form`}>
            {editingIndex === null ? t("proxyGroupModal.addBtn") : t("proxyGroupModal.applyBtn")}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
