import { LocationProvider, Redirect, Router } from "@gatsbyjs/reach-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { Layout } from "@/components/Layout";
import { Toaster } from "@/components/Toaster";
import { Card, Notice } from "@/components/ui";
import { missingEnv } from "@/config/env";
import { wagmiConfig } from "@/config/wagmi";
import { BorrowPage } from "@/features/borrow/BorrowPage";
import { FaucetPage } from "@/features/faucet/FaucetPage";
import { LendPage } from "@/features/lend/LendPage";
import { queryClient } from "@/lib/queryClient";

export function App() {
  const missing = missingEnv();
  if (missing.length > 0) {
    return (
      <div className="max-w-2xl mx-auto p-4">
        <Card title="Setup needed">
          <Notice kind="error">Missing environment variables: {missing.join(", ")}</Notice>
          <p>Copy `.env.example` to `.env` and fill them in (see README.md), then restart the dev server.</p>
        </Card>
      </div>
    );
  }

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        {/* LocationProvider lets the nav <Link>s (outside the Router) know the current location.
            primary={false}: the default focuses the route on every navigation, which scrolls the header out of view. */}
        <LocationProvider>
          <Layout>
            <Router primary={false}>
              <Redirect from="/" to="/lend" noThrow />
              <LendPage path="/lend" />
              <BorrowPage path="/borrow" />
              <Redirect from="/trade" to="/borrow" noThrow />
              <FaucetPage path="/faucet" />
            </Router>
          </Layout>
          <Toaster />
        </LocationProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
