/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HL_NETWORK?: string;
  readonly VITE_ADDRESS_REGISTRY?: string;
  readonly VITE_MOCK_BTC?: string;
  readonly VITE_API_URL?: string;
  readonly VITE_FACTORY_FROM_BLOCK?: string;
  readonly VITE_HYPEREVM_RPC_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
