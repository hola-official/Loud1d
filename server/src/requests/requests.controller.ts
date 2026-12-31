import {
  BadRequestException, Body, Controller, ForbiddenException, Get, Inject,
  NotFoundException, Param, Post, Query,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  BadTransition, NotAllowed, claim, concentration, displayTitle, editRequest, formatNoid,
  rankRequest, rankRequests, setStatus, visibleRequests,
  type BuildRequest, type RankablePledge, type RankingMode,
} from '@loud1d/core';
import { ParanoidRpc } from '@loud1d/core';
import { STORE, type Loud1dStore } from '../stores/store';
import { WalletProofService } from '../wallet/wallet-proof.service';
import { PledgeService } from '@loud1d/core';

@Controller('requests')
export class RequestsController {
  constructor(
    @Inject(STORE) private readonly store: Loud1dStore,
    private readonly wallets: WalletProofService,
    private readonly rpc: ParanoidRpc,
    private readonly pledges: PledgeService,
  ) {}

  private requireWallet(wallet?: string, signature?: string): string {
    if (!wallet) throw new BadRequestException('a wallet is required');
    if (!this.wallets.verify(wallet, signature)) {
      throw new ForbiddenException(`wallet ownership is not proven (proof is ${this.wallets.mode})`);
    }
    return wallet;
  }

  /** The ranked list. Both rankings are returned for every request, always. */
  @Get()
  async list(@Query('by') by?: string) {
    const mode: RankingMode = by === 'supporters' ? 'supporters' : 'weight';
    const requests = visibleRequests(await this.store.allRequests());

    const rows = await Promise.all(requests.map(async (r) => {
      const stored = await this.store.pledgesFor(r.id);
      // The state of each pledge comes from our node, so a rank cannot be faked by a caller.
      const rankable: RankablePledge[] = [];
      for (const p of stored) {
        const { state, pledge } = await this.pledges.refresh(p.address).catch(() => ({
          state: 'waiting_for_funds' as const, pledge: p,
        }));
        rankable.push({
          owner: pledge.owner,
          amountMicronoid: pledge.amountMicronoid ?? 0n,
          lockDays: pledge.lockDays,
          state,
        });
      }
      const ranking = rankRequest(r.id, rankable);
      return { request: r, ranking, concentration: concentration(rankable) };
    }));

    const ordered = rankRequests(rows.map((r) => r.ranking), mode);
    return {
      rankedBy: mode,
      requests: ordered.map((ranking) => {
        const row = rows.find((x) => x.ranking.requestId === ranking.requestId)!;
        return {
          id: row.request.id,
          title: displayTitle(row.request),
          status: row.request.status,
          claimedBy: row.request.claimedBy ?? null,
          isExample: row.request.isExample ?? false,
          lockedNoid: formatNoid(ranking.lockedMicronoid),
          supporters: ranking.supporters,
          weight: ranking.weight.toString(),
          // Shown so a high supporter count cannot imply broad backing on its own.
          topSupporterShare: `${row.concentration}%`,
        };
      }),
      note: 'Requests live on this server. Only the pledges are on chain.',
    };
  }

  @Post()
  async create(@Body() body: {
    title?: string; body?: string; author?: string; signature?: string;
    /**
     * Marks a request as a demonstration. The working rules require every sample to be
     * labelled, so the server stores the flag and `displayTitle` prefixes [EXAMPLE] on the
     * way out. A caller can only ever set this to true, never clear it on someone else's.
     */
    isExample?: boolean;
  }) {
    const author = this.requireWallet(body.author, body.signature);
    const title = (body.title ?? '').trim();
    if (!title) throw new BadRequestException('a request needs a title');

    const request: BuildRequest = {
      id: randomUUID(), title: title.slice(0, 120),
      body: (body.body ?? '').trim().slice(0, 4_000),
      author, status: 'wanted',
      isExample: body.isExample === true,
    };
    await this.store.saveRequest(request);
    return { id: request.id, status: request.status, isExample: request.isExample };
  }

  private async mutate(id: string, fn: (r: BuildRequest) => BuildRequest) {
    const request = await this.store.loadRequest(id);
    if (!request) throw new NotFoundException('no such request');
    try {
      const next = fn(request);
      await this.store.saveRequest(next);
      return { id: next.id, status: next.status, claimedBy: next.claimedBy ?? null };
    } catch (e) {
      if (e instanceof NotAllowed) throw new ForbiddenException((e as Error).message);
      if (e instanceof BadTransition) throw new BadRequestException((e as Error).message);
      throw e;
    }
  }

  @Post(':id/claim')
  async claimRequest(@Param('id') id: string, @Body() body: { builder?: string; signature?: string }) {
    const builder = this.requireWallet(body.builder, body.signature);
    const protocol = await this.rpc.getContractProtocol();
    const height = BigInt((protocol as { tip_height?: string }).tip_height ?? '0');
    return this.mutate(id, (r) => claim(r, builder, height, true));
  }

  @Post(':id/status')
  async status(
    @Param('id') id: string,
    @Body() body: { status?: 'wanted' | 'building' | 'shipped'; claimant?: string; signature?: string },
  ) {
    const claimant = this.requireWallet(body.claimant, body.signature);
    if (!body.status) throw new BadRequestException('status is required');
    return this.mutate(id, (r) => setStatus(r, body.status!, claimant, true));
  }

  @Post(':id/edit')
  async edit(
    @Param('id') id: string,
    @Body() body: { title?: string; body?: string; author?: string; signature?: string },
  ) {
    const author = this.requireWallet(body.author, body.signature);
    return this.mutate(id, (r) => editRequest(r, { title: body.title, body: body.body }, author, true));
  }
}
