import { queryClient } from "@/lib/queryClient";
import { startActor, stopActor, useActorByKey, usePersistentActor } from "@/store/flows";
import { useSelector } from "@xstate/react";
import { useEffect, useRef } from "react";
import type { Address } from "viem";
import { SignedRequestView, friendlyApiError } from "@/components/SignedRequestView";
import { Button, Field, List, Notice, Overview, Row, Segmented } from "@/components/ui";
import { SIGNED_ACTIONS } from "@/config/constants";
import type { TriggerContext, TriggerDraft } from "@/domain/trigger";
import { validateTriggerDraft } from "@/domain/trigger";
import { dec, fmt, ZERO, type Dec } from "@/lib/decimal";
import { triggerFormMachine } from "@/machines/triggerForm.machine";
import { signedRequestMachine, type SignedRequestActor } from "@/machines/signedRequest.machine";
import { useMids, usePerpMarkets, useTriggers } from "@/queries";
import { qk } from "@/queries/keys";
import type { TriggerDto } from "@/services/api/resources";
import { OrderFields } from "./OrderFields";

interface Props {
  user: Address;
  account: Address;
  asset: string;
  /** Triggers can only be created once the agent is approved. */
  tradingEnabled: boolean;
  perpFree: Dec;
  /** BTC units that offset the BTC held as collateral and the Hyperliquid spot balance. */
  hedgeUnits?: Dec;
}

const latestByAccount = new Map<string, { current: TriggerContext }>();
function latestFor(account: string, perpFree: Dec) {
  let holder = latestByAccount.get(account);
  if (!holder) {
    holder = { current: { mid: null, perpFree, assetMaxLeverage: null, now: Date.now() } };
    latestByAccount.set(account, holder);
  }
  return holder;
}

/** Conditional order ticket: "when the price does X, open this position". The backend watches and fires it. */
export function TriggerOrderForm({ user, account, asset, tradingEnabled, perpFree, hedgeUnits = ZERO }: Props) {
  const markets = usePerpMarkets().data;
  const mids = useMids().data;

  // The machine validates at submit time with whatever is freshest.
  // Shared with the persisted machine, so a form that remounts mid-submit keeps validating against fresh data.
  const latest = latestFor(account, perpFree);
  const actor = usePersistentActor(
    `trigger-form:${account}`,
    triggerFormMachine,
    () => ({ account, asset, getContext: () => ({ ...latest.current, now: Date.now() }) }),
    {
      keepAlive: (snap) => snap.matches("submitting") || snap.matches("validating"),
      onSnapshot: (snap) => {
        if (snap.matches("created")) void queryClient.invalidateQueries({ queryKey: qk.triggers(user, account) });
      },
    },
  );
  const snap = useSelector(actor, (s) => s);
  const draft = snap.context.draft;
  const edit = (patch: Partial<TriggerDraft>) => actor.send({ type: "EDIT", patch });

  useEffect(() => {
    if (actor.getSnapshot().context.draft.asset !== asset) actor.send({ type: "EDIT", patch: { asset } });
  }, [actor, asset]);

  // Delta-neutral by default: a short sized to the spot exposure, filled in once and editable afterwards.
  const hedgeSize = hedgeUnits.toDecimalPlaces(5, 1).toFixed();
  const hedgePatch: Partial<TriggerDraft> = { isLong: false, sizeMode: "units", sizeBase: hedgeSize, reduceOnly: false };
  const hedged = draft.sizeMode === "units" && draft.sizeBase === hedgeSize && !draft.isLong;
  const hedgeAvailable = hedgeUnits.toDecimalPlaces(5, 1).gt(0);
  const autoHedged = useRef(false);
  useEffect(() => {
    if (autoHedged.current || !hedgeAvailable) return;
    autoHedged.current = true;
    const d = actor.getSnapshot().context.draft;
    if (d.sizeUsdc === "" && d.sizeBase === "") actor.send({ type: "EDIT", patch: hedgePatch });
  }, [actor, hedgeAvailable, hedgeSize]);

  const maxLeverage = markets?.find((m) => m.name === draft.asset)?.maxLeverage ?? null;
  latest.current = { mid: mids?.[draft.asset] ?? null, perpFree, assetMaxLeverage: maxLeverage, now: Date.now() };
  // Live validation (without blocking) so warnings and the margin estimate are visible while typing.
  const live = validateTriggerDraft(draft, latest.current);
  const errors = snap.context.errors;
  const mid = mids?.[draft.asset];

  // The success toast is enough: go straight back to an empty form.
  const created = snap.matches("created");
  useEffect(() => {
    if (created) actor.send({ type: "RESET" });
  }, [created, actor]);

  const child = snap.children.createTrigger as SignedRequestActor | undefined;
  const submitting = snap.matches("submitting");

  return (
    <div>
      {!tradingEnabled && <Notice kind="warn">Enable trading to create triggers: the API rejects them otherwise.</Notice>}

      <fieldset disabled={submitting} className="grid gap-4">
        <div>
          <p className="field-label">When</p>
          <Segmented
            value={draft.conditionType}
            onChange={(v) => edit({ conditionType: v })}
            options={[
              { value: "price", label: "Price level" },
              { value: "price_move", label: "Fast move" },
            ]}
          />
        </div>

        {draft.conditionType === "price" ? (
          <div className="grid gap-3">
            <Segmented
              value={draft.priceDirection}
              onChange={(v) => edit({ priceDirection: v })}
              options={[
                { value: "above", label: "Goes above" },
                { value: "below", label: "Goes below" },
              ]}
            />
            <Field
              label={`${draft.asset} price`}
              suffix="USD"
              placeholder="Trigger price"
              hint={mid ? `Mid ${fmt(mid, 2)}` : undefined}
              value={draft.triggerPrice}
              onChange={(v) => edit({ triggerPrice: v })}
              error={errors.triggerPrice}
            />
          </div>
        ) : (
          <div className="grid gap-3">
            <Segmented
              value={draft.moveDirection}
              onChange={(v) => edit({ moveDirection: v })}
              options={[
                { value: "down", label: "Drops" },
                { value: "up", label: "Rises" },
              ]}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field label="By at least" suffix="%" value={draft.movePct} onChange={(v) => edit({ movePct: v })} error={errors.movePct} />
              <Field label="Within" suffix="sec" value={draft.windowSec} onChange={(v) => edit({ windowSec: v })} error={errors.windowSec} />
            </div>
          </div>
        )}

        <div className="border-t border-line pt-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="field-label !mb-0">Then open</p>
            <Button
              className="chip"
              aria-pressed={hedged}
              disabled={!hedgeAvailable}
              title="Short sized in BTC units to offset your BTC collateral and Hyperliquid spot"
              onClick={() => edit(hedgePatch)}
            >
              Hedge{hedgeAvailable ? ` · ${fmt(hedgeUnits, 5)} BTC` : ""}
            </Button>
          </div>
          <OrderFields
            draft={draft}
            edit={edit}
            errors={errors}
            perpFree={perpFree}
            maxLeverage={maxLeverage}
            asset={draft.asset}
            mid={mid ?? null}
            advanced={
              <>
                <label className="flex items-center gap-2 text-sm text-ivory-dim">
                  <input type="checkbox" checked={draft.reduceOnly} onChange={(e) => edit({ reduceOnly: e.target.checked })} />
                  Reduce only (closes an existing position)
                </label>
                <label className="block">
                  <span className="field-label">Expires (optional)</span>
                  <input
                    className="w-full"
                    type="datetime-local"
                    value={draft.expiresAt}
                    onChange={(e) => edit({ expiresAt: e.target.value })}
                  />
                  {errors.expiresAt && <Notice kind="error">{errors.expiresAt}</Notice>}
                </label>
              </>
            }
          />
        </div>
        {errors.asset && <Notice kind="error">{errors.asset}</Notice>}
      </fieldset>

      <Overview title="When it fires">
        <Row label="Margin needed" value={live.marginRequired ? `≈ ${fmt(live.marginRequired, 2, 0)} USDC` : "-"} />
        <Row label="Free margin now" value={`${fmt(perpFree, 2)} USDC`} />
      </Overview>
      <List kind="warn" items={snap.context.warnings.length ? snap.context.warnings : live.warnings} />

      {submitting && child ? (
        <SubmitFeedback actor={child} />
      ) : (
        <Button className="btn-primary btn-block" disabled={!tradingEnabled} onClick={() => actor.send({ type: "SUBMIT" })}>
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

/** Armed and past triggers, as a table. */
export function TriggerList({ user, account }: { user: Address; account: Address }) {
  const { data: all, isLoading, error } = useTriggers(user, account);
  const triggers = all?.filter((t) => t.status !== "cancelled");

  if (isLoading) return <p className="empty">Loading…</p>;
  if (error) return <Notice kind="error">{friendlyApiError(undefined, undefined, error.message)}</Notice>;
  if (!triggers || triggers.length === 0) return <p className="empty">No triggers yet.</p>;

  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Market</th>
            <th>Condition</th>
            <th>Size</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {triggers.map((t) => (
            <tr key={t.id}>
              <td className="whitespace-nowrap">
                <span className={t.isLong ? "tone-long" : "tone-short"}>{t.isLong ? "Long" : "Short"}</span> {t.asset}
                <span className="block text-xs text-fog">{t.leverage}x{t.reduceOnly ? " · reduce-only" : ""}</span>
              </td>
              <td>
                {conditionText(t)}
                <span className="block text-xs text-slate-soft">
                  {[
                    t.takeProfitPct && `TP ${t.takeProfitPct}%`,
                    t.stopLossPct && `SL ${t.stopLossPct}%`,
                    t.expiresAt && `expires ${new Date(t.expiresAt).toLocaleString()}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {t.failureReason && <Notice kind={t.status === "failed" ? "error" : "warn"}>{t.failureReason}</Notice>}
              </td>
              <td className="whitespace-nowrap">{t.sizeBase ? `${fmt(parseDecSafe(t.sizeBase), 5)} ${t.asset}` : `${fmt(parseDecSafe(t.sizeUsdc ?? "0"), 2)} USDC`}</td>
              <td className="capitalize text-fog">{t.status}</td>
              <td>
                {t.status === "active" && <CancelTrigger trigger={t} user={user} account={account} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function conditionText(t: TriggerDto): string {
  return t.condition.type === "price"
    ? `Price ${t.condition.direction} ${t.condition.triggerPrice}`
    : `Moves ${t.condition.direction} ${t.condition.moveBps / 100}% in ${t.condition.windowMs / 1000} s`;
}

// Sizes are exact decimal strings; keep them as Decimal for display.
function parseDecSafe(s: string): Dec {
  try {
    return dec(s);
  } catch {
    return ZERO;
  }
}

function CancelTrigger({ trigger, user, account }: { trigger: TriggerDto; user: Address; account: Address }) {
  const key = `cancel-trigger:${trigger.id}`;
  const actor = useActorByKey<SignedRequestActor>(key);
  if (actor) return <SignedRequestView actor={actor} label="Cancel trigger" />;
  return (
    <Button
      className="chip"
      onClick={() =>
        startActor(
          key,
          signedRequestMachine,
          {
            label: "Cancel trigger",
            spec: {
              method: "DELETE" as const,
              path: `/v1/triggers/${trigger.id}`,
              action: SIGNED_ACTIONS.triggerDelete,
              resource: trigger.id,
            },
          },
          (snap) => {
            if (snap.status !== "done") return;
            if (snap.value === "success") void queryClient.invalidateQueries({ queryKey: qk.triggers(user, account) });
            stopActor(key);
          },
        )
      }
    >
      Cancel
    </Button>
  );
}
