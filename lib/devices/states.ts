// What Ascend can honestly say about a selling device (Devices spec v1.0,
// sections 4 and 7).
//
// The old page put one word on each till: "Selling now" whenever a shift was
// open. A shift left open on a laptop that last called in two days ago read
// exactly like a counter taking money this minute. These are separate facts,
// kept apart here so no screen merges them again:
//
//   access      may this device act for the business (authorized, revoked...)
//   session     is a cashier shift recorded open on it
//   contact     when we last heard from it, and nothing more than that
//   queue       how many sales it last said were waiting, and when it said so
//   gap         receipts it numbered that are neither here nor waiting
//   lease       whether its permission to sell offline has run out
//
// What the data means (audited 15 Dec 2026):
//   last_sync_at              stamped by authenticate_device on EVERY call a
//                             till makes (catalogue pull, sync, staff list).
//                             It is "last heard from", not "last upload".
//   pending_transaction_count reported by the till with each sync, observed
//                             at receipt_seq_reported_at. Null time = never
//                             reported, so the count is unknown, not zero.
//   unaccounted_sales         receipts numbered but neither received nor
//                             queued (0033). A real, serious signal.
//   pos_shift status open     a shift was opened and not closed. Says nothing
//                             about whether the device is on or online.
//
// Pilot thresholds, not approved production values (spec 7.2): an open,
// foregrounded till pulls the catalogue every 10 minutes, so 15 minutes is
// "in touch". An open shift unheard from for 30 minutes needs review.

export const IN_TOUCH_MINUTES = 15;
export const STALE_OPEN_MINUTES = 30;

export type DeploymentMode = "mobile" | "smart" | "counter";

export interface DeviceFacts {
  id: string;
  label: string;
  placeId: string | null;
  place: string | null;
  /** device_registration.status: registered, active, revoked or retired. */
  status: string;
  /** device_registration.mode: terminal or business_mobile. */
  mode: string;
  /** Recorded on the Connect device journey (0213); null when not recorded. */
  deploymentMode: DeploymentMode | null;
  model: string | null;
  serial: string | null;
  deviceNumber: number | null;
  pairedAt: string | null;
  lastContactAt: string | null;
  leaseExpiresAt: string | null;
  queueCount: number;
  queueReportedAt: string | null;
  unaccounted: number;
  revokedAt: string | null;
  /** When a stopped device first called in and was refused (0213). */
  revokeReachedAt: string | null;
  /** Whether revokeReachedAt is recorded at all (false before 0213 is run). */
  reachKnown: boolean;
  session: { id: string; openedAt: string; cashier: string | null } | null;
  /** Synced sales recorded today on this device, by the business day. */
  recordedToday: number;
}

export type Tone = "bad" | "warn" | "info" | "ok" | "muted";

export interface DeviceIssue {
  key: "missing" | "waiting" | "stale_open" | "lease" | "stopped_waiting" | "stopped_shift" | "not_reached";
  tone: Tone;
  /** Short, for the status chip. */
  short: string;
  /** One sentence for the detail and the attention banner. */
  title: string;
  /** What to do about it. */
  detail: string;
}

export function isStopped(f: Pick<DeviceFacts, "status">): boolean {
  return f.status === "revoked" || f.status === "retired";
}

export function minutesSince(iso: string | null, now = Date.now()): number | null {
  if (!iso) return null;
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
}

export function timeAgo(iso: string | null, now = Date.now()): string {
  const minutes = minutesSince(iso, now);
  if (minutes === null) return "never";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function accessLabel(f: DeviceFacts): string {
  if (f.status === "revoked") return "Access revoked";
  if (f.status === "retired") return "Retired";
  return "Authorized";
}

/** The shift, said as what is recorded, never as "selling now". */
export function sessionLabel(f: DeviceFacts): string {
  if (!f.session) return isStopped(f) ? "None" : "Not open";
  return "Reported open";
}

/** When we last heard from it. In touch only when that is recent. */
export function contactLabel(f: DeviceFacts, now = Date.now()): { text: string; inTouch: boolean } {
  const minutes = minutesSince(f.lastContactAt, now);
  if (minutes === null) return { text: "Never heard from", inTouch: false };
  if (minutes <= IN_TOUCH_MINUTES && !isStopped(f)) return { text: `In touch, ${timeAgo(f.lastContactAt, now)}`, inTouch: true };
  return { text: `Last heard from ${timeAgo(f.lastContactAt, now)}`, inTouch: false };
}

/** What it last said was waiting. Unknown is said as unknown, not zero. */
export function queueLabel(f: DeviceFacts, now = Date.now()): string {
  if (!f.queueReportedAt) return "Not reported yet";
  const when = timeAgo(f.queueReportedAt, now);
  if (f.queueCount === 0) return `None waiting, as of ${when}`;
  return `${f.queueCount} sale${f.queueCount === 1 ? "" : "s"} waiting, as of ${when}`;
}

export function leaseExpired(f: DeviceFacts, now = Date.now()): boolean {
  return !isStopped(f) && !!f.leaseExpiresAt && new Date(f.leaseExpiresAt).getTime() < now;
}

/** Every exception that needs a person, most serious first (spec 7.2, 7.3). */
export function issuesOf(f: DeviceFacts, now = Date.now()): DeviceIssue[] {
  const out: DeviceIssue[] = [];
  const plural = (n: number) => `${n} sale${n === 1 ? "" : "s"}`;

  if (isStopped(f)) {
    if (f.session) {
      out.push({
        key: "stopped_shift",
        tone: "warn",
        short: "Drawer to count",
        title: `A shift was left open on ${f.label} when it was stopped.`,
        detail: "Count the drawer from here so the shift can close.",
      });
    }
    if (f.queueCount > 0 && f.queueReportedAt) {
      out.push({
        key: "stopped_waiting",
        tone: "warn",
        short: `${plural(f.queueCount)} unsent`,
        title: `${f.label} last said ${plural(f.queueCount)} were waiting to send.`,
        detail: `That was ${timeAgo(f.queueReportedAt, now)}. Ask whoever had it about those sales.`,
      });
    }
    if (f.status === "revoked" && f.reachKnown && !f.revokeReachedAt) {
      out.push({
        key: "not_reached",
        tone: "info",
        short: "Not reached yet",
        title: `${f.label} has not called in since its access was revoked.`,
        detail: "It locks the moment it reaches the network. Until then it can only finish what its offline permission allows.",
      });
    }
    return out;
  }

  if (f.unaccounted > 0) {
    out.push({
      key: "missing",
      tone: "bad",
      short: `${plural(f.unaccounted)} missing`,
      title: `${f.label} numbered ${plural(f.unaccounted)} that never reached us and are not waiting on it.`,
      detail: "Check the device and ask who used it. Those receipts may have been lost with its storage.",
    });
  }
  if (f.queueCount > 0 && f.queueReportedAt) {
    out.push({
      key: "waiting",
      tone: "warn",
      short: `${plural(f.queueCount)} waiting`,
      title: `${f.label} said ${plural(f.queueCount)} were waiting to send, ${timeAgo(f.queueReportedAt, now)}.`,
      detail: "They send when it has network. If it has been a while, check its connection.",
    });
  }
  const unheard = minutesSince(f.lastContactAt, now);
  if (f.session && (unheard === null || unheard > STALE_OPEN_MINUTES)) {
    out.push({
      key: "stale_open",
      tone: "warn",
      short: "Review sync",
      title: `${f.label} has a shift open but we last heard from it ${timeAgo(f.lastContactAt, now)}.`,
      detail: f.queueReportedAt
        ? "It may be offline, switched off, or the shift was never closed. Check the device, then close the shift on it."
        : "We cannot confirm whether sales are waiting on it. Check the device, then close the shift on it.",
    });
  }
  if (leaseExpired(f, now)) {
    out.push({
      key: "lease",
      tone: "warn",
      short: "Must reconnect",
      title: `${f.label} has been away so long its offline permission ran out.`,
      detail: "It cannot sell until it reaches the network once. Nothing it recorded is lost.",
    });
  }
  return out;
}

/** The one chip a row carries: the most consequential state, else the plain one. */
export function headline(f: DeviceFacts, now = Date.now()): { text: string; tone: Tone } {
  if (f.status === "revoked") return { text: "Access revoked", tone: "muted" };
  if (f.status === "retired") return { text: "Retired", tone: "muted" };
  const first = issuesOf(f, now)[0];
  if (first) return { text: first.short, tone: first.tone };
  if (!f.lastContactAt) return { text: "Waiting to connect", tone: "info" };
  return { text: "No issues reported", tone: "ok" };
}

/** Needs a person: an actionable warning or worse, on any device. */
export function needsReview(f: DeviceFacts, now = Date.now()): boolean {
  return issuesOf(f, now).some((i) => i.tone === "bad" || i.tone === "warn");
}

export const MODE_LABEL: Record<DeploymentMode, string> = {
  mobile: "Mobile POS",
  smart: "Smart POS",
  counter: "Counter POS",
};

/** The selling experience, only as far as it is recorded. */
export function experienceLabel(f: Pick<DeviceFacts, "deploymentMode" | "mode">): string | null {
  if (f.deploymentMode) return MODE_LABEL[f.deploymentMode];
  if (f.mode === "business_mobile") return MODE_LABEL.mobile;
  return null;
}

// A till that runs in a browser reports its whole user-agent string as its
// model, which says nothing to an owner. Name the browser and the system.
// A real model from a native shell ("Sunmi V2s") is shown as it is.
export function equipmentLabel(model: string | null): string | null {
  if (!model || !/^Mozilla\//.test(model)) return model;
  const system = /Android/.test(model)
    ? "Android"
    : /iPhone|iPad/.test(model)
      ? "iPhone or iPad"
      : /Windows/.test(model)
        ? "Windows"
        : /Mac OS X/.test(model)
          ? "Mac"
          : /Linux/.test(model)
            ? "Linux"
            : null;
  const browser = /Edg\//.test(model)
    ? "Edge"
    : /Chrome\//.test(model)
      ? "Chrome"
      : /Firefox\//.test(model)
        ? "Firefox"
        : /Safari\//.test(model)
          ? "Safari"
          : "a browser";
  return system ? `${browser} on ${system}` : `Runs in ${browser}`;
}

export function isBrowser(model: string | null): boolean {
  return !!model && /^Mozilla\//.test(model);
}

export const TONE_CHIP: Record<Tone, string> = {
  bad: "bg-danger-tint text-danger-ink",
  warn: "bg-gold-100 text-gold-700",
  info: "bg-info-light text-info-ink",
  ok: "bg-teal-50 text-teal-800",
  muted: "bg-neutral-100 text-neutral-700",
};
