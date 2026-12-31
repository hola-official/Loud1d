import { Module, type Provider } from '@nestjs/common';
import { ParanoidRpc, PledgeService } from '@loud1d/core';
import { loadConfig } from './config';
import { STORE, type Loud1dStore } from './stores/store';
import { MemoryStore } from './stores/memory.store';
import { PostgresStore } from './stores/postgres.store';
import { WalletProofService } from './wallet/wallet-proof.service';
import { RequestsController } from './requests/requests.controller';
import { PledgesController } from './pledges/pledges.controller';
import { HealthController } from './health.controller';

const config = loadConfig();

const providers: Provider[] = [
  WalletProofService,
  {
    // PostgreSQL when it is configured, in memory when it is not, and the startup log
    // says plainly which one is in use.
    provide: STORE,
    useFactory: (): Loud1dStore =>
      config.databaseUrl ? new PostgresStore(config.databaseUrl) : new MemoryStore(),
  },
  {
    // assertLoopback inside ParanoidRpc refuses anything but a loopback address, because
    // contract RPC carries local owner scope.
    provide: ParanoidRpc,
    useFactory: () => new ParanoidRpc(config.rpcUrl),
  },
  {
    provide: PledgeService,
    useFactory: (rpc: ParanoidRpc, store: Loud1dStore) => new PledgeService(rpc, store),
    inject: [ParanoidRpc, STORE],
  },
];

@Module({
  controllers: [HealthController, RequestsController, PledgesController],
  providers,
})
export class AppModule {}
