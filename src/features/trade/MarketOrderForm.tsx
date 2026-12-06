import { useEffect, useState } from "react";
import type { Address } from "viem";
import { CommandView } from "@/components/CommandRunner";
import { Button, List, Notice, Overview, Row } from "@/components/ui";
import { emptyOpenDraft, toOpenRequest, validateOpenNow } from "@/domain/command";
import type { TradeDraft } from "@/domain/trigger";
import { fmt, fmtUsd, parseAmountInput, type Dec } from "@/lib/decimal";
import { useMids, usePerpMarkets, useRefreshAll } from "@/queries";
import { useCommandFlow } from "@/store/flows";
import { OrderFields } from "./OrderFields";

interface Props {
  account: Address;
  asset: string;
  /** The agent is approved on Hyperliquid: only then can it trade. */
  tradingEnabled: boolean;
  perpFree: Dec;
}

/** Market order ticket. Submitting signs one command that the Account's agent executes on Hyperliquid. */
export function MarketOrderForm({ account, asset, tradingEnabled, perpFree }: Props) {
  const refresh = useRefreshAll();
  const markets = usePerpMarkets().data;
  const mids = useMids().data;
  const [draft, setDraft] = useState<TradeDraft>(() => emptyOpenDraft(asset));
  const [touched, setTouched] = useState(false);
  const { flow: run, start: startRun, close: closeRun } = useCommandFlow(`order:${account}`);
  const edit = (patch: Partial<TradeDraft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => setDraft((d) => (d.asset === asset ? d : { ...d, asset })), [asset]);

  const mid = mids?.[draft.asset] ?? null;
  const maxLeverage = markets?.find((m) => m.name === draft.asset)?.maxLeverage ?? null;
  const v = validateOpenNow(draft, { mid, perpFree, assetMaxLeverage: maxLeverage, now: Date.now() });
  const size = parseAmountInput(draft.sizeUsdc);
  const side = draft.isLong ? "Long" : "Short";

  return (
    <div>
      {!tradingEnabled && <Notice kind="warn">Enable trading to place orders.</Notice>}
      <fieldset disabled={!!run || !tradingEnabled}>
        <OrderFields
          draft={draft}
          edit={edit}
          errors={touched ? v.errors : {}}
          perpFree={perpFree}
          maxLeverage={maxLeverage}
        />
      </fieldset>

      <Overview title="Order summary">
        <Row label="Mid price" value={mid ? fmtUsd(mid) : "-"} />
        <Row label="Order value" value={size && size.gt(0) ? `${fmt(size, 2)} USDC` : "-"} />
        <Row label="Margin required" value={v.marginRequired ? `${fmt(v.marginRequired, 2)} USDC` : "-"} />
        <Row label="Free margin" value={`${fmt(perpFree, 2)} USDC`} />
      </Overview>

      {touched && <List kind="error" items={v.blocking} />}
      <List kind="warn" items={v.warnings} />

      {run ? (
        <CommandView actor={run} onClose={closeRun} />
      ) : (
        <Button
          className={`btn-block ${draft.isLong ? "btn-primary" : "btn-short"}`}
          disabled={!tradingEnabled}
          onClick={() => {
            setTouched(true);
            if (v.valid)
              startRun({
                account,
                label: `${side} ${draft.asset}`,
                request: toOpenRequest(draft),
                onSettled: () => void refresh(),
              });
          }}
        >
          {side} {draft.asset} at market
        </Button>
      )}
    </div>
  );
}
