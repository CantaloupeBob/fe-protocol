import type { ReactNode } from "react";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { ConnectButton } from "@/components/ConnectButton";
import { Card, Notice, PageHeader } from "@/components/ui";
import { userMessage } from "@/lib/errors";
import { useOwnerAccounts, useProtocol } from "@/queries";
import { selectedAccountOf, useSessionStore } from "@/store/session";
import { AccountPicker, CreateAccountPanel } from "@/features/borrow/CreateAccount";

/**
 * Shared entry for pages that work on an Account: handles wallet connection, account discovery and creation, then
 * renders the page header (with the account picker) and the page body for the selected Account.
 */
export function AccountGate({
  title,
  subtitle,
  verb,
  children,
}: {
  title: string;
  subtitle: string;
  /** "Connect your wallet to {verb}." */
  verb: string;
  children: (ctx: { user: Address; account: Address }) => ReactNode;
}) {
  const { address } = useAccount();
  const protocol = useProtocol();
  const accounts = useOwnerAccounts(address);
  const selected = useSessionStore(selectedAccountOf(address));

  const header = (right?: ReactNode) => <PageHeader title={title} subtitle={subtitle} right={right} />;

  if (!address) {
    return (
      <>
        {header()}
        <Card className="max-w-md mx-auto text-center">
          <p className="text-sm text-ivory-dim">Connect your wallet to {verb}.</p>
          <div className="mt-6 flex justify-center">
            <ConnectButton />
          </div>
        </Card>
      </>
    );
  }
  if (protocol.error) {
    return (
      <>
        {header()}
        <Notice kind="error">Couldn't read the protocol contracts: {userMessage(protocol.error)}</Notice>
      </>
    );
  }
  if (accounts.isLoading || protocol.isLoading) {
    return (
      <>
        {header()}
        <p className="empty">Looking for your Accounts…</p>
      </>
    );
  }

  const account = selected && accounts.data?.includes(selected) ? selected : accounts.data?.[0];
  if (!account) {
    return (
      <>
        {header()}
        <div className="max-w-lg mx-auto">
          {accounts.error && (
            <Notice kind="warn">
              Couldn't read your existing Accounts ({userMessage(accounts.error)}). Reload to try again before creating a
              new one.
            </Notice>
          )}
          <CreateAccountPanel />
        </div>
      </>
    );
  }

  return (
    <>
      {header(<AccountPicker owner={address} selected={account} />)}
      {children({ user: address, account })}
    </>
  );
}
