import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TestWindow = Window & { engagepop?: unknown; EngagePop?: unknown; __engagepop_loaded?: boolean };
const w = () => window as unknown as TestWindow;

async function freshReact() {
  vi.resetModules();
  return import("../src/react");
}

beforeEach(() => {
  document.getElementById("engagepop-wjs")?.remove();
  delete w().engagepop;
  delete w().EngagePop;
  delete w().__engagepop_loaded;
});

afterEach(cleanup);

describe("EngagePopProvider", () => {
  it("renders children and injects the widget script", async () => {
    const { EngagePopProvider } = await freshReact();
    const { getByText } = render(
      <EngagePopProvider siteKey="ep_react">
        <p>app</p>
      </EngagePopProvider>,
    );

    expect(getByText("app")).toBeTruthy();
    const script = document.getElementById("engagepop-wjs") as HTMLScriptElement;
    expect(script.src).toBe("https://cdn.engagepop.com/w.js?site=ep_react");
  });

  it("mounts only one script across re-renders", async () => {
    const { EngagePopProvider } = await freshReact();
    const { rerender } = render(<EngagePopProvider siteKey="ep_react" />);
    rerender(<EngagePopProvider siteKey="ep_react" />);
    expect(document.querySelectorAll("#engagepop-wjs")).toHaveLength(1);
  });
});

describe("useEngagePop", () => {
  it("exposes the API and routes calls into the command queue", async () => {
    const { EngagePopProvider, useEngagePop } = await freshReact();

    function Probe() {
      const ep = useEngagePop();
      ep.identify({ plan: "pro" });
      return null;
    }

    render(
      <EngagePopProvider siteKey="ep_react">
        <Probe />
      </EngagePopProvider>,
    );

    const q = (w().engagepop as { q?: unknown[][] })?.q;
    expect(q).toContainEqual(["identify", { plan: "pro" }]);
  });
});
