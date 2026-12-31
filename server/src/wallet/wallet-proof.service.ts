import { Injectable, Logger } from '@nestjs/common';
import { loadConfig } from '../config';

/**
 * Proof that a caller owns the wallet they claim.
 *
 * The plan requires this before anyone can edit a request or claim one. It is **not
 * implemented**: Parano1d's own signing scheme is still being settled, and inventing a
 * scheme here would be worse than having none, because it would look finished.
 *
 * So this denies by default. A request that needs a wallet is refused outright unless the
 * operator has explicitly set the insecure development flag. Nothing anywhere treats an
 * unproven caller as proven, and no endpoint takes `verified` from a request body.
 */
@Injectable()
export class WalletProofService {
  private readonly log = new Logger(WalletProofService.name);
  private readonly trustUnsigned = loadConfig().trustUnsignedWallets;

  constructor() {
    if (this.trustUnsigned) {
      this.log.warn(
        'LOUD1D_TRUST_UNSIGNED_WALLETS is set: ANY caller can act as ANY wallet. ' +
        'Development only. Never set this where real wallets are involved.',
      );
    }
  }

  /** True only when ownership is actually proven. */
  verify(_wallet: string, _signature?: string): boolean {
    if (this.trustUnsigned) return true;
    return false; // not implemented, and says so rather than pretending
  }

  get isImplemented(): boolean {
    return false;
  }

  get mode(): 'unimplemented' | 'insecure-development' {
    return this.trustUnsigned ? 'insecure-development' : 'unimplemented';
  }
}
