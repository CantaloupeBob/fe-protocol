import { Card } from "@/components/ui";
import type { JourneyStep } from "@/domain/journey";

const ICON = { done: "✔", current: "➜", todo: "○" } as const;

export function Journey({ steps }: { steps: JourneyStep[] }) {
  return (
    <Card title="Getting started">
      <ol>
        {steps.map((s) => (
          <li key={s.id} className={s.state === "todo" ? "opacity-50" : ""} aria-current={s.state === "current" ? "step" : undefined}>
            {ICON[s.state]} <strong>{s.title}</strong>
            {s.state === "current" && <span className="text-sm"> – {s.hint}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
