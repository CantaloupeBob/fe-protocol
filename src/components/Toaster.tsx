import { useToastStore, type ToastKind, type ToastStep } from "@/store/toast";

const ICON: Record<ToastKind, string> = { pending: "⏳", success: "✔", error: "✖" };
const STEP_ICON: Record<ToastStep["state"], string> = { success: "✔", pending: "⏳", failed: "✖", waiting: "○" };

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          data-kind={t.kind}
          className="border bg-white p-3 text-sm shadow"
        >
          <div className="flex items-start justify-between gap-2">
            <p>
              {ICON[t.kind]} <strong>{t.title}</strong>
            </p>
            <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
          {t.message && <p className="mt-1">{t.message}</p>}
          {t.steps && (
            <ul className="mt-1">
              {t.steps.map((st) => (
                <li key={st.label}>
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
