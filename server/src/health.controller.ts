import { Controller, Get } from '@nestjs/common';
import { ParanoidRpc } from '@loud1d/core';
import { loadConfig } from './config';
import { WalletProofService } from './wallet/wallet-proof.service';

@Controller()
export class HealthController {
  constructor(
    private readonly rpc: ParanoidRpc,
    private readonly wallets: WalletProofService,
  ) {}

  /** Says what is actually working, including what is not. */
  @Get('health')
  async health() {
    const config = loadConfig();
    let node: Record<string, unknown>;
    try {
      const p = await this.rpc.getContractProtocol() as Record<string, unknown>;
      node = {
        reachable: true,
        tipHeight: String(p.tip_height ?? ''),
        contractsActive: p.active_at_next_block === true,
        runtimeAvailable: p.runtime_available === true,
      };
    } catch (e) {
      node = { reachable: false, error: (e as Error).message };
    }

    return {
      node,
      store: config.databaseUrl ? 'postgres' : 'in-memory (data is lost on restart)',
      walletProof: this.wallets.mode,
      ready: node.reachable === true && config.databaseUrl !== undefined && this.wallets.isImplemented,
      knownGaps: [
        this.wallets.isImplemented ? null : 'wallet ownership proof is not implemented, so writes are refused',
        config.databaseUrl ? null : 'no DATABASE_URL: openings would be lost on restart',
      ].filter(Boolean),
    };
  }

  @Get()
  root() {
    return { name: 'Loud1d', note: 'Requests live here. Only the pledges are on chain.' };
  }
}
