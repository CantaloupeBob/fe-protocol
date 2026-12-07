import { useId, type ReactNode } from "react";
import { Button, Disclosure, Field, Segmented } from "@/components/ui";
import type { TriggerDraft, TriggerField } from "@/domain/trigger";
import { fmt, parseAmountInput, sanitizeNumeric, type Dec } from "@/lib/decimal";

type OrderDraft = Pick<
  TriggerDraft,
  "isLong" | "sizeUsdc" | "sizeBase" | "sizeMode" | "leverage" | "maxSlippageBps" | "takeProfitPct" | "stopLossPct"
>;

const SIZE_PRESETS = [25, 50, 75, 100];

/**
 * The order part shared by market orders and triggers, laid out like a perp ticket: side, size (with buying-power
 * presets), leverage slider, then TP/SL and slippage tucked away.
 */
export function OrderFields({
  draft,
  edit,
  errors,
  perpFree,
  maxLeverage,
  asset,
  mid,
  advanced,
}: {
  draft: OrderDraft;
  edit: (patch: Partial<OrderDraft>) => void;
  errors: Partial<Record<TriggerField, string>>;
  perpFree: Dec;
  maxLeverage: number | null;
  asset: string;
  mid: Dec | null;
  /** Extra fields for the "Advanced" section. */
  advanced?: ReactNode;
}) {
  const levId = useId();
  const lev = Number(draft.leverage) || 1;
  const levMax = maxLeverage ?? 50;
  const buyingPower = perpFree.mul(lev);
  const hasTpSl = draft.takeProfitPct !== "" || draft.stopLossPct !== "";

  return (
    <div className="grid gap-4">
      <Segmented
        value={draft.isLong ? "long" : "short"}
        onChange={(v) => edit({ isLong: v === "long" })}
        options={[
          { value: "long", label: "Long", tone: "long" },
          { value: "short", label: "Short", tone: "short" },
        ]}
      />

      <div>
        {draft.sizeMode === "units" ? (
          <Field
            label="Size"
            suffix={asset}
            placeholder="0.0"
            hint={mid && draft.sizeBase ? `≈ ${fmt(mid.mul(parseAmountInput(draft.sizeBase) ?? 0), 2)} USDC now` : "Fixed units, whatever the price"}
            value={draft.sizeBase}
            onChange={(v) => edit({ sizeBase: v })}
            error={errors.sizeBase}
          />
        ) : (
          <Field
            label="Size"
            suffix="USDC"
            placeholder="0.0"
            hint={`Buying power ${fmt(buyingPower, 2)}`}
            value={draft.sizeUsdc}
            onChange={(v) => edit({ sizeUsdc: v })}
            error={errors.sizeUsdc}
          />
        )}
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {SIZE_PRESETS.map((p) => (
            <Button
              key={p}
              className="chip"
              disabled={buyingPower.lte(0)}
              onClick={() => edit({ sizeMode: "usdc", sizeUsdc: buyingPower.mul(p).div(100).toDecimalPlaces(2, 1).toFixed() })}
            >
              {p}%
            </Button>
          ))}
        </div>
      </div>

      <div>
        <div className="field-label">
          <label htmlFor={levId}>Leverage</label>
          <span className="normal-case tracking-normal text-ivory tabular-nums">
            <input
              className="!w-12 !py-0 !px-1 text-right"
              aria-label="Leverage (x)"
              value={draft.leverage}
              onChange={(e) => edit({ leverage: sanitizeNumeric(e.target.value) })}
            />
            x
          </span>
        </div>
        <input
          id={levId}
          type="range"
          min={1}
          max={levMax}
          step={1}
          value={Math.min(Math.max(lev, 1), levMax)}
          onChange={(e) => edit({ leverage: e.target.value })}
        />
        <div className="flex justify-between text-[0.6rem] text-slate-soft tabular-nums">
          <span>1x</span>
          <span>{levMax}x</span>
        </div>
        {errors.leverage && <p className="notice notice-error">{errors.leverage}</p>}
      </div>

      <div>
        <Disclosure title="Take profit / Stop loss" open={hasTpSl || !!errors.takeProfitPct || !!errors.stopLossPct}>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="TP"
              suffix="%"
              placeholder="optional"
              value={draft.takeProfitPct}
              onChange={(v) => edit({ takeProfitPct: v })}
              error={errors.takeProfitPct}
            />
            <Field
              label="SL"
              suffix="%"
              placeholder="optional"
              value={draft.stopLossPct}
              onChange={(v) => edit({ stopLossPct: v })}
              error={errors.stopLossPct}
            />
          </div>
          <p className="mt-2 text-xs text-slate-soft">Percent price move from entry.</p>
        </Disclosure>
        <Disclosure title="Advanced" open={!!errors.maxSlippageBps}>
          <div className="grid gap-3">
            <Field
              label="Max slippage"
              suffix="bps"
              value={draft.maxSlippageBps}
              onChange={(v) => edit({ maxSlippageBps: v })}
              error={errors.maxSlippageBps}
            />
            {advanced}
          </div>
        </Disclosure>
      </div>
    </div>
  );
}
