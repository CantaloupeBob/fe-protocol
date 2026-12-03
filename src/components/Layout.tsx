import { Link, type LinkGetProps } from "@gatsbyjs/reach-router";
import type { ReactNode } from "react";
import { env } from "@/config/env";
import { ConnectButton } from "./ConnectButton";

const TABS = [
  { to: "/lend", label: "Lend" },
  { to: "/borrow", label: "Borrow" },
  { to: "/faucet", label: "Faucet" },
] as const;

const tabProps = ({ isPartiallyCurrent }: LinkGetProps) => ({
  "aria-current": isPartiallyCurrent ? ("page" as const) : undefined,
  className: `px-3 py-1 ${isPartiallyCurrent ? "font-bold underline" : ""}`,
});

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-4xl mx-auto p-4">
      <header className="flex items-center justify-between mb-4">
        <nav className="flex gap-1" aria-label="Main">
          {TABS.map((t) => (
            <Link key={t.to} to={t.to} getProps={tabProps}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <span className="text-sm opacity-70">{env.network}</span>
          <ConnectButton />
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
