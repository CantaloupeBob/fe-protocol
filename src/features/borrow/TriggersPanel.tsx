import { useActorRef, useSelector } from "@xstate/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { SignedRequestView, friendlyApiError } from "@/components/SignedRequestView";
import { Button, Card, List, Notice } from "@/components/ui";
import { SIGNED_ACTIONS, TRIGGER_LIMITS } from "@/config/constants";
import type { TriggerContext, TriggerDraft, TriggerField } from "@/domain/trigger";
import { validateTriggerDraft } from "@/domain/trigger";
import { dec, fmt, ZERO, type Dec } from "@/lib/decimal";
import { triggerFormMachine } from "@/machines/triggerForm.machine";
import { signedRequestMachine, type SignedRequestActor } from "@/machines/signedRequest.machine";
import { useMids, usePerpMarkets, useTriggers } from "@/queries";
import { qk } from "@/queries/keys";
import type { TriggerDto } from "@/services/api/resources";

interface Props {
  user: Address;
  account: Address;
  /** Triggers can only be created once the agent is approved. */
  tradingEnabled: boolean;
  perpFree: Dec;
}

export function TriggersPanel(props: Props) {
  return (
    <Card title="Triggers">
      <TriggerForm {...props} />
      <TriggerList user={props.user} account={props.account} />
    </Card>
  );
}

function TriggerForm({ user, account, tradingEnabled, perpFree }: Props) {
  const qc = useQueryClient();
  const markets = usePerpMarkets().data;
  const mids = useMids().data;

  // The machine validates at submit time with whatever is freshest.
  const latest = useRef<TriggerContext>({ mid: null, perpFree, assetMaxLeverage: null, now: Date.now() });
  const actor = useActorRef(triggerFormMachine, {
    input: { account, getContext: () => ({ ...latest.current, now: Date.now() }) },
  });
  const snap = useSelector(actor, (s) => s);
  const draft = snap.context.draft;

  latest.current = {
    mid: mids?.[draft.asset] ?? null,
    perpFree,
    assetMaxLeverage: markets?.find((m) => m.name === draft.asset)?.maxLeverage ?? null,
    now: Date.now(),
  };
  // Live validation (without blocking) so warnings and the margin estimate are visible while typing.
  const live = validateTriggerDraft(draft, latest.current);

  const edit = (patch: Partial<TriggerDraft>) => actor.send({ type: "EDIT", patch });
  const err = (f: TriggerField) => snap.context.errors[f];
  const mid = mids?.[draft.asset];

  useEffect(() => {
    if (snap.matches("created")) void qc.invalidateQueries({ queryKey: qk.triggers(user, account) });
  }, [snap, qc, user, account]);

  const child = snap.children.createTrigger as SignedRequestActor | undefined;
  const submitting = snap.matches("submitting");

  if (snap.matches("created")) {
    return (
      <div className="mb-4">
        <Notice kind="ok">Trigger created. The backend watches the price and fires it when the condition is met.</Notice>
        <Button onClick={() => actor.send({ type: "RESET" })}>Create another</Button>
      </div>
    );
  }

  return (
    <div className="mb-4">
      <p className="font-bold">New trigger</p>
      {!tradingEnabled && (
        <Notice kind="warn">Enable trading (Trading agent panel) before creating triggers: the API rejects them otherwise.</Notice>
      )}

      <fieldset disabled={submitting} className="grid gap-2">
        <label>
          Asset{" "}
          <select className="border" value={draft.asset} onChange={(e) => edit({ asset: e.target.value })}>
            {(markets ?? [{ name: draft.asset, maxLeverage: 0, szDecimals: 0 }]).map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>{" "}
          {mid && <span className="text-sm opacity-70">mid {fmt(mid, 2)}</span>}
          <FieldError message={err("asset")} />
        </label>

        <label>
          Side{" "}
          <select className="border" value={draft.isLong ? "long" : "short"} onChange={(e) => edit({ isLong: e.target.value === "long" })}>
            <option value="long">Long (buy)</option>
            <option value="short">Short (sell)</option>
          </select>
        </label>

        <TextField label="Position size (notional USDC)" value={draft.sizeUsdc} onChange={(v) => edit({ sizeUsdc: v })} error={err("sizeUsdc")} />
        <TextField label="Leverage (x)" value={draft.leverage} onChange={(v) => edit({ leverage: v })} error={err("leverage")} />

        <label>
          Margin mode{" "}
          <select className="border" value={draft.marginMode} onChange={(e) => edit({ marginMode: e.target.value as "cross" | "isolated" })}>
            <option value="cross">Cross</option>
            <option value="isolated">Isolated</option>
          </select>
        </label>

        <label>
          <input type="checkbox" checked={draft.reduceOnly} onChange={(e) => edit({ reduceOnly: e.target.checked })} /> Reduce only
          (closes an existing position)
        </label>

        <label>
          Fire when{" "}
          <select className="border" value={draft.conditionType} onChange={(e) => edit({ conditionType: e.target.value as TriggerDraft["conditionType"] })}>
            <option value="price">Price crosses a level</option>
            <option value="price_move">Price moves fast</option>
          </select>
        </label>

        {draft.conditionType === "price" ? (
          <div>
            <select className="border" value={draft.priceDirection} onChange={(e) => edit({ priceDirection: e.target.value as "above" | "below" })}>
              <option value="above">Price goes above</option>
              <option value="below">Price goes below</option>
            </select>{" "}
            <input
              className="border px-1"
              inputMode="decimal"
              placeholder="trigger price"
              value={draft.triggerPrice}
              onChange={(e) => edit({ triggerPrice: e.target.value.replace(",", ".") })}
            />
            <FieldError message={err("triggerPrice")} />
          </div>
        ) : (
          <div className="grid gap-1">
            <select className="border" value={draft.moveDirection} onChange={(e) => edit({ moveDirection: e.target.value as "up" | "down" })}>
              <option value="down">Moves down</option>
              <option value="up">Moves up</option>
            </select>
            <TextField label="by at least (bps)" value={draft.moveBps} onChange={(v) => edit({ moveBps: v })} error={err("moveBps")} />
            <TextField
              label={`within (ms, ${TRIGGER_LIMITS.moveWindowMs.min}-${TRIGGER_LIMITS.moveWindowMs.max})`}
              value={draft.windowMs}
              onChange={(v) => edit({ windowMs: v })}
              error={err("windowMs")}
            />
          </div>
        )}

        <TextField label="Max slippage (bps)" value={draft.maxSlippageBps} onChange={(v) => edit({ maxSlippageBps: v })} error={err("maxSlippageBps")} />
        <TextField label="Take profit (% price move from entry, optional)" value={draft.takeProfitPct} onChange={(v) => edit({ takeProfitPct: v })} error={err("takeProfitPct")} />
        <TextField label="Stop loss (% price move from entry, optional)" value={draft.stopLossPct} onChange={(v) => edit({ stopLossPct: v })} error={err("stopLossPct")} />

        <label>
          Expires (optional){" "}
          <input className="border" type="datetime-local" value={draft.expiresAt} onChange={(e) => edit({ expiresAt: e.target.value })} />
          <FieldError message={err("expiresAt")} />
        </label>
      </fieldset>

      {live.marginRequired && (
        <Notice>
          Margin needed when it fires: about {fmt(live.marginRequired, 2)} USDC (you have {fmt(perpFree, 2)} free in perp).
        </Notice>
      )}
      <List kind="warn" items={snap.context.warnings.length ? snap.context.warnings : live.warnings} />

      {submitting && child ? (
        <SubmitFeedback actor={child} />
      ) : (
        <Button disabled={!tradingEnabled} onClick={() => actor.send({ type: "SUBMIT" })}>
          Create trigger
        </Button>
      )}
    </div>
  );
}

function SubmitFeedback({ actor }: { actor: SignedRequestActor }) {
  const err = useSelector(actor, (s) => s.context.error);
  const details = err?.details as { currentPrice?: number } | undefined;
  return (
    <div>
      <SignedRequestView actor={actor} label="Create trigger" />
      {details?.currentPrice !== undefined && (
        <Notice kind="info">Current price is {details.currentPrice}. Pick a level the market hasn't reached yet.</Notice>
      )}
    </div>
  );
}

function TextField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  return (
    <label>
      {label}{" "}
      <input className="border px-1" value={value} onChange={(e) => onChange(e.target.value.replace(",", "."))} />
      <FieldError message={error} />
    </label>
  );
}

const FieldError = ({ message }: { message?: string }) => (message ? <Notice kind="error">{message}</Notice> : null);

function TriggerList({ user, account }: { user: Address; account: Address }) {
  const { data: triggers, isLoading, error } = useTriggers(user, account);
  const [cancelling, setCancelling] = useState<string | null>(null);

  return (
    <div>
      <p className="font-bold">Your triggers</p>
      {isLoading && <Notice>Loading…</Notice>}
      {error && <Notice kind="error">{friendlyApiError(undefined, undefined, error.message)}</Notice>}
      {triggers && triggers.length === 0 && <Notice>No triggers yet.</Notice>}
      <ul>
        {triggers?.map((t) => (
          <li key={t.id} className="border-t py-2">
            <TriggerSummary t={t} />
            {t.status === "active" &&
              (cancelling === t.id ? (
                <CancelRun trigger={t} user={user} account={account} onClose={() => setCancelling(null)} />
              ) : (
                <Button onClick={() => setCancelling(t.id)}>Cancel</Button>
              ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function TriggerSummary({ t }: { t: TriggerDto }) {
  const cond =
    t.condition.type === "price"
      ? `price ${t.condition.direction} ${t.condition.triggerPrice}`
      : `price moves ${t.condition.direction} ${t.condition.moveBps} bps within ${t.condition.windowMs} ms`;
  return (
    <div>
      <div>
        <strong>{t.status}</strong> · {t.isLong ? "Long" : "Short"} {t.asset} · {fmt(parseFloatSafe(t.sizeUsdc), 2)} USDC at {t.leverage}x
        {t.reduceOnly ? " · reduce-only" : ""}
      </div>
      <div className="text-sm opacity-70">
        when {cond}
        {t.takeProfitPct ? ` · TP ${t.takeProfitPct}%` : ""}
        {t.stopLossPct ? ` · SL ${t.stopLossPct}%` : ""}
        {t.expiresAt ? ` · expires ${new Date(t.expiresAt).toLocaleString()}` : ""}
      </div>
      {t.failureReason && (
        <Notice kind={t.status === "failed" ? "error" : "warn"}>{t.failureReason}</Notice>
      )}
    </div>
  );
}

// Sizes are exact decimal strings; keep them as Decimal for display.
function parseFloatSafe(s: string): Dec {
  try {
    return dec(s);
  } catch {
    return ZERO;
  }
}

function CancelRun({
  trigger,
  user,
  account,
  onClose,
}: {
  trigger: TriggerDto;
  user: Address;
  account: Address;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const actor = useActorRef(signedRequestMachine, {
    input: {
      label: "Cancel trigger",
      spec: {
        method: "DELETE" as const,
        path: `/v1/triggers/${trigger.id}`,
        action: SIGNED_ACTIONS.triggerDelete,
        resource: trigger.id,
      },
    },
  });
  const snap = useSelector(actor, (s) => s);

  useEffect(() => {
    if (snap.status === "done") {
      void qc.invalidateQueries({ queryKey: qk.triggers(user, account) });
      onClose();
    }
  }, [snap.status, qc, user, account, onClose]);

  return <SignedRequestView actor={actor} label="Cancel trigger" />;
}
