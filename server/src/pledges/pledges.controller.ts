import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Post, ServiceUnavailableException,
} from '@nestjs/common';
import {
  BadLockLength, LOCK_DAYS, NotAllowed, PledgeService, PledgeTooSmall, UnsafeFeeCeiling,
  formatNoid, parseNoid, type LockDays,
} from '@loud1d/core';
import { STORE, type Loud1dStore } from '../stores/store';
import { WalletProofService } from '../wallet/wallet-proof.service';

@Controller('pledges')
export class PledgesController {
  constructor(
    private readonly service: PledgeService,
    @Inject(STORE) private readonly store: Loud1dStore,
    private readonly wallets: WalletProofService,
  ) {}

  /**
   * Work out where a holder should send their NOID, without broadcasting anything.
   *
   * The caller supplies only a request, a wallet, a lock length and an amount. Heights,
   * the fee ceiling, the address and the opening all come from our own node.
   */
  @Post('prepare')
  async prepare(@Body() body: {
    requestId?: string; owner?: string; lockDays?: number; amountNoid?: string; signature?: string;
  }) {
    const { requestId, owner, lockDays, amountNoid } = body;
    if (!requestId || !owner || !amountNoid) {
      throw new BadRequestException('requestId, owner and amountNoid are all required');
    }
    if (!LOCK_DAYS.includes(lockDays as LockDays)) {
      throw new BadRequestException(`lockDays must be one of ${LOCK_DAYS.join(', ')}`);
    }
    if (!this.wallets.verify(owner, body.signature)) {
      throw new ForbiddenException(
        `wallet ownership is not proven (proof is ${this.wallets.mode}), so no pledge can be prepared`,
      );
    }

    const request = await this.store.loadRequest(requestId);
    if (!request) throw new NotFoundException('no such request');
    if (request.hidden) throw new ForbiddenException('this request is hidden');

    let amount: bigint;
    try {
      amount = parseNoid(amountNoid);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }

    try {
      const { terms, stored } = await this.service.preparePledge({
        requestId, owner, lockDays: lockDays as LockDays, intendedAmountMicronoid: amount,
      });
      return {
        fundThisAddress: stored.address,
        sendExactly: formatNoid(amount),
        unlockHeight: stored.unlockHeight.toString(),
        maxFeeNoid: formatNoid(terms.maxFeeMicronoid),
        warning:
          'Send from the wallet you gave as the owner. Only that wallet can get the NOID back, ' +
          'and the closing fee comes out of the vault.',
      };
    } catch (e) {
      // A refusal here is the point of the guard, so it must read as a refusal, not a crash.
      if (e instanceof PledgeTooSmall || e instanceof UnsafeFeeCeiling || e instanceof BadLockLength) {
        throw new BadRequestException((e as Error).message);
      }
      // The node rejecting a malformed owner address is the caller's mistake, not ours,
      // so it must not be reported as the service being unavailable.
      const message = (e as Error).message;
      if (/invalid address/i.test(message)) {
        throw new BadRequestException(`that owner address is not a valid Parano1d address`);
      }
      throw new ServiceUnavailableException(`the node could not prepare this pledge: ${message}`);
    }
  }

  /** Ask our node what really happened to a pledge. */
  @Get(':address')
  async show(@Param('address') address: string) {
    try {
      const { pledge, state } = await this.service.refresh(address);
      return {
        address: pledge.address,
        requestId: pledge.requestId,
        owner: pledge.owner,
        state,
        amountNoid: pledge.amountMicronoid ? formatNoid(pledge.amountMicronoid) : null,
        unlockHeight: pledge.unlockHeight.toString(),
      };
    } catch {
      throw new NotFoundException('no such pledge');
    }
  }

  /** What the owner needs in order to close it themselves. Loud1d never closes anything. */
  @Post(':address/close-instructions')
  async closeInstructions(
    @Param('address') address: string,
    @Body() body: { claimant?: string; signature?: string },
  ) {
    if (!body.claimant) throw new BadRequestException('claimant is required');
    if (!this.wallets.verify(body.claimant, body.signature)) {
      throw new ForbiddenException(`wallet ownership is not proven (proof is ${this.wallets.mode})`);
    }
    try {
      const out = await this.service.closeInstructions(address, body.claimant);
      return {
        ...out,
        unlockHeight: out.unlockHeight.toString(),
        tipHeight: out.tipHeight.toString(),
        note: 'Loud1d cannot close this for you. Close it from your own wallet.',
      };
    } catch (e) {
      if (e instanceof NotAllowed) throw new ForbiddenException((e as Error).message);
      throw new NotFoundException((e as Error).message);
    }
  }
}
