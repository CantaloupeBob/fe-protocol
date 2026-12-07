import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { evmChain } from "@/config/network";
import { Button, shortAddress } from "./ui";

export function ConnectButton() {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();

  if (!isConnected || !address) {
    const connector = connectors[0];
    return (
      <div>
        <Button
          disabled={!connector || isPending}
          // Any failure (including a rejected prompt) just returns to the idle button; no raw error is shown.
          onClick={() => connector && connect({ connector }, { onError: () => undefined })}
        >
          {isPending ? "Connecting…" : "Connect wallet"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      {chainId !== evmChain.id && (
        <Button disabled={switching} onClick={() => switchChain({ chainId: evmChain.id })}>
          Switch to {evmChain.name}
        </Button>
      )}
      <span title={address} className="font-mono text-xs text-ivory-dim">{shortAddress(address)}</span>
      <Button className="!px-3 !py-1 !text-[0.7rem]" onClick={() => disconnect()}>
        Disconnect
      </Button>
    </div>
  );
}
