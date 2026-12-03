import { keccak256, toHex } from "viem";

/**
 * Must stay byte-for-byte compatible with api-protocol/src/lib/canonical.ts: the server recomputes
 * keccak256(canonicalJson(body)) and compares it with what was signed.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

/** `{}` when there is no body, exactly like the server. */
export function hashPayload(value: unknown): `0x${string}` {
  return keccak256(toHex(canonicalJson(value ?? {})));
}
