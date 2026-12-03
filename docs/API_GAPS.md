# Cross-layer notes (FE, API, BE, contracts)

Status of the problems found while building `fe-protocol`. Legend: **[API]** api-protocol, **[BE]** be-protocol,
**[SC]** protocol (contracts), **[FE]** this repo.

## Resolved

| # | Problem | What was done |
|---|---|---|
| 1 | The user couldn't trade or close a position: only the backend holds the agent key | **[API]** `POST /v1/commands` (EIP-712 `command:create`): `open_position`, `close_position`, `cancel_orders`, `transfer`. The API validates and queues a `commands` row; **[BE]** `CommandWorker` executes it with the Account's agent and writes `done`/`failed` + `result`/`error`. **[FE]** "Trade now" panel (positions with Close 25/50/100%, cancel all orders, market open) and the `command` machine |
| 2 | Spot -> perp only via the backend sweeper; no on-demand path | **Assumed `agentSendAsset` works** for contract Accounts in both directions (to be revisited if it doesn't). `transfer` command moves spot <-> perp on demand; **the destination is always the Account itself** (the API has no destination field, the backend hard-codes it, both tested). **[FE]** "Move between spot and perp (through your agent)" in the Funds panel |
| 3 | No faucet endpoint | **[API]** `POST /v1/faucet` (`faucet:drip`): mints `FAUCET_AMOUNT` of MockBTC to the signer, per-address cooldown under an advisory lock, `429` with `nextEligibleAt`, `503` if unconfigured. Needs `MOCK_BTC_ADDRESS` + `FAUCET_PRIVATE_KEY` (must own the token, needs HYPE for gas) |
| 4 | EIP-712 domain had `chainId` = Hyperliquid signature chain, forcing a wallet network hop per signature | **[API]** removed `chainId` from the domain. **[FE]** all chain-switching code and the second wagmi chain deleted. Replay protection is the single-use server nonce + timestamp + action + payload hash (unchanged) |
| 5 | No CORS | **[API]** `CORS_ORIGINS` allow-list (see below) |
| 6 | Account discovery was a log scan | **Ponder indexer** (`idx-protocol`): follows `CreateAccount` and each Account's `OwnershipTransferred` (so ownership transfers are tracked, which the factory never announces). **[API]** `GET /v1/accounts?ownerAddress=` reads its GraphQL and re-verifies every row against `AccountFactory.accountToUser`. **[FE]** asks the API first; the chain scan is only a fallback. Covered by an end-to-end test against anvil and a real Ponder process |
| 7 | Core -> EVM bridge needing HYPE on Core | **Assumed USDC pays the gas**, so the FE no longer gates "bridge spot back" on HYPE |

### CORS, in short
A page on `https://app.example.com` calling `https://api.example.com` is cross-origin. Browsers send the request but hide the
response unless the API answers with `Access-Control-Allow-Origin` for that origin. Our signed calls also carry custom headers
(`x-user-address`, `x-nonce`, `x-timestamp`, `x-signature`) and JSON bodies, which makes the browser first send an `OPTIONS`
preflight asking permission for exactly those headers; the API has to answer that too. In dev none of this matters because the
browser only talks to the Vite origin, which proxies `/api` to the API. In production either serve both behind one origin, or set
`CORS_ORIGINS=https://app.example.com` on the API (done; covered by e2e tests including the preflight). `VITE_API_URL` then points at
the API's absolute URL.

## Still open

### A. Verify on testnet (assumptions the code now relies on)
- `agentSendAsset` spot <-> perp with `destination = Account` works for a contract Account (commands `transfer` and the sweeper).
  If not: `Account.sweepSpotToPerp` (operator-callable, PLAN.md 0.2b), and `transfer` would need another executor.
- The 1 USDC activation fee is **deducted from the first bridged amount** (first bridge lands in spot as `amount - 1`; afterwards
  `borrow` goes straight to perp with no fee). The FE blocks first bridges of <= 1 USDC. Suggest the contract itself reject
  `0 < marginAmount <= fee` when `coreUserExists` is false.
- CoreWriter's add-API-wallet accepts a `valid_until <ms>` suffix in the name like `approveAgent` does (the FE sets 90 days).
- `frontendOpenOrders` includes untriggered TP/SL orders (be-protocol's `cancel_orders` relies on it).
- The public HyperEVM RPC caps `eth_getLogs` ranges (assumed 1,000 blocks; only used by the fallback scan).
- Bridging Core -> EVM works with USDC covering the gas (assumed).

### B. Product / API gaps
- **Command expiry:** the backend fails a command that sat `pending` for > 5 minutes rather than open a position late after an
  outage. The FE shows "still queued, keep waiting" up to 2 minutes, then points at Recent actions.
- **Funding visibility [API]:** `GET /v1/accounts/:account/funding` returning `funding_intents` (`pending|swept|skipped|failed`,
  `lastError`) would turn "probably being moved" into a fact and surface stuck sweeps. Now that `transfer` exists the user can always
  push spot -> perp themselves.
- **Executions audit [API]:** `GET /v1/triggers/:id/executions` (and entry price / fills for positions opened by triggers).
- **Agent expiry [API]:** `GET /v1/agents` returns `approved` but not `validUntil`, so the FE can only react after expiry.
- **Read endpoints [API]:** `hl-state` / `exit-plan` (PLAN.md section 5). The FE reads Hyperliquid's info API directly and
  reimplements `freePerp` / LTV-capped exit amounts in `src/domain/funds.ts`; that's a second copy of rules owned elsewhere.
- **Account index [idx-protocol]:** set `ACCOUNT_FACTORY_START_BLOCK` to the factory deploy block (default scans from genesis). The index trails the chain by seconds, so a just-created Account isn't listed immediately; the FE remembers it locally meanwhile. In production run Ponder on Postgres (`DATABASE_URL` + `DATABASE_SCHEMA`) and give the API `INDEXER_URL`.
- **Config discovery:** MockBTC isn't discoverable from the registry/oracle (`VITE_MOCK_BTC`). A registry getter for supported
  collateral, or an API `GET /v1/config`, would remove it.
- **Push, not poll:** triggers/agent/Hyperliquid are polled every 5 s, the account every 10 s, the pool every 15 s. SSE/WS for command
  and trigger status would remove most of it.

### C. Deliberately not built in the FE yet
`PATCH /v1/triggers/:id`, agent deletion (also needs an owner-side removal on Hyperliquid), liquidation UI, styling.

### D. Worth knowing
- Triggers and commands both treat `sizeUsdc` as **notional** (margin = `sizeUsdc / leverage`, +2% buffer). A trigger that fires without
  enough margin fails permanently (no retry); an immediate open without margin is blocked client-side and failed by the backend.
- `takeProfitPct` / `stopLossPct` are price moves from the entry fill price, not returns on margin (at 10x a 2% adverse move is -20%).
- With an open position, margin is locked: close it (Trade now) and cancel its orders before moving perp balance out or deleting the agent.
