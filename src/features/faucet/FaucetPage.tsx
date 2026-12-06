import { Token } from "@/components/Token";
import { useSelector } from "@xstate/react";
import { refreshAll } from "@/lib/queryClient";
import { usePersistentActor } from "@/store/flows";
import { useAccount } from "wagmi";
import { SignedRequestView } from "@/components/SignedRequestView";
import { Link } from "@gatsbyjs/reach-router";
import { ConnectButton } from "@/components/ConnectButton";
import { Button, Card, Notice, PageHeader, Stat } from "@/components/ui";
import { BTC_DECIMALS } from "@/config/constants";
import { fmt, fmtUsd, fromUnits } from "@/lib/decimal";
import { faucetMachine } from "@/machines/faucet.machine";
import type { SignedRequestActor } from "@/machines/signedRequest.machine";
import { usePrices, useWallet } from "@/queries";

export function FaucetPage(_props: { path?: string }) {
  const { address } = useAccount();
  return (
    <>
      <PageHeader title="Faucet" subtitle="Test collateral for the testnet deployment." />
      <div className="max-w-md mx-auto">
        {address ? (
          <Faucet key={address} address={address} />
        ) : (
          <Card className="text-center">
            <p className="text-sm text-ivory-dim">Connect your wallet to request test BTC.</p>
            <div className="mt-6 flex justify-center">
              <ConnectButton />
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

function Faucet({ address }: { address: `0x${string}` }) {
  const wallet = useWallet(address, undefined).data;
  const { btc: btcPrice } = usePrices();
  const actor = usePersistentActor(`faucet:${address}`, faucetMachine, () => ({ address }), {
    keepAlive: (snap) => snap.matches("requesting") || snap.matches("confirming"),
    onSnapshot: (snap) => {
      if (snap.matches("dripped") || snap.matches("unconfirmed")) void refreshAll();
    },
  });
  const snap = useSelector(actor, (s) => s);
  const child = snap.children.drip as SignedRequestActor | undefined;

  const btc = wallet ? fromUnits(wallet.btc, BTC_DECIMALS) : null;
  const busy = snap.matches("requesting") || snap.matches("confirming");

  return (
    <Card title={<Token symbol="WBTC">WBTC faucet</Token>}>
      <Stat
        hero
        label="Your WBTC"
        value={btc ? fmt(btc, 8) : "…"}
        hint={btc && btcPrice ? fmtUsd(btc.mul(btcPrice)) : undefined}
      />

      {snap.matches("requesting") && child && <SignedRequestView actor={child} label="Request WBTC" />}
      {snap.matches("confirming") && (
        <div className="flow">
          <Notice>Mint transaction sent. Waiting for confirmation…</Notice>
        </div>
      )}
      {snap.matches("dripped") && (
        <Notice kind="ok">
          Received {snap.context.result?.amount} WBTC.{" "}
          <Link to="/borrow" className="text-lime">
            Use it as collateral →
          </Link>
        </Notice>
      )}
      {snap.matches("unconfirmed") && (
        <Notice kind="warn">
          The mint was submitted but we couldn't confirm it ({snap.context.error?.message}). Your balance will update
          when it lands.
        </Notice>
      )}

      {!busy && (
        <Button className="btn-primary btn-block mt-6" onClick={() => actor.send({ type: "DRIP" })}>
          Request WBTC
        </Button>
      )}

      <p className="mt-6 text-xs text-slate-soft">
        WBTC is a mock BTC token used as collateral on testnet. Only the protocol admin can mint it, so this asks the API
        to mint some to your wallet. There's no limit on how often you can request it.
      </p>
    </Card>
  );
}
