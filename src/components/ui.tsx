import type { ReactNode } from "react";
import type { Address } from "viem";
import type { Dec } from "@/lib/decimal";
import { fmt, fmtUsd, parseAmountInput } from "@/lib/decimal";

export function Card({ title, children, id }: { title?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="panel">
      {title && <h2 className="eyebrow">{title}</h2>}
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  hero,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  hero?: boolean;
}) {
  return (
    <div className={`stat ${hero ? "hero-stat" : ""}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

/** A responsive grid of Stat tiles. */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="stat-grid">{children}</div>;
}

export function Notice({
  kind = "info",
  children,
}: {
  kind?: "info" | "warn" | "error" | "ok";
  children: ReactNode;
}) {
  return (
    <p role={kind === "error" ? "alert" : "status"} className={`notice notice-${kind}`}>
      {children}
    </p>
  );
}

export function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`disabled:opacity-40 ${props.className ?? ""}`} />;
}

export const shortAddress = (a: Address | string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function AmountInput({
  label,
  value,
  onChange,
  max,
  unit,
  disabled,
  balance,
  price,
  dp = 6,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Shown as a "Max" shortcut. */
  max?: Dec;
  unit: string;
  disabled?: boolean;
  /** The connected wallet's balance of this token, shown above the field. */
  balance?: Dec;
  /** USD per whole token. Adds the USD value of the balance and of what's typed. */
  price?: Dec | null;
  /** Decimal places for the balance. */
  dp?: number;
}) {
  const parsed = parseAmountInput(value);
  const invalid = value !== "" && parsed === null;
  return (
    <label className="block my-4">
      <span className="stat-label block mb-1">{label}</span>
      {balance && (
        <span className="block text-sm opacity-70">
          Wallet balance: {fmt(balance, dp)} {unit}
          {price ? ` (${fmtUsd(balance.mul(price))})` : ""}
        </span>
      )}
      <input
        className="w-56 max-w-full"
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
      {parsed && price && parsed.gt(0) && <span className="ml-2 text-sm opacity-70">≈ {fmtUsd(parsed.mul(price))}</span>}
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

/** "12.5 USDC ($12.50)": a token amount with its USD value when a price is known. */
export function tokenValue(amount: Dec, symbol: string, price: Dec | null | undefined, dp = 6): string {
  return `${fmt(amount, dp)} ${symbol}${price ? ` (${fmtUsd(amount.mul(price))})` : ""}`;
}
