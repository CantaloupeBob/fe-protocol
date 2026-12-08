import type { ReactNode } from "react";
import { useToastStore, type ToastKind, type ToastStep } from "@/store/toast";

const Dot = ({ tone }: { tone: string }) => <i className={`inline-block h-1.5 w-1.5 rounded-full align-middle ${tone}`} />;

const ICON: Record<ToastKind, ReactNode> = {
  pending: <span className="spinner" />,
  success: <Dot tone="bg-lime" />,
  error: <Dot tone="bg-coral" />,
};
const STEP_ICON: Record<ToastStep["state"], ReactNode> = {
  success: <Dot tone="bg-lime" />,
  pending: <span className="spinner" />,
  failed: <Dot tone="bg-coral" />,
  waiting: <Dot tone="bg-slate-soft" />,
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <div className="pointer-events-none fixed right-4 top-24 z-50 flex max-h-[calc(100vh-7rem)] w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          data-kind={t.kind}
          className="pointer-events-auto border border-line-strong bg-ink-2/95 backdrop-blur p-4 text-sm shadow-lg shadow-black/30"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="flex items-center gap-2">
              {/* With steps, only the active step spins */}
              {!(t.kind === "pending" && t.steps) && ICON[t.kind]} <strong>{t.title}</strong>
            </p>
            <button type="button" aria-label="Dismiss" className="!border-0 !p-0 !text-base text-fog" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
          {t.message && <p className="mt-1">{t.message}</p>}
          {t.steps && (
            <ul className="mt-1">
              {t.steps.map((st) => (
                <li key={st.label} className="flex items-center gap-2">
                  {STEP_ICON[st.state]} {st.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
