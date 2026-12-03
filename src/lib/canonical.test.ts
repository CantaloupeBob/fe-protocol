import { describe, expect, it } from "vitest";
import { canonicalJson as apiCanonicalJson, hashPayload as apiHashPayload } from "../../../api-protocol/src/lib/canonical";
import { canonicalJson, hashPayload } from "./canonical";

describe("canonical JSON", () => {
  const samples: unknown[] = [
    undefined,
    {},
    { accountAddress: "0x0000000000000000000000000000000000000001" },
    {
      b: 1,
      a: { z: [3, { y: 1, x: 2 }], k: null },
      condition: { type: "price", triggerPrice: "95000.5", direction: "above" },
      skipped: undefined,
    },
  ];

  it("hashes `{}` for a missing body, like the server", () => {
    expect(hashPayload(undefined)).toBe(hashPayload({}));
  });

  it("sorts keys recursively", () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
  });

  it.each(samples.map((s, i) => [i, s] as const))("matches api-protocol byte for byte (sample %i)", (_i, sample) => {
    expect(canonicalJson(sample)).toBe(apiCanonicalJson(sample));
    expect(hashPayload(sample)).toBe(apiHashPayload(sample));
  });
});
