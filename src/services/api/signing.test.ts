import { verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";
import { commandSpec } from "@/services/commandFlow";
import { SIGNED_REQUEST_TYPES, buildSignedRequestMessage, signedRequestDomain } from "./signing";

// Load api-protocol's real auth module (it reads env at import).
vi.stubEnv("DATABASE_URL", "postgres://unused/unused");
vi.stubEnv("MASTER_KEY", "dGVzdC1tYXN0ZXIta2V5LTMyLWJ5dGVzLWxvbmchISE=");
vi.stubEnv("ACCOUNT_FACTORY_ADDRESS", "0x00000000000000000000000000000000000fAc70");

describe("EIP-712 request signing", () => {
  it("signs on any network: the domain has no chainId, matching api-protocol", async () => {
    const api = await import("../../../../api-protocol/src/middleware/auth");
    expect(signedRequestDomain).toEqual(api.SIGNED_REQUEST_DOMAIN);
    expect(Object.keys(signedRequestDomain)).not.toContain("chainId");
    expect(SIGNED_REQUEST_TYPES).toEqual(api.SIGNED_REQUEST_TYPES);
  });

  it("a signature made by the FE verifies against the API's own message builder", async () => {
    const api = await import("../../../../api-protocol/src/middleware/auth");
    const signer = privateKeyToAccount(generatePrivateKey());
    const spec = commandSpec("0x00000000000000000000000000000000000000a1", {
      type: "close_position", asset: "BTC", percent: 50, maxSlippageBps: 100, cancelOrders: true,
    });
    const now = Date.now();

    const signature = await signer.signTypedData({
      domain: signedRequestDomain,
      types: SIGNED_REQUEST_TYPES,
      primaryType: "SignedRequest",
      message: buildSignedRequestMessage({ action: spec.action, resource: spec.resource ?? "", body: spec.body, nonce: "n-1", timestamp: now }),
    });

    const ok = await verifyTypedData({
      address: signer.address,
      domain: api.SIGNED_REQUEST_DOMAIN,
      types: api.SIGNED_REQUEST_TYPES,
      primaryType: "SignedRequest",
      message: api.buildSignedRequestMessage({ action: "command:create", resource: "", body: JSON.parse(JSON.stringify(spec.body)), nonce: "n-1", timestamp: now }),
      signature,
    });
    expect(ok).toBe(true);
  });
});
