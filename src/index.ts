/**
 * EngagePop web SDK — a typed npm wrapper around the same `w.js` widget the
 * copy-paste snippet loads. The widget itself still comes from the EngagePop
 * CDN (zero bundle weight, updates ship without a package bump); this module
 * injects it and exposes a first-class API over its globals:
 *
 *   - the `window.engagepop(command, arg)` queue (identify / reset / convert),
 *     which w.js replays on load, so those calls are safe before the script
 *     arrives;
 *   - the `window.EngagePop` object API (track, push), which only exists after
 *     load — the SDK buffers `track()` calls until then and flushes them.
 */

export interface InitOptions {
  /** The site key from the dashboard's Installation page (`ep_...`). */
  siteKey: string;
  /**
   * Origin serving `w.js`. Defaults to the EngagePop CDN; override for
   * self-hosted or staging deployments (e.g. "https://cdn.localhost").
   */
  cdnUrl?: string;
  /**
   * Same-origin path of the web-push service worker (w.js default: "/sw.js").
   * Only relevant if you use EngagePop web push — the worker file must be
   * hosted on YOUR origin.
   */
  serviceWorkerPath?: string;
}

/** null deletes the attribute; everything else is stored as a string. */
export type AttributeValue = string | number | boolean | null;

/** Visitor attributes for `identify()`. Keys: letters/digits/_/-, max 32 chars. */
export type Attributes = Record<string, AttributeValue>;

export interface TrackProps {
  product?: string;
  name?: string;
  location?: string;
  /** Defaults to the current pathname. */
  url?: string;
}

export interface ConvertProps {
  /** Order value used for revenue attribution. */
  value?: number;
  /** Your order/reference id. */
  order?: string | number;
}

type CommandFn = ((...args: unknown[]) => void) & { q?: unknown[][] };

interface WidgetGlobals {
  engagepop?: CommandFn;
  EngagePop?: {
    identify?: (attrs: Attributes) => void;
    track?: (type: string, props?: TrackProps) => void;
    push?: { subscribe: () => Promise<boolean>; supported: boolean };
  };
  __engagepop_loaded?: boolean;
}

const win = (): (Window & WidgetGlobals) | null =>
  typeof window === "undefined" ? null : (window as Window & WidgetGlobals);

const DEFAULT_CDN = "https://cdn.engagepop.com";
const SCRIPT_ID = "engagepop-wjs";
const MAX_BUFFERED_TRACKS = 100;

let loadPromise: Promise<void> | null = null;
let pendingTracks: Array<{ type: string; props?: TrackProps }> = [];

/**
 * Install the documented pre-load command queue: w.js replays
 * `window.engagepop.q` on arrival, so identify/reset/convert made before the
 * script loads are never dropped.
 */
function ensureStub(w: Window & WidgetGlobals): CommandFn {
  if (!w.engagepop) {
    const stub: CommandFn = (...args: unknown[]) => {
      (stub.q = stub.q || []).push(args);
    };
    w.engagepop = stub;
  }
  return w.engagepop;
}

function flushTracks(w: Window & WidgetGlobals): void {
  const trackFn = w.EngagePop?.track;
  if (!trackFn) return;
  const queued = pendingTracks;
  pendingTracks = [];
  for (const { type, props } of queued) trackFn(type, props);
}

/**
 * Load the EngagePop widget. Idempotent — repeat calls (and calls on a page
 * that already has the `<script>` snippet) reuse the existing widget. Safe to
 * call during SSR: it no-ops on the server and must be called again in the
 * browser (the React wrapper does this for you).
 *
 * Resolves when `w.js` has loaded; rejects if the script fails to load.
 */
export function init(options: InitOptions): Promise<void> {
  const w = win();
  if (!w) return Promise.resolve(); // SSR no-op

  if (loadPromise) return loadPromise;

  if (!options?.siteKey) {
    return Promise.reject(new Error("engagepop: init() requires a siteKey"));
  }

  ensureStub(w);

  // The snippet (or an earlier bundle copy) already loaded the widget.
  if (w.__engagepop_loaded) {
    loadPromise = Promise.resolve();
    flushTracks(w);
    return loadPromise;
  }

  loadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => {
        flushTracks(w);
        resolve();
      });
      existing.addEventListener("error", () => reject(new Error("engagepop: failed to load w.js")));
      return;
    }

    const cdn = (options.cdnUrl ?? DEFAULT_CDN).replace(/\/+$/, "");
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    // w.js reads the site key (and its API origin) from its own src.
    script.src = `${cdn}/w.js?site=${encodeURIComponent(options.siteKey)}`;
    script.async = true;
    if (options.serviceWorkerPath) {
      script.setAttribute("data-sw", options.serviceWorkerPath);
    }
    script.addEventListener("load", () => {
      flushTracks(w);
      resolve();
    });
    script.addEventListener("error", () => {
      // Allow a retry (ad blocker toggled off, transient network failure).
      loadPromise = null;
      script.remove();
      reject(new Error("engagepop: failed to load w.js"));
    });
    document.head.appendChild(script);
  });

  return loadPromise;
}

/**
 * Tell EngagePop who the visitor is. Values fill {{vars}} in campaigns and
 * power audience targeting; they are stored ONLY in the visitor's browser
 * (localStorage) and are never sent to EngagePop servers. Pass `null` for a
 * key to delete it. Safe to call before `init()` resolves.
 */
export function identify(attributes: Attributes): void {
  const w = win();
  if (!w) return;
  ensureStub(w)("identify", attributes);
}

/** Clear everything `identify()` stored — call on logout. */
export function reset(): void {
  const w = win();
  if (!w) return;
  ensureStub(w)("reset");
}

/**
 * Report a conversion (e.g. on your thank-you page). Attributed to the last
 * campaign this visitor engaged with within 7 days; a no-op otherwise.
 */
export function convert(props?: ConvertProps): void {
  const w = win();
  if (!w) return;
  ensureStub(w)("convert", props ?? {});
}

/**
 * Feed an activity event (e.g. "purchase", "signup") to social-proof toasts
 * and the dashboard live feed. Anonymous and best-effort. Calls made before
 * the widget loads are buffered and flushed on load.
 */
export function track(type: string, props?: TrackProps): void {
  const w = win();
  if (!w) return;
  const trackFn = w.EngagePop?.track;
  if (trackFn) {
    trackFn(type, props);
    return;
  }
  if (pendingTracks.length < MAX_BUFFERED_TRACKS) {
    pendingTracks.push({ type, props });
  }
}

/** Whether this browser supports web push (service worker + Push API). */
export function pushSupported(): boolean {
  const w = win();
  return !!w && "serviceWorker" in navigator && "PushManager" in w && "Notification" in w;
}

/**
 * Ask for notification permission and subscribe this browser to the site's
 * web push. Requires `init()` to have been called (the widget carries the
 * site's VAPID key), a configured push setup in the dashboard, and your
 * service worker hosted on this origin. Resolves `true` on success.
 */
export async function subscribePush(): Promise<boolean> {
  const w = win();
  if (!w) throw new Error("engagepop: web push is browser-only");
  if (!loadPromise) throw new Error("engagepop: call init() before subscribePush()");
  await loadPromise;
  const push = w.EngagePop?.push;
  if (!push) throw new Error("engagepop: widget did not expose push (blocked?)");
  return push.subscribe();
}

/**
 * Resolves when the widget has loaded. Rejects if `init()` was never called —
 * there is nothing to wait for.
 */
export function ready(): Promise<void> {
  if (!win()) return Promise.resolve();
  if (!loadPromise) return Promise.reject(new Error("engagepop: init() has not been called"));
  return loadPromise;
}
