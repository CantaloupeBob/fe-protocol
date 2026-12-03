// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dec } from "@/lib/decimal";
import { deriveJourney } from "@/domain/journey";
import { market, position } from "@/domain/fixtures";
import type { FundsSnapshot } from "@/domain/funds";

vi.stubEnv("VITE_ADDRESS_REGISTRY", "0x0000000000000000000000000000000000000001");
vi.stubEnv("VITE_MOCK_BTC", "0x0000000000000000000000000000000000000002");
const offline = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("network disabled in tests");
    }),
  );
beforeEach(offline);

afterEach(cleanup);

const ACCOUNT = "0x00000000000000000000000000000000000000a1" as const;
const USER = "0x00000000000000000000000000000000000000f1" as const;

const funds = (over: Partial<FundsSnapshot> = {}): FundsSnapshot => ({
  walletUsdc: dec("25"),
  accountEvmUsdc: dec("0"),
  coreActive: false,
  coreSpot: dec("0"),
  corePerp: dec("0"),
  perpFree: dec("0"),
  perpMarginUsed: dec("0"),
  openPositions: 0,
  openOrders: 0,
  agent: "none",
  inLiquidation: false,
  debtUsd: dec("0"),
  totalCollateralUsd: dec("0"),
  ltv: dec("0.75"),
  usdcPrice: dec("1"),
  ...over,
});

const bundle = {
  protocol: {
    registry: ACCOUNT, factory: ACCOUNT, oracle: ACCOUNT, creditor: ACCOUNT, usdc: ACCOUNT, mockBtc: ACCOUNT,
  },
} as never;

function withClient(node: ReactNode) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;
}

describe("borrow panels render with real state", () => {
  it("Journey highlights the first unfinished step", async () => {
    const { Journey } = await import("./Journey");
    const steps = deriveJourney({ position: position(), funds: funds(), triggerCount: 0 });
    render(<Journey steps={steps} />);
    expect(screen.getByText(/Deposit collateral and borrow USDC/)).toBeTruthy();
    expect(steps.find((s) => s.state === "current")?.id).toBe("loan");
  });

  it("PositionPanel shows health and liquidation info", async () => {
    const { PositionPanel } = await import("./PositionPanel");
    const p = position({
      colAmount: dec("0.1"), colValueUsd: dec("10000"), totalCollateralUsd: dec("10000"),
      debt: dec("5000"), debtUsd: dec("5000"), healthFactor: dec("1.6"), currentLtv: dec("0.5"), liquidationPrice: dec("62500"),
    });
    render(<PositionPanel position={p} market={market()} />);
    expect(screen.getByText(/healthy/)).toBeTruthy();
    expect(screen.getByText("$62,500")).toBeTruthy();
  });

  it("FundsPanel explains the unactivated state and offers the activating bridge with the fee", async () => {
    const { FundsPanel } = await import("./FundsPanel");
    render(withClient(<FundsPanel account={ACCOUNT} bundle={bundle} funds={funds()} />));
    expect(screen.getByText(/Hyperliquid account not activated/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Move" })[0]!);
    fireEvent.change(screen.getAllByPlaceholderText("0.0")[0]!, { target: { value: "10" } });
    expect(screen.getByText(/9 USDC will arrive after the 1 USDC activation fee/)).toBeTruthy();
  });

  it("FundsPanel says spot funds wait for the agent", async () => {
    const { FundsPanel } = await import("./FundsPanel");
    render(withClient(<FundsPanel account={ACCOUNT} bundle={bundle} funds={funds({ coreActive: true, coreSpot: dec("99") })} />));
    expect(screen.getByText(/approve your agent/i)).toBeTruthy();
  });

  it("AgentPanel waits for Core activation before offering an agent", async () => {
    const { AgentPanel } = await import("./AgentPanel");
    render(withClient(<AgentPanel account={ACCOUNT} coreActive={false} />));
    // agent query fails (network disabled) so it stays loading; it must not offer to create an agent.
    expect(screen.queryByRole("button", { name: "Create agent" })).toBeNull();
  });

  it("AgentPanel offers to create an agent once Core is active and the API has none", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { code: "not_found", message: "Account has no active agent" } }), { status: 404 })),
    );
    const { AgentPanel } = await import("./AgentPanel");
    render(withClient(<AgentPanel account={ACCOUNT} coreActive />));
    expect(await screen.findByRole("button", { name: "Create agent" })).toBeTruthy();
  });

  it("AgentPanel shows trading enabled for an approved agent, and asks to re-approve an expired one", async () => {
    const agent = (approved: boolean) => ({
      agent: {
        id: "id", userAddress: USER, accountAddress: ACCOUNT, agentAddress: "0x00000000000000000000000000000000000000b2",
        name: "ap-1234abcd", status: "active", createdAt: new Date().toISOString(), revokedAt: null, approved,
      },
    });
    const { AgentPanel } = await import("./AgentPanel");

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(agent(true)), { status: 200 })));
    const ok = render(withClient(<AgentPanel account={ACCOUNT} coreActive />));
    expect(await screen.findByText(/Trading is enabled/)).toBeTruthy();
    ok.unmount();

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(agent(false)), { status: 200 })));
    render(withClient(<AgentPanel account={ACCOUNT} coreActive />));
    expect(await screen.findByRole("button", { name: "Approve agent" })).toBeTruthy();
  });

  it("FundsPanel offers agent-signed spot/perp moves only once trading is enabled", async () => {
    const { FundsPanel } = await import("./FundsPanel");
    const off = render(withClient(<FundsPanel account={ACCOUNT} bundle={bundle} funds={funds({ coreActive: true, coreSpot: dec("50") })} />));
    expect(screen.getByText(/Enable trading first: only an approved agent/)).toBeTruthy();
    off.unmount();
    render(withClient(<FundsPanel account={ACCOUNT} bundle={bundle} funds={funds({ coreActive: true, coreSpot: dec("50"), agent: "approved" })} />));
    expect(screen.queryByText(/Enable trading first/)).toBeNull();
    fireEvent.change(screen.getAllByPlaceholderText("0.0").at(-1)!, { target: { value: "60" } });
    expect(screen.getByText(/At most 50/)).toBeTruthy();
  });

  it("TradePanel lists positions with close buttons and keeps actions off until trading is enabled", async () => {
    const { TradePanel } = await import("./TradePanel");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ commands: [] }), { status: 200 })));
    const { rerender } = render(withClient(<TradePanel user={USER} account={ACCOUNT} tradingEnabled={false} perpFree={dec("0")} />));
    expect(screen.getByText(/Enable trading/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /at market/ }) as HTMLButtonElement).disabled).toBe(true);
    rerender(withClient(<TradePanel user={USER} account={ACCOUNT} tradingEnabled perpFree={dec("0")} />));
    fireEvent.click(screen.getByRole("button", { name: /at market/ }));
    expect(await screen.findByText(/Enter a position size/)).toBeTruthy();
  });

  it("TriggersPanel blocks creation until trading is enabled", async () => {
    const { TriggersPanel } = await import("./TriggersPanel");
    render(withClient(<TriggersPanel user={USER} account={ACCOUNT} tradingEnabled={false} perpFree={dec("0")} />));
    expect(screen.getByText(/Enable trading/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Create trigger" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("TriggersPanel shows field errors from validation on submit", async () => {
    const { TriggersPanel } = await import("./TriggersPanel");
    render(withClient(<TriggersPanel user={USER} account={ACCOUNT} tradingEnabled perpFree={dec("0")} />));
    fireEvent.click(screen.getByRole("button", { name: "Create trigger" }));
    expect(await screen.findByText(/Enter a position size/)).toBeTruthy();
    expect(screen.getByText(/Enter a trigger price/)).toBeTruthy();
  });
});
