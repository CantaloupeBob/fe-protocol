import type { Address, Hex } from "viem";
import { getAccount, signTypedData } from "wagmi/actions";
import { EIP712, type SignedAction } from "@/config/constants";
import { wagmiConfig } from "@/config/wagmi";
import { hashPayload } from "@/lib/canonical";
import { apiRequest } from "./client";

/** Mirrors api-protocol/src/middleware/auth.ts SIGNED_REQUEST_TYPES. */
export const SIGNED_REQUEST_TYPES = {
  SignedRequest: [
    { name: "action", type: "string" },
    { name: "resource", type: "string" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "string" },
    { name: "timestamp", type: "uint256" },
  ],
} as const;

/** No chainId (matches api-protocol): the wallet can sign on whatever network it's connected to. */
export const signedRequestDomain = { name: EIP712.name, version: EIP712.version } as const;

export function buildSignedRequestMessage(p: {
  action: SignedAction;
  resource: string;
  body: unknown;
  nonce: string;
  timestamp: number;
}) {
  return {
    action: p.action,
    resource: p.resource,
    payloadHash: hashPayload(p.body),
    nonce: p.nonce,
    timestamp: BigInt(p.timestamp),
  };
}

export async function fetchNonce(user: Address): Promise<string> {
  const { nonce } = await apiRequest<{ nonce: string }>("GET", `/v1/nonces/${user}`);
  return nonce;
}

export type SignedHeaders = {
  "x-user-address": Address;
  "x-nonce": string;
  "x-timestamp": string;
  "x-signature": Hex;
};

/** Signs an api-protocol request with the connected wallet. No transaction, no gas, no network switch. */
export async function signRequest(p: {
  action: SignedAction;
  resource?: string;
  body?: unknown;
  nonce: string;
}): Promise<SignedHeaders> {
  const account = getAccount(wagmiConfig);
  if (!account.address) throw new Error("Connect your wallet first");

  const timestamp = Date.now();
  const signature = await signTypedData(wagmiConfig, {
    account: account.address,
    domain: signedRequestDomain,
    types: SIGNED_REQUEST_TYPES,
    primaryType: "SignedRequest",
    message: buildSignedRequestMessage({
      action: p.action,
      resource: p.resource ?? "",
      body: p.body,
      nonce: p.nonce,
      timestamp,
    }),
  } as never);
  return {
    "x-user-address": account.address,
    "x-nonce": p.nonce,
    "x-timestamp": String(timestamp),
    "x-signature": signature as Hex,
  };
}

export interface SignedRequestSpec {
  method: "POST" | "PATCH" | "DELETE";
  path: string;
  action: SignedAction;
  /** The `:id` for update/delete routes, "" otherwise. Part of the signed message. */
  resource?: string;
  body?: unknown;
}

export function sendSigned<T>(spec: SignedRequestSpec, headers: SignedHeaders): Promise<T> {
  return apiRequest<T>(spec.method, spec.path, { headers, body: spec.body });
}
