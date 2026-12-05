# fe-protocol

Frontend for the lending protocol: lenders deposit USDC; borrowers pledge BTC, borrow USDC, route part of it to Hyperliquid
as trading margin, and arm price triggers that the backend executes with an agent key.

Stack: Vite 8, React 18, TypeScript, Tailwind 4 (unstyled for now), **zustand**, **TanStack Query**, **Reach Router**,
**wagmi/viem**, **@nktkas/hyperliquid**, **decimal.js**, **XState 5** for flows.

It talks to three things:

```
            ┌──────────────┐   signed (EIP-712) REST    ┌──────────────┐   Postgres   ┌─────────────┐
 browser ──▶│ api-protocol │◀──────────────────────────▶│  be-protocol │─────────────▶│ Hyperliquid │
   │        └──────────────┘   agents, triggers         └──────────────┘  agent key   └─────────────┘
   │ wagmi/viem txs + reads                                                                 ▲
   ├──────────────▶ HyperEVM: AddressRegistry, AccountFactory, Account, Creditor (ERC-4626) │
   └───────────────────────────────── @nktkas/hyperliquid InfoClient (public, read-only) ───┘
```

## Run it

```
npm install
cp .env.example .env     # set VITE_ADDRESS_REGISTRY and VITE_MOCK_BTC
npm run dev              # http://localhost:5173, proxies /api -> http://localhost:3000 (api-protocol)
npm test                 # unit + machine + render tests
npm run typecheck
npm run build
```

Notes:
- `@reach/router` is unmaintained and its peer range stops at React 16, so this uses its maintained fork
  `@gatsbyjs/reach-router` (same API) and therefore React 18.
- In dev the browser only calls `/api/*` on the Vite origin, which proxies to the API, so CORS never comes up. For a deployment either
  serve both from one origin or set `CORS_ORIGINS=<frontend origin>` on the API and point `VITE_API_URL` at it.
  `docs/API_GAPS.md` tracks what was resolved across the layers and what is still open.
- `npm install` in this sandbox needed `--cache .npm-cache` because `~/.npm` is root-owned. Not needed normally.

## Tabs

| Tab | What it does |
|---|---|
| **Lend** | Pool stats (supplied, borrowed, utilization, borrow/supply APR, LTV) and the lender's deposit / withdraw. Approve + deposit is planned from the live allowance. Withdrawals are capped by idle pool cash. |
| **Borrow** | Everything for a borrower, below. |
| **Faucet** | Signs `POST /v1/faucet`; the API mints mock BTC to the wallet (`MockBTC.mint` is owner-only), with a per-address cooldown. |

### Borrow, in the order a user meets it

1. **Create an Account** (`AccountFactory.createAccount`). The Account is the user's Hyperliquid account.
2. **Deposit collateral and borrow** (`depositBorrow`), choosing how much of the loan goes to Hyperliquid as margin.
3. **First bridge activates Hyperliquid** and costs **1 USDC**. Taken from the bridged amount, so the first bridge lands in *spot* as
   `amount - 1` (and a first bridge of <= 1 USDC is refused). Afterwards `borrow` bridges straight to *perp* with no fee.
4. **Enable trading**: the API creates an agent for the Account; the owner has the Account approve it
   (`enableTradingOnHlCore`); the FE waits for Hyperliquid to report it approved. Only possible after step 3.
5. **Funds move spot -> perp**. The backend does this automatically for bridged loan margin once the agent is approved.
6. **Trade now** (`POST /v1/commands`, EIP-712 signed): see positions, close 25/50/100%, cancel orders, open a market position, or
   move funds spot <-> perp through the agent. The API queues the command; the backend executes it with the agent; the FE polls for
   the outcome and shows the backend's own sentence on failure.
7. **Set triggers** (`POST /v1/triggers`): open a position when a price level or fast move is hit, with TP/SL.

## "Where is my money?"

The Funds panel always shows every place USDC can be, read live from chain and Hyperliquid:

```
 wallet ──depositHlCoreMargin──▶ Account (Core spot) ──agent / backend──▶ Core perp
   ▲                                  │                                      │
   │ withdrawUsdc                     │ bridgeHlCoreToEvm                    │ withdrawPerpToSpot
   └────── Account (EVM) ◀────────────┘◀─────────────────────────────────────┘
```

- Spot <-> perp is done by the agent, on demand ("Move between spot and perp") and automatically by the backend for bridged loan margin.
  (Assumes `agentSendAsset` works for contract Accounts; see `docs/API_GAPS.md`.)
- The other hops are owner transactions available at any time, each validated the way the contract
  validates it (free perp only, LTV-capped when there's debt, blocked in liquidation, bridge-back blocked without HYPE on Core).
- Core actions land asynchronously, so a move isn't "done" until the balance changes on the destination (`fundsMove` machine). Moves in
  progress are kept in a persisted local ledger and shown as **In transit**; a timeout is "delayed", never "failed".
- The panel states the stage in words (`not activated`, `in spot, needs agent`, `in spot, awaiting automatic transfer`, `in perp`).
- Accounts are read on-chain from `AccountFactory.getAccounts(owner)` (Accounts can't change hands, so the list is authoritative).

## Architecture

```
src/
  config/      env, networks (HyperEVM + signature chain), constants mirrored from the API, wagmi config
  abi/         human-readable ABIs, including protocol custom errors so reverts decode
  lib/         decimal.ts (all money maths), canonical.ts (API request hashing), errors.ts
  services/    I/O only. chain/ (viem reads, wagmi writes), hl/ (Hyperliquid info), api/ (REST + EIP-712 signing), *Flow.ts
  domain/      PURE logic, no I/O: market maths, borrow/repay checks, activation fee, funds stages & moves, trigger validation
  machines/    XState flows (below)
  queries/     TanStack Query hooks + key factory (server/chain state)
  store/       zustand: session (selected account, known accounts) and transit ledger (both persisted)
  features/    lend/, borrow/, faucet/ (React)
  components/  Layout, ConnectButton, TxFlowView, SignedRequestView, ui
```

Rules the layering enforces:
- **Money is `Decimal` end to end.** On-chain integers convert with `fromUnits/toUnits` (round down), API values go out with
  `toApiDecimal` (no exponents, <= 12 dp). No JS `number` touches an amount, price or ratio.
- **`domain/` has no I/O** and is where the protocol's rules live in TypeScript (LTV, health factor, liquidation price, the
  activation fee, exit caps). It mirrors `LiqMath` / `Creditor` / `Account` but has **not yet been cross-checked against a
  testnet fork**; the contracts stay authoritative, which is why every transaction is simulated first.
- **Server/chain state lives in React Query; flow state lives in machines; zustand holds only what must persist or be shared**
  (selected account, known accounts, in-transit ledger).
- **Contract truth beats the UI's belief.** Every transaction is simulated first; the pre-checks exist to explain, not to replace that.

### State machines (`src/machines`)

| Machine | Flow | Edge cases it makes explicit |
|---|---|---|
| `txFlow` | any list of owner transactions: planning -> per step (switch chain, simulate, wallet, confirm) | rejected prompt is a pause, not an error; failed 2nd step doesn't redo the 1st; a sent tx whose confirmation wait failed resumes at *confirming* and never sends twice; empty plan (approval already there) succeeds immediately |
| `signedRequest` | nonce -> wallet signature -> send | single-use nonces (retry re-fetches), rejected signature, API error with `details` |
| `command` | signed `POST /v1/commands` -> poll until the backend settles it | declined signature; backend failure shown verbatim ("Insufficient free margin ..."); slow backend is *delayed* (still queued), not failed |
| `createAccount` | `createAccount` tx -> read address from the log | tx OK but receipt read failed: retry re-reads, never creates a second Account |
| `agent` | enable trading | rest states are **derived from observed state** (Core active? agent in API? approved on Hyperliquid?), so reloads, other tabs, expiry and revoked approvals land correctly; "approval delayed" is separate from failure; API read lagging behind a just-created agent doesn't flicker |
| `fundsMove` | one hop + wait for landing + ledger | tx confirmed != money arrived; delayed (keep watching) vs failed |
| `triggerForm` | edit -> validate -> signed POST | doomed triggers (min notional, leverage cap, level already crossed) never leave the browser; draft survives API rejection |
| `faucet` | signed drip -> mint confirmed | cooldown (429) and unconfigured faucet (503) come back as the API's own sentences; mint submitted but unconfirmed |

## Tests

`npm test` runs ~95 tests:
- `lib/canonical.test.ts` and `services/api/signing.test.ts` import `api-protocol`'s own `canonicalJson`, EIP-712 domain/types and
  message builder, and check that a signature made here verifies there, because a mismatch means every signed request is rejected.
- `domain/*` covers LTV/health/liquidation maths, activation fee, exit caps, trigger validation and the exact body shape the API's
  strict schema accepts.
- `machines/*` drive the real machines with faked actors (rejection, retry, resume at confirm, derived agent states).
- `App.test.tsx`, `features/**/*.test.tsx` render the app and panels in jsdom. (They caught a Reach Router `Link` outside its provider
  and a zustand selector that looped forever.)

Not covered: anything needing a real wallet or live chain. The first end-to-end pass on testnet is the next step.

## Known gaps

See `docs/API_GAPS.md`. Short version: the assumptions to verify on testnet (`agentSendAsset` for contract Accounts, the 1 USDC
activation fee semantics, USDC covering Core -> EVM bridge gas), no funding-intent visibility, no execution audit endpoint.

Deliberately not built yet: editing triggers (`PATCH`), agent deletion, liquidation UI, styling.
