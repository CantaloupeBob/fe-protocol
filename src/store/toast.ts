import { create } from "zustand";

export type ToastKind = "pending" | "success" | "error";

export interface ToastStep {
  label: string;
  state: "success" | "pending" | "failed" | "waiting";
}

export interface Toast {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string;
  /** Progress of a multi-step flow. */
  steps?: readonly ToastStep[];
}

interface ToastState {
  toasts: Toast[];
  upsert: (t: Toast) => void;
  dismiss: (id: string) => void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Settled toasts clear themselves; a pending one only expires as a safety net if its flow was torn down mid-way. */
const TTL: Record<ToastKind, number> = { success: 10_000, error: 15_000, pending: 5 * 60_000 };

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  upsert: (t) => {
    clearTimeout(timers.get(t.id));
    timers.set(
      t.id,
      setTimeout(() => get().dismiss(t.id), TTL[t.kind]),
    );
    set((s) =>
      s.toasts.some((x) => x.id === t.id)
        ? { toasts: s.toasts.map((x) => (x.id === t.id ? t : x)) }
        : { toasts: [...s.toasts, t] },
    );
  },
  dismiss: (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
  },
}));

type Body = Omit<Toast, "id" | "kind">;

/** Imperative API for flows (state machines) that live outside React. One `id` is one toast moving through its states. */
export const toast = {
  pending: (id: string, b: Body) => useToastStore.getState().upsert({ id, kind: "pending", ...b }),
  success: (id: string, b: Body) => useToastStore.getState().upsert({ id, kind: "success", ...b }),
  error: (id: string, b: Body) => useToastStore.getState().upsert({ id, kind: "error", ...b }),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
};

export const newToastId = () => `toast-${Math.random().toString(36).slice(2)}-${Date.now()}`;
