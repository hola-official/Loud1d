import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Pool } from 'pg';
import type { BuildRequest, LockDays, RequestStatus, StoredPledge } from '@loud1d/core';
import type { Loud1dStore } from './store';

/**
 * PostgreSQL store.
 *
 * Every amount and height is `numeric(39,0)`, never `bigint` and never a float: a
 * micronoid amount runs to u64, which overflows a signed 64-bit column at the top of its
 * range and loses precision in anything floating. They come back as strings and are
 * converted to bigint deliberately.
 */
@Injectable()
export class PostgresStore implements Loud1dStore, OnModuleInit {
  private readonly log = new Logger(PostgresStore.name);
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  async onModuleInit() {
    await this.migrate();
    this.log.log('PostgreSQL store ready');
  }

  async migrate() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS requests (
        id            text PRIMARY KEY,
        title         text        NOT NULL,
        body          text        NOT NULL DEFAULT '',
        author        text        NOT NULL,
        status        text        NOT NULL CHECK (status IN ('wanted','building','shipped')),
        claimed_by    text,
        claimed_at_height numeric(39,0),
        hidden        boolean     NOT NULL DEFAULT false,
        is_example    boolean     NOT NULL DEFAULT false,
        created_at    timestamptz NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS pledges (
        address            text PRIMARY KEY,
        opening_hex        text        NOT NULL,
        request_id         text        NOT NULL REFERENCES requests(id),
        owner              text        NOT NULL,
        unlock_height      numeric(39,0) NOT NULL,
        created_at_height  numeric(39,0) NOT NULL,
        slot_index         integer,
        creation_id        text,
        first_seen_height  numeric(39,0),
        amount_micronoid   numeric(39,0),
        closed             boolean     NOT NULL DEFAULT false,
        created_at         timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS pledges_request_idx ON pledges (request_id);

      -- One counter per request, so two pledges on the same request can never be given
      -- the same terms and collide onto a single vault address.
      CREATE TABLE IF NOT EXISTS unique_offsets (
        request_id text PRIMARY KEY REFERENCES requests(id),
        next_offset numeric(39,0) NOT NULL DEFAULT 0
      );
    `);
  }

  private static toPledge(r: Record<string, unknown>): StoredPledge {
    const big = (v: unknown) => (v === null || v === undefined ? undefined : BigInt(String(v)));
    return {
      address: String(r.address),
      openingHex: String(r.opening_hex),
      requestId: String(r.request_id),
      owner: String(r.owner),
      unlockHeight: BigInt(String(r.unlock_height)),
      createdAtHeight: BigInt(String(r.created_at_height)),
      slotIndex: r.slot_index === null ? undefined : Number(r.slot_index),
      creationId: r.creation_id === null ? undefined : String(r.creation_id),
      firstSeenHeight: big(r.first_seen_height),
      amountMicronoid: big(r.amount_micronoid),
      closed: Boolean(r.closed),
    } as StoredPledge;
  }

  async save(p: StoredPledge) {
    await this.pool.query(
      `INSERT INTO pledges (address, opening_hex, request_id, owner, unlock_height,
         created_at_height, slot_index, creation_id, first_seen_height, amount_micronoid, closed)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (address) DO UPDATE SET
         slot_index = EXCLUDED.slot_index,
         creation_id = COALESCE(pledges.creation_id, EXCLUDED.creation_id),
         first_seen_height = COALESCE(pledges.first_seen_height, EXCLUDED.first_seen_height),
         amount_micronoid = EXCLUDED.amount_micronoid,
         -- closed never goes back to false: a vault that has been closed stays closed.
         closed = pledges.closed OR EXCLUDED.closed`,
      [
        p.address, p.openingHex, p.requestId, p.owner,
        p.unlockHeight.toString(), p.createdAtHeight.toString(),
        p.slotIndex ?? null, p.creationId ?? null,
        p.firstSeenHeight?.toString() ?? null,
        p.amountMicronoid?.toString() ?? null,
        p.closed ?? false,
      ],
    );
  }

  async load(address: string) {
    const { rows } = await this.pool.query('SELECT * FROM pledges WHERE address = $1', [address]);
    return rows[0] ? PostgresStore.toPledge(rows[0]) : null;
  }

  async pledgesFor(requestId: string) {
    const { rows } = await this.pool.query('SELECT * FROM pledges WHERE request_id = $1', [requestId]);
    return rows.map(PostgresStore.toPledge);
  }

  async allPledges() {
    const { rows } = await this.pool.query('SELECT * FROM pledges');
    return rows.map(PostgresStore.toPledge);
  }

  /** Atomic, so two simultaneous pledges cannot be handed the same offset. */
  async nextUniqueOffset(_owner: string, requestId: string, _lockDays: LockDays) {
    const { rows } = await this.pool.query(
      `INSERT INTO unique_offsets (request_id, next_offset) VALUES ($1, 1)
       ON CONFLICT (request_id) DO UPDATE SET next_offset = unique_offsets.next_offset + 1
       RETURNING next_offset`,
      [requestId],
    );
    return BigInt(String(rows[0].next_offset));
  }

  async saveRequest(r: BuildRequest) {
    await this.pool.query(
      `INSERT INTO requests (id, title, body, author, status, claimed_by, claimed_at_height, hidden, is_example)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title, body = EXCLUDED.body, status = EXCLUDED.status,
         claimed_by = EXCLUDED.claimed_by, claimed_at_height = EXCLUDED.claimed_at_height,
         hidden = EXCLUDED.hidden`,
      [
        r.id, r.title, r.body, r.author, r.status,
        r.claimedBy ?? null, r.claimedAtHeight?.toString() ?? null,
        r.hidden ?? false, r.isExample ?? false,
      ],
    );
  }

  private static toRequest(r: Record<string, unknown>): BuildRequest {
    return {
      id: String(r.id), title: String(r.title), body: String(r.body),
      author: String(r.author), status: String(r.status) as RequestStatus,
      claimedBy: r.claimed_by === null ? undefined : String(r.claimed_by),
      claimedAtHeight: r.claimed_at_height === null ? undefined : BigInt(String(r.claimed_at_height)),
      hidden: Boolean(r.hidden), isExample: Boolean(r.is_example),
    };
  }

  async loadRequest(id: string) {
    const { rows } = await this.pool.query('SELECT * FROM requests WHERE id = $1', [id]);
    return rows[0] ? PostgresStore.toRequest(rows[0]) : null;
  }

  async allRequests() {
    const { rows } = await this.pool.query('SELECT * FROM requests ORDER BY created_at DESC');
    return rows.map(PostgresStore.toRequest);
  }

  async close() { await this.pool.end(); }
}
