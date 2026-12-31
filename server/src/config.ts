export type Config = {
  rpcUrl: string;
  databaseUrl?: string;
  port: number;
  /**
   * Development only. When true the server accepts a wallet claim without a signature.
   * It must never be set anywhere real, and the server shouts about it on startup.
   */
  trustUnsignedWallets: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    rpcUrl: env.PARANOID_RPC_URL ?? 'http://127.0.0.1:9601',
    databaseUrl: env.DATABASE_URL || undefined,
    port: Number(env.PORT ?? 3000),
    trustUnsignedWallets: env.LOUD1D_TRUST_UNSIGNED_WALLETS === 'yes-i-know-this-is-insecure',
  };
}
