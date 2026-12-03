import type { Address, Hex } from "viem";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { MoveKind } from "@/domain/funds";

/**
 * Local ledger of fund movements the user started, so "where is my money?" has an answer across page reloads
 * while a bridge is still landing on Hyperliquid. Balances are always re-read from chain/HL; this only remembers
 * *intent* and progress.
 */
export type TransitStatus = "submitted" | "landing" | "landed" | "delayed" | "failed";

export interface TransitMove {
  id: string;
  account: Address;
  kind: MoveKind;
  /** Whole USDC, as a decimal string. */
  amount: string;
  txHash?: Hex;
  startedAt: number;
  status: TransitStatus;
  note?: string;
}

const MAX_PER_ACCOUNT = 20;

interface TransitState {
  moves: TransitMove[];
  track: (move: TransitMove) => void;
  update: (id: string, patch: Partial<Omit<TransitMove, "id">>) => void;
  dismiss: (id: string) => void;
}

export const useTransitStore = create<TransitState>()(
  persist(
    (set) => ({
      moves: [],
      track: (move) => set((s) => ({ moves: [move, ...s.moves].slice(0, 200) })),
      update: (id, patch) => set((s) => ({ moves: s.moves.map((m) => (m.id === id ? { ...m, ...patch } : m)) })),
      dismiss: (id) => set((s) => ({ moves: s.moves.filter((m) => m.id !== id) })),
    }),
    {
      name: "protocol.transit.v1",
      // A reload kills the machine that was watching; leave the entry but stop claiming it is being tracked.
      onRehydrateStorage: () => (state) => {
        state?.moves.forEach((m) => {
          if (m.status === "submitted" || m.status === "landing") m.status = "delayed";
        });
      },
    },
  ),
);

export const isInFlight = (m: TransitMove) =>
  m.status === "submitted" || m.status === "landing" || m.status === "delayed";

export function movesOf(moves: TransitMove[], account: Address | undefined): TransitMove[] {
  if (!account) return [];
  return moves.filter((m) => m.account === account).slice(0, MAX_PER_ACCOUNT);
}
