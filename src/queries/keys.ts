import type { Address } from "viem";

/** Central query keys so mutations and flows can invalidate precisely. */
export const qk = {
  protocol: ["protocol"] as const,
  market: ["market"] as const,
  rateModel: ["rateModel"] as const,
  lender: (user?: Address) => ["lender", user] as const,
  ownerAccounts: (owner?: Address) => ["ownerAccounts", owner] as const,
  account: (account?: Address) => ["account", account] as const,
  wallet: (user?: Address, account?: Address) => ["wallet", user, account] as const,
  hl: (account?: Address) => ["hl", account] as const,
  agent: (account?: Address) => ["agent", account] as const,
  triggers: (user?: Address, account?: Address) => ["triggers", user, account] as const,
  commands: (user?: Address, account?: Address) => ["commands", user, account] as const,
  perpMarkets: ["perpMarkets"] as const,
  prices: ["prices"] as const,
  mids: ["mids"] as const,
};
