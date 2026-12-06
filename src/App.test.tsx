// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("VITE_ADDRESS_REGISTRY", "0x0000000000000000000000000000000000000001");
vi.stubEnv("VITE_MOCK_BTC", "0x0000000000000000000000000000000000000002");

afterEach(() => {
  cleanup();
});

// Calls to the RPC / Hyperliquid / API are expected to fail in tests; the UI must degrade, not crash.
vi.stubGlobal(
  "fetch",
  vi.fn(async () => {
    throw new TypeError("network disabled in tests");
  }),
);

async function renderApp(path: string) {
  // reach-router's history is a module singleton, so navigate through it rather than via window.history.
  // (navigate() only resolves once a LocationProvider is mounted, so don't await it before rendering.)
  // @types/gatsbyjs__reach-router omits `navigate` from the named exports; it exists at runtime.
  const { navigate } = (await import("@gatsbyjs/reach-router")) as unknown as { navigate: (to: string) => Promise<void> };
  void navigate(path);
  void navigate(path);
  const { App } = await import("./App");
  return render(<App />);
}

describe("App smoke test", () => {
  it("redirects / to the Lend tab and shows the three tabs", async () => {
    await renderApp("/");
    expect(screen.getByRole("link", { name: "Lend" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Borrow" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Faucet" })).toBeTruthy();
    await waitFor(() => expect(window.location.pathname).toBe("/lend"));
    expect(await screen.findByText(/Connect your wallet to lend/)).toBeTruthy();
  });

  it("asks for a wallet on the Borrow tab", async () => {
    await renderApp("/borrow");
    expect(screen.getByText(/Connect your wallet to borrow/)).toBeTruthy();
  });

  it("sends the old /trade URL to Borrow", async () => {
    await renderApp("/trade");
    await waitFor(() => expect(window.location.pathname).toBe("/borrow"));
  });

  it("asks for a wallet on the Faucet tab", async () => {
    await renderApp("/faucet");
    expect(screen.getByText(/Connect your wallet to request test BTC/)).toBeTruthy();
  });
});
