import type { ReactNode } from "react";
import type { Address } from "viem";
import type { Dec } from "@/lib/decimal";
import { fmt, fmtUsd, parseAmountInput, sanitizeNumeric } from "@/lib/decimal";
import { isTokenSymbol, Token } from "./Token";

export function Card({
  title,
  children,
  id,
  action,
  className = "",
}: {
  title?: ReactNode;
  children: ReactNode;
  id?: string;
  /** Rendered on the right of the title row. */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`panel ${className}`}>
      {(title || action) && (
        <header className="flex items-baseline justify-between gap-4 mb-5">
          {title && <h2 className="eyebrow !mb-0">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-fog max-w-xl">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  hero,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  hero?: boolean;
  tone?: Tone;
}) {
  return (
    <div className={`stat ${hero ? "hero-stat" : ""}`}>
      <span className="stat-label">{label}</span>
      <span className={`stat-value ${tone ? `tone-${tone}` : ""}`}>{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

/** A responsive grid of Stat tiles. */
export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="stat-grid">{children}</div>;
}

/** A horizontal strip of key figures, divided by hairlines. */
export function Metrics({ children }: { children: ReactNode }) {
  return <div className="metrics">{children}</div>;
}

/** Label/value line, used for summaries and transaction overviews. */
export function Row({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: Tone }) {
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <span className={`row-value ${tone ? `tone-${tone}` : ""}`}>{value}</span>
    </div>
  );
}

/** "before → after", collapsing to one value when nothing changes. */
export function Delta({ from, to }: { from: string; to: string }) {
  if (from === to) return <>{to}</>;
  return (
    <>
      <span className="text-fog">{from}</span>
      <span className="mx-1.5 text-slate-soft">→</span>
      {to}
    </>
  );
}

export function Overview({ title = "Transaction overview", children }: { title?: string; children: ReactNode }) {
  return (
    <div className="overview">
      <p className="stat-label mb-1">{title}</p>
      {children}
    </div>
  );
}

export type Tone = "ok" | "warn" | "bad" | "long" | "short";

/** Health factor colouring: comfortable, getting close, liquidatable. */
export const healthTone = (hf: Dec | null | undefined): Tone | undefined =>
  !hf ? undefined : hf.lte(1) ? "bad" : hf.lt(1.5) ? "warn" : "ok";

/** A thin progress bar with optional markers (e.g. max LTV, liquidation threshold). */
export function Meter({
  value,
  marks = [],
  tone,
  label,
}: {
  /** 0..1 */
  value: number;
  marks?: { at: number; label: string; anchor?: "start" | "end" }[];
  tone?: Tone;
  label?: string;
}) {
  const pct = (v: number) => `${Math.max(0, Math.min(1, v)) * 100}%`;
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value} aria-label={label}>
      <div className={`meter-fill ${tone ? `bg-tone-${tone}` : ""}`} style={{ width: pct(value) }} />
      {marks.map((m) => (
        <span key={m.label} className="meter-mark" data-anchor={m.anchor} style={{ left: pct(m.at) }} title={m.label}>
          <span className="meter-mark-label">{m.label}</span>
        </span>
      ))}
    </div>
  );
}

/** Mutually exclusive options. `tabs` is an underlined section switcher, `segmented` a boxed toggle. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled,
  variant = "segmented",
  className = "",
}: {
  options: { value: T; label: ReactNode; tone?: "long" | "short" }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  variant?: "segmented" | "tabs";
  className?: string;
}) {
  return (
    <div className={`${variant} ${className}`} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          data-tone={o.tone}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Disclosure({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="disclosure" open={open}>
      <summary>{title}</summary>
      <div className="pt-3">{children}</div>
    </details>
  );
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

/** Labelled text input with an optional unit suffix, used across order forms. */
export function Field({
  label,
  value,
  onChange,
  error,
  suffix,
  hint,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  suffix?: string;
  hint?: ReactNode;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="field-label">
        {label}
        {hint && <span className="normal-case tracking-normal text-slate-soft">{hint}</span>}
      </span>
      <span className="input-box">
        <input
          inputMode="decimal"
          placeholder={placeholder}
          value={value}
          aria-invalid={!!error}
          onChange={(e) => onChange(sanitizeNumeric(e.target.value))}
        />
        {suffix && <span className="input-suffix">{suffix}</span>}
      </span>
      {error && <Notice kind="error">{error}</Notice>}
    </label>
  );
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
      <span className="field-label">
        {label}
        {balance && (
          <span className="normal-case tracking-normal text-fog">
            Wallet balance: {fmt(balance, dp)} {unit}
            {price ? ` (${fmtUsd(balance.mul(price))})` : ""}
          </span>
        )}
      </span>
      <span className="input-box input-box-lg">
        <input
          inputMode="decimal"
          placeholder="0.0"
          value={value}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(e) => onChange(sanitizeNumeric(e.target.value))}
        />
        <span className="input-suffix">{isTokenSymbol(unit) ? <Token symbol={unit} /> : unit}</span>
        {max && (
          <Button className="chip" disabled={disabled} onClick={() => onChange(max.toFixed())}>
            Max
          </Button>
        )}
      </span>
      <span className="block h-4 mt-1 text-xs text-fog tabular-nums">
        {parsed && price && parsed.gt(0) ? `≈ ${fmtUsd(parsed.mul(price))}` : ""}
      </span>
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
