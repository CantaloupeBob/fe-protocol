import type { Address } from "viem";
import { accountAbi, creditorAbi, erc20Abi, oracleAbi } from "@/abi";
import { publicClient } from "./client";
import { readCoreUserExists } from "./core";
import type { ProtocolAddresses } from "./protocol";

export interface OraclePrice {
  /** USD per whole token, 1e18-scaled. */
  price: bigint;
  /** 10 ** token decimals. */
  unit: bigint;
}

export interface AccountRaw {
  address: Address;
  owner: Address;
  loan: { creditor: Address; colAsset: Address; colAmount: bigint };
  /** Includes interest accrued up to now. */
  debt: bigint;
  inLiquidation: boolean;
  /** `Account.getHlCoreBalances()`: what the Creditor counts as collateral. 6 dp. null if the precompiles failed. */
  core: { spotUsdc: bigint; perpEquityUsdc: bigint } | null;
  /** `Account.freePerp()`: perp balance not backing positions, 6 dp. null if the precompile failed. */
  freePerp: bigint | null;
  /** USDC held by the Account contract on HyperEVM (e.g. bridged back from Core, waiting for `withdrawUsdc`). */
  usdcOnAccount: bigint;
  /** Whether the Core account exists. False until the first bridge (which costs the activation fee). */
  coreActive: boolean;
  colPrice: OraclePrice | null;
  usdcPrice: OraclePrice | null;
}

async function orNull<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

/** A Core account never goes back to non-existent, so once seen active it is not re-read. */
const coreActiveAccounts = new Set<Address>();

async function coreActiveCached(account: Address): Promise<boolean> {
  if (coreActiveAccounts.has(account)) return true;
  const active = await readCoreUserExists(account);
  if (active) coreActiveAccounts.add(account);
  return active;
}

export async function readAccount(addrs: ProtocolAddresses, account: Address): Promise<AccountRaw> {
  const acct = { address: account, abi: accountAbi } as const;
  const pool = { address: addrs.creditor, abi: creditorAbi } as const;
  const price = async (token: Address): Promise<OraclePrice | null> => {
    const r = await orNull(
      publicClient.readContract({
        address: addrs.oracle,
        abi: oracleAbi,
        functionName: "getPriceAndUnit",
        args: [token],
      }),
    );
    return r ? { price: r[0], unit: r[1] } : null;
  };

  const [owner, loan, debt, inLiquidation, core, freePerp, usdcOnAccount, coreActive, colPrice, usdcPrice] =
    await Promise.all([
      publicClient.readContract({ ...acct, functionName: "owner" }),
      publicClient.readContract({ ...acct, functionName: "loan" }),
      publicClient.readContract({ ...pool, functionName: "currentDebt", args: [account] }),
      publicClient.readContract({ ...pool, functionName: "isInLiquidation", args: [account] }),
      orNull(publicClient.readContract({ ...acct, functionName: "getHlCoreBalances" })),
      orNull(publicClient.readContract({ ...acct, functionName: "freePerp" })),
      publicClient.readContract({
        address: addrs.usdc,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [account],
      }),
      coreActiveCached(account),
      price(addrs.mockBtc),
      price(addrs.usdc),
    ]);

  return {
    address: account,
    owner,
    loan: { creditor: loan[0], colAsset: loan[1], colAmount: loan[2] },
    debt,
    inLiquidation,
    core: core ? { spotUsdc: core[0], perpEquityUsdc: core[1] } : null,
    freePerp,
    usdcOnAccount,
    coreActive,
    colPrice,
    usdcPrice,
  };
}

export interface WalletRaw {
  usdc: bigint;
  btc: bigint;
  /** Allowance the owner has given the Account for each token (the Account pulls with transferFrom). */
  usdcAllowanceToAccount: bigint;
  btcAllowanceToAccount: bigint;
}

export async function readWallet(
  addrs: ProtocolAddresses,
  user: Address,
  account?: Address,
): Promise<WalletRaw> {
  const bal = (token: Address) =>
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [user] });
  const allowance = (token: Address) =>
    account
      ? publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [user, account],
        })
      : Promise.resolve(0n);
  const [usdc, btc, usdcAllowanceToAccount, btcAllowanceToAccount] = await Promise.all([
    bal(addrs.usdc),
    bal(addrs.mockBtc),
    allowance(addrs.usdc),
    allowance(addrs.mockBtc),
  ]);
  return { usdc, btc, usdcAllowanceToAccount, btcAllowanceToAccount };
}
