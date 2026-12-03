import type { Address } from "viem";
import { create } from "zustand";
import { persist } from "zustand/middleware";

const key = (owner: Address) => owner.toLowerCase();

interface SessionState {
  /** Account the user is working with, per connected wallet. */
  selected: Record<string, Address>;
  /** Accounts we've found or created for each wallet (the factory can't be queried by owner; see accounts.ts). */
  known: Record<string, Address[]>;
  /** Last HyperEVM block scanned for CreateAccount logs, per wallet (stringified bigint). */
  scanCursor: Record<string, string>;

  selectAccount: (owner: Address, account: Address) => void;
  rememberAccounts: (owner: Address, accounts: Address[], scannedTo?: bigint) => void;
  forgetAccount: (owner: Address, account: Address) => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      selected: {},
      known: {},
      scanCursor: {},

      selectAccount: (owner, account) =>
        set((s) => ({ selected: { ...s.selected, [key(owner)]: account } })),

      rememberAccounts: (owner, accounts, scannedTo) =>
        set((s) => {
          const existing = s.known[key(owner)] ?? [];
          const merged = [...new Set([...existing, ...accounts])];
          return {
            known: { ...s.known, [key(owner)]: merged },
            scanCursor:
              scannedTo !== undefined ? { ...s.scanCursor, [key(owner)]: scannedTo.toString() } : s.scanCursor,
            selected: s.selected[key(owner)] || merged.length === 0
              ? s.selected
              : { ...s.selected, [key(owner)]: merged[0]! },
          };
        }),

      forgetAccount: (owner, account) =>
        set((s) => ({
          known: { ...s.known, [key(owner)]: (s.known[key(owner)] ?? []).filter((a) => a !== account) },
        })),
    }),
    { name: "protocol.session.v1" },
  ),
);

export const selectedAccountOf = (owner: Address | undefined) => (s: SessionState) =>
  owner ? s.selected[key(owner)] : undefined;
