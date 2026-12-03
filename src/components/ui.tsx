import type { ReactNode } from "react";
import type { Address } from "viem";
import type { Dec } from "@/lib/decimal";
import { parseAmountInput } from "@/lib/decimal";

/** Deliberately unstyled building blocks. Styling comes later. */

export function Card({ title, children, id }: { title?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="border p-4 mb-4">
      {title && <h2 className="font-bold mb-2">{title}</h2>}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="mb-1">
      <span className="opacity-70">{label}: </span>
      <span>{value}</span>
      {hint && <span className="opacity-60 text-sm"> ({hint})</span>}
    </div>
  );
}

export function Notice({
  kind = "info",
  children,
}: {
  kind?: "info" | "warn" | "error" | "ok";
  children: ReactNode;
}) {
  const prefix = { info: "ℹ", warn: "⚠", error: "✖", ok: "✔" }[kind];
  return (
    <p role={kind === "error" ? "alert" : "status"} className="my-1 text-sm">
      {prefix} {children}
    </p>
  );
}

export function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`border px-3 py-1 disabled:opacity-40 ${props.className ?? ""}`} />;
}

export const shortAddress = (a: Address | string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function AmountInput({
  label,
  value,
  onChange,
  max,
  unit,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Shown as a "Max" shortcut. */
  max?: Dec;
  unit: string;
  disabled?: boolean;
}) {
  const invalid = value !== "" && parseAmountInput(value) === null;
  return (
    <label className="block mb-2">
      <span className="block text-sm">{label}</span>
      <input
        className="border px-2 py-1"
        inputMode="decimal"
        placeholder="0.0"
        value={value}
        disabled={disabled}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value.replace(",", "."))}
      />{" "}
      {unit}
      {max && (
        <Button className="ml-2" disabled={disabled} onClick={() => onChange(max.toFixed())}>
          Max
        </Button>
      )}
      {invalid && <Notice kind="error">Not a valid number</Notice>}
    </label>
  );
}

export function List({ items, kind }: { items: string[]; kind: "warn" | "error" | "info" }) {
  return (
    <>
      {items.map((m) => (
        <Notice key={m} kind={kind}>
          {m}
        </Notice>
      ))}
    </>
  );
}
