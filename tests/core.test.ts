// The SDK's contract with w.js: it injects the same <script> the snippet
// would, installs the documented pre-load command queue (which w.js replays),
// and buffers object-API calls (track) until the widget arrives. w.js itself
// is not loaded here — these tests assert the boundary, not the widget.
import { beforeEach, describe, expect, it, vi } from "vitest";

type CommandFn = ((...args: unknown[]) => void) & { q?: unknown[][] };
type TestWindow = Window & {
  engagepop?: CommandFn;
  EngagePop?: { track?: (type: string, props?: unknown) => void; push?: { subscribe: () => Promise<boolean>; supported: boolean } };
  __engagepop_loaded?: boolean;
};

const w = () => window as unknown as TestWindow;

async function freshSdk() {
  vi.resetModules();
  return import("../src/index");
}

beforeEach(() => {
  document.getElementById("engagepop-wjs")?.remove();
  delete w().engagepop;
  delete w().EngagePop;
  delete w().__engagepop_loaded;
});

describe("init", () => {
  it("injects w.js with the site key on the default CDN", async () => {
    const sdk = await freshSdk();
    void sdk.init({ siteKey: "ep_test123" });

    const script = document.getElementById("engagepop-wjs") as HTMLScriptElement;
    expect(script).toBeTruthy();
    expect(script.src).toBe("https://cdn.engagepop.com/w.js?site=ep_test123");
    expect(script.async).toBe(true);
    expect(script.hasAttribute("data-sw")).toBe(false);
  });

  it("honors cdnUrl and serviceWorkerPath", async () => {
    const sdk = await freshSdk();
    void sdk.init({ siteKey: "ep_x", cdnUrl: "https://cdn.localhost/", serviceWorkerPath: "/my-sw.js" });

    const script = document.getElementById("engagepop-wjs") as HTMLScriptElement;
    expect(script.src).toBe("https://cdn.localhost/w.js?site=ep_x");
    expect(script.getAttribute("data-sw")).toBe("/my-sw.js");
  });

  it("is idempotent — one script tag, same promise", async () => {
    const sdk = await freshSdk();
    const a = sdk.init({ siteKey: "ep_x" });
    const b = sdk.init({ siteKey: "ep_x" });
    expect(a).toBe(b);
    expect(document.querySelectorAll("#engagepop-wjs")).toHaveLength(1);
  });

  it("resolves without injecting when the snippet already loaded the widget", async () => {
    const sdk = await freshSdk();
    w().__engagepop_loaded = true;
    await sdk.init({ siteKey: "ep_x" });
    expect(document.getElementById("engagepop-wjs")).toBeNull();
  });

  it("rejects on script error and allows a retry", async () => {
    const sdk = await freshSdk();
    const first = sdk.init({ siteKey: "ep_x" });
    document.getElementById("engagepop-wjs")!.dispatchEvent(new Event("error"));
    await expect(first).rejects.toThrow(/failed to load/);

    void sdk.init({ siteKey: "ep_x" });
    expect(document.getElementById("engagepop-wjs")).toBeTruthy();
  });

  it("rejects without a site key", async () => {
    const sdk = await freshSdk();
    await expect(sdk.init({ siteKey: "" })).rejects.toThrow(/siteKey/);
  });
});

describe("command queue (identify / reset / convert)", () => {
  it("queues calls made before the widget loads, in the replayable stub shape", async () => {
    const sdk = await freshSdk();
    sdk.identify({ plan: "pro", seats: 3 });
    sdk.convert({ value: 49.99, order: "1234" });
    sdk.reset();

    const q = w().engagepop?.q;
    expect(q).toEqual([
      ["identify", { plan: "pro", seats: 3 }],
      ["convert", { value: 49.99, order: "1234" }],
      ["reset"],
    ]);
  });

  it("routes straight through once w.js replaced the stub", async () => {
    const sdk = await freshSdk();
    const live = vi.fn();
    w().engagepop = live as CommandFn;
    sdk.identify({ email: "a@b.co" });
    expect(live).toHaveBeenCalledWith("identify", { email: "a@b.co" });
  });
});

describe("track", () => {
  it("buffers before load and flushes in order on load", async () => {
    const sdk = await freshSdk();
    void sdk.init({ siteKey: "ep_x" });
    sdk.track("purchase", { product: "Pro plan" });
    sdk.track("signup");

    const trackFn = vi.fn();
    w().EngagePop = { track: trackFn }; // what w.js sets up on arrival
    document.getElementById("engagepop-wjs")!.dispatchEvent(new Event("load"));

    expect(trackFn.mock.calls).toEqual([
      ["purchase", { product: "Pro plan" }],
      ["signup", undefined],
    ]);
  });

  it("calls the widget directly once loaded", async () => {
    const sdk = await freshSdk();
    const trackFn = vi.fn();
    w().EngagePop = { track: trackFn };
    sdk.track("purchase");
    expect(trackFn).toHaveBeenCalledWith("purchase", undefined);
  });
});

describe("push", () => {
  it("subscribePush rejects before init()", async () => {
    const sdk = await freshSdk();
    await expect(sdk.subscribePush()).rejects.toThrow(/init\(\)/);
  });

  it("subscribePush awaits load then delegates to the widget", async () => {
    const sdk = await freshSdk();
    void sdk.init({ siteKey: "ep_x" });
    const subscribe = vi.fn().mockResolvedValue(true);
    w().EngagePop = { push: { subscribe, supported: true } };
    document.getElementById("engagepop-wjs")!.dispatchEvent(new Event("load"));

    await expect(sdk.subscribePush()).resolves.toBe(true);
    expect(subscribe).toHaveBeenCalledOnce();
  });
});

describe("ready", () => {
  it("rejects before init, resolves after load", async () => {
    const sdk = await freshSdk();
    await expect(sdk.ready()).rejects.toThrow(/init\(\)/);

    const p = sdk.init({ siteKey: "ep_x" });
    document.getElementById("engagepop-wjs")!.dispatchEvent(new Event("load"));
    await p;
    await expect(sdk.ready()).resolves.toBeUndefined();
  });
});
