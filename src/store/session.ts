import type { Address } from "viem";
import { create } from "zustand";
import { persist } from "zustand/middleware";

const key = (owner: Address) => owner.toLowerCase();

interface SessionState {
  /** Account the user is working with, per connected wallet. The list of Accounts itself comes from the factory. */
  selected: Record<string, Address>;
  selectAccount: (owner: Address, account: Address) => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      selected: {},
      selectAccount: (owner, account) =>
        set((s) => ({ selected: { ...s.selected, [key(owner)]: account } })),
    }),
    { name: "protocol.session.v1" },
  ),
);

export const selectedAccountOf = (owner: Address | undefined) => (s: SessionState) =>
  owner ? s.selected[key(owner)] : undefined;
