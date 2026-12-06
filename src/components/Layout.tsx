import { Link, type LinkGetProps } from "@gatsbyjs/reach-router";
import type { ReactNode } from "react";
import { env } from "@/config/env";
import { ConnectButton } from "./ConnectButton";

const TABS = [
  { to: "/lend", label: "Lend" },
  { to: "/borrow", label: "Borrow" },
] as const;

const tabProps = ({ isPartiallyCurrent }: LinkGetProps) => ({
  "aria-current": isPartiallyCurrent ? ("page" as const) : undefined,
  className: `py-1 text-xs uppercase tracking-[0.2em] no-underline transition-colors border-b ${isPartiallyCurrent ? "text-lime border-lime" : "text-fog border-transparent hover:text-ivory"}`,
});

export function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="max-w-6xl mx-auto px-6 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-4 py-7 mb-10 border-b border-line">
        <div className="flex items-center gap-12">
          <Link to="/" className="text-sm font-extralight uppercase tracking-[0.35em] no-underline">
            Protocol
          </Link>
          <nav className="flex gap-8" aria-label="Main">
            {TABS.map((t) => (
              <Link key={t.to} to={t.to} getProps={tabProps}>
                {t.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-5">
          <Link to="/faucet" getProps={tabProps}>
            Faucet
          </Link>
          <span className="text-[0.65rem] uppercase tracking-[0.2em] text-fog border border-line px-2 py-0.5">
            {env.network}
          </span>
          <ConnectButton />
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
