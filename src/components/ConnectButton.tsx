import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { evmChain } from "@/config/network";
import { Button, shortAddress } from "./ui";

export function ConnectButton() {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connect, isPending, error } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();

  if (!isConnected || !address) {
    const connector = connectors[0];
    return (
      <div>
        <Button disabled={!connector || isPending} onClick={() => connector && connect({ connector })}>
          {isPending ? "Connecting…" : "Connect wallet"}
        </Button>
        {error && <span role="alert" className="text-xs text-fog"> {error.message}</span>}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {chainId !== evmChain.id && (
        <Button disabled={switching} onClick={() => switchChain({ chainId: evmChain.id })}>
          Switch to {evmChain.name}
        </Button>
      )}
      <span title={address} className="font-mono text-sm text-ivory-dim">{shortAddress(address)}</span>
      <Button onClick={() => disconnect()}>Disconnect</Button>
    </div>
  );
}
