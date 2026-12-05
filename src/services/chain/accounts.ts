import { getAddress, parseEventLogs, type Address, type Hex } from "viem";
import { accountFactoryAbi } from "@/abi";
import { publicClient } from "./client";

/** The wallet's Accounts, straight from the factory. Accounts can't change hands, so this list is authoritative. */
export async function readOwnerAccounts(factory: Address, owner: Address): Promise<Address[]> {
  const accounts = await publicClient.readContract({
    address: factory,
    abi: accountFactoryAbi,
    functionName: "getAccounts",
    args: [owner],
  });
  return accounts.map((a) => getAddress(a));
}

/** The Account created by a `createAccount()` transaction, read from its CreateAccount log. */
export async function accountFromCreateTx(factory: Address, hash: Hex): Promise<Address> {
  const receipt = await publicClient.getTransactionReceipt({ hash });
  const [event] = parseEventLogs({ abi: accountFactoryAbi, eventName: "CreateAccount", logs: receipt.logs })
    .filter((l) => l.address.toLowerCase() === factory.toLowerCase());
  if (!event) throw new Error("The transaction didn't create an Account");
  return getAddress(event.args.account);
}
