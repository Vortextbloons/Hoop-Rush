import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import {
  ROOM_PROTOCOL_VERSION,
  commandIdSchema,
  describeLegacyRoomRejection,
  idSchema,
  multiplayerRoomSyncSchema,
  type CommandId,
  type Id,
} from '@hoop-rush/data-contracts';

let supabaseModulePromise: Promise<typeof import('@supabase/supabase-js')> | null = null;

function loadSupabaseModule(): Promise<typeof import('@supabase/supabase-js')> {
  if (!supabaseModulePromise) supabaseModulePromise = import('@supabase/supabase-js');
  return supabaseModulePromise;
}

const sharedClients = new Map<string, SupabaseClient>();

export async function supabaseClient(
  url: string,
  publishableKey: string,
  storageKey?: string,
): Promise<SupabaseClient> {
  const key = `${url}${publishableKey}${storageKey ?? ''}`;
  const existing = sharedClients.get(key);
  if (existing) return existing;
  const { createClient } = await loadSupabaseModule();
  const loadedClient = sharedClients.get(key);
  if (loadedClient) return loadedClient;
  const client = createClient(url, publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      ...(storageKey ? { storageKey } : {}),
    },
  });
  sharedClients.set(key, client);
  return client;
}

export function isUsableSupabaseUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1') return parsed.protocol === 'http:';
  return parsed.protocol === 'https:' && host.endsWith('.supabase.co');
}

function legacyJwtRole(key: string): string | null {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  const segment = parts[1];
  if (!segment) return null;
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const payload: unknown = JSON.parse(atob(padded));
    if (typeof payload !== 'object' || payload === null) return null;
    const role = (payload as Record<string, unknown>)['role'];
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

export function isUsablePublishableKey(key: string): boolean {
  if (key.length < 20 || /\s/.test(key)) return false;
  const lower = key.toLowerCase();
  if (lower.includes('your-') || lower.includes('example') || lower.includes('placeholder'))
    return false;
  if (key.startsWith('sb_secret_')) return false;
  if (key.startsWith('sb_publishable_')) return true;
  if (!key.startsWith('eyJ')) return false;
  return legacyJwtRole(key) === 'anon';
}

export function readSupabaseEnv(): {
  url?: string;
  publishableKey?: string;
} {
  const env = import.meta.env as Record<string, unknown>;
  const rawUrl = env['VITE_SUPABASE_URL'];
  const rawKey = env['VITE_SUPABASE_PUBLISHABLE_KEY'];
  const url = typeof rawUrl === 'string' ? rawUrl.trim().replace(/\/+$/, '') : undefined;
  const publishableKey = typeof rawKey === 'string' ? rawKey.trim() : undefined;
  return {
    url: url && isUsableSupabaseUrl(url) ? url : undefined,
    publishableKey:
      publishableKey && isUsablePublishableKey(publishableKey) ? publishableKey : undefined,
  };
}

export function isMultiplayerConfigured(): boolean {
  const { url, publishableKey } = readSupabaseEnv();
  return Boolean(url && publishableKey);
}

/**
 * Ensure an anonymous session and return its user id when the client reports
 * one.
 *
 * Callers that also need their own seat pass the id instead of asking the auth
 * server again: `getSession` reads the persisted session locally, while
 * `getUser` costs a round trip. A null id just means the caller falls back to
 * that round trip.
 */
export async function ensureAnonymousUser(client: SupabaseClient): Promise<string | null> {
  try {
    const session = await client.auth.getSession();
    const uid = session.data.session?.user.id;
    if (uid) return uid;
  } catch {
    throw new Error('anonymous sign-in unreachable: failed to fetch');
  }
  try {
    const signed = await client.auth.signInAnonymously();
    if (signed.error) throw new Error(`anonymous sign-in failed: ${signed.error.message}`);
    return signed.data.user?.id ?? null;
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('anonymous sign-in failed:')) throw e;
    throw new Error('anonymous sign-in unreachable: failed to fetch');
  }
}

export async function ensureAnonymous(client: SupabaseClient): Promise<void> {
  await ensureAnonymousUser(client);
}

export async function getMultiplayerClient(): Promise<SupabaseClient> {
  const { url, publishableKey } = readSupabaseEnv();
  if (!url || !publishableKey) throw new Error('Online rooms are unavailable in this setup.');
  const client = await supabaseClient(url, publishableKey);
  await ensureAnonymous(client);
  return client;
}

export function cachedRoomTransport<T>(
  cache: Map<string, T>,
  options: { url?: string; publishableKey?: string; storageKey?: string } | undefined,
  create: (options: { url?: string; publishableKey?: string; storageKey: string }) => T,
): T {
  const env = readSupabaseEnv();
  const url = options?.url ?? env.url;
  const publishableKey = options?.publishableKey ?? env.publishableKey;
  const storageKey = options?.storageKey ?? '';
  return getCachedTransport(cache, `${url ?? 'memory'}${publishableKey ?? ''}${storageKey}`, () =>
    create({ url, publishableKey, storageKey }),
  );
}

export function createRoomClientFactory(options?: {
  url?: string;
  publishableKey?: string;
  storageKey?: string;
}): (() => Promise<SupabaseClient>) | null {
  const candidateUrl =
    typeof options?.url === 'string' ? options.url.trim().replace(/\/+$/, '') : undefined;
  const candidateKey =
    typeof options?.publishableKey === 'string' ? options.publishableKey.trim() : undefined;
  if (
    !candidateUrl ||
    !candidateKey ||
    !isUsableSupabaseUrl(candidateUrl) ||
    !isUsablePublishableKey(candidateKey)
  ) {
    return null;
  }
  let clientPromise: Promise<SupabaseClient> | null = null;
  return () => {
    clientPromise ??= supabaseClient(candidateUrl, candidateKey, options?.storageKey);
    return clientPromise;
  };
}

export function rpcRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function rpcNumber(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' ? value : undefined;
}

function rpcString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' ? value : undefined;
}

export function rpcCommandResult(value: unknown): {
  accepted: boolean;
  ordinal: number | undefined;
  revision: number | undefined;
  rejectionCode: string | undefined;
  commandId: string | undefined;
} {
  const record = rpcRecord(value);
  return {
    accepted: record['accepted'] === true,
    ordinal: rpcNumber(record, 'ordinal'),
    revision: rpcNumber(record, 'revision'),
    rejectionCode: rpcString(record, 'rejectionCode') ?? rpcString(record, 'rejection_code'),
    commandId: rpcString(record, 'commandId'),
  };
}

export function rpcChallenge(value: unknown): string {
  if (typeof value === 'string' && value.length > 0) return value;
  throw new Error('verification challenge failed: server returned no challenge');
}

export interface RoomCommandRow {
  command_id: string;
  ordinal: number;
  actor_participant_id: string;
  payload: unknown;
}

export function parseRoomCommandRows<C>(
  rows: readonly RoomCommandRow[],
  roomId: Id,
  schemaVersion: number,
  schema: { parse(value: unknown): C },
  includeOrdinal: boolean,
): C[] {
  return rows.map((row) =>
    schema.parse({
      schemaVersion,
      roomId,
      commandId: row.command_id,
      ...(includeOrdinal ? { ordinal: row.ordinal } : {}),
      actorParticipantId: row.actor_participant_id,
      payload: row.payload,
    }),
  );
}

export function roomPreviewFields(record: Record<string, unknown>): {
  roomId: Id;
  revision: number;
  expiresAt: string | null;
  createdAt: string | null;
} {
  const timestamp = (key: string): string | null => {
    const value = record[key];
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
  };
  return {
    roomId: idSchema.parse(stringField(record, 'room_id')),
    revision: rpcNumber(record, 'revision') ?? 0,
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at'),
  };
}

export async function fetchRoomRows(options: {
  client: SupabaseClient;
  roomsTable: string;
  roomSelect: string;
  membersTable: string;
  membersSelect: string;
  roomId: string;
}): Promise<{ room: unknown; members: unknown[] }> {
  // Both reads are keyed by the room id the caller already holds, so they run
  // together instead of one round trip after the other. Error precedence stays
  // the room's: a missing room is reported before missing membership.
  const [roomResponse, memberResponse] = await Promise.all([
    options.client
      .from(options.roomsTable)
      .select(options.roomSelect)
      .eq('id', options.roomId)
      .single(),
    options.client
      .from(options.membersTable)
      .select(options.membersSelect)
      .eq('room_id', options.roomId),
  ]);
  const roomData: unknown = roomResponse.data;
  if (roomResponse.error) throw new Error('authorization: cannot read room');
  if (roomData == null) throw new Error('authorization: cannot read room');
  const memberData: unknown = memberResponse.data;
  if (memberResponse.error || !Array.isArray(memberData) || memberData.length === 0) {
    throw new Error('members failed: cannot verify room membership');
  }
  return { room: roomData, members: memberData };
}

/**
 * Resolve the caller's own seat.
 *
 * Pass `uid` when the caller already established the anonymous session; it
 * avoids a second auth round trip. The query is still filtered by that uid and
 * guarded by row-level security, so a wrong uid yields no row rather than
 * someone else's seat. A null uid falls back to the auth lookup.
 */
export async function readRoomParticipant(
  client: SupabaseClient,
  membersTable: string,
  roomId: string,
  uid?: string | null,
): Promise<'p1' | 'p2'> {
  let resolvedUid = uid ?? undefined;
  if (resolvedUid === undefined) {
    const user = await client.auth.getUser();
    resolvedUid = user.data.user?.id;
  }
  if (!resolvedUid) throw new Error('membership: not signed in');
  const memberResponse = await client
    .from(membersTable)
    .select('participant_id')
    .eq('room_id', roomId)
    .eq('uid', resolvedUid)
    .single();
  const seat: unknown = memberResponse.data;
  if (memberResponse.error || seat == null) {
    throw new Error('membership: no seat in this room');
  }
  const participantId = (seat as { participant_id?: unknown }).participant_id;
  if (participantId !== 'p1' && participantId !== 'p2') {
    throw new Error('membership: no seat in this room');
  }
  return participantId;
}

export async function submitRoomVerification(options: {
  client: SupabaseClient;
  rpc: string;
  roomId: string;
  receipt: unknown;
  ownReceiptId: string;
  expectedRevision: number | undefined;
}): Promise<{ receiptId: string; revision: number }> {
  const response = await options.client.rpc(options.rpc, {
    p_room_id: options.roomId,
    p_receipt_id: options.ownReceiptId,
    p_receipt: options.receipt,
    p_expected_revision: options.expectedRevision ?? null,
  });
  if (response.error) throw new Error(`verification submit failed: ${response.error.message}`);
  const record = rpcRecord(response.data);
  if (record['accepted'] !== true) {
    const rejectionCode =
      typeof record['rejectionCode'] === 'string' ? record['rejectionCode'] : 'invalid-receipt';
    const rejectionRevision = rpcNumber(record, 'revision') ?? null;
    throw Object.assign(new Error(`verification submit rejected: ${rejectionCode}`), {
      rejectionCode,
      revision: rejectionRevision,
    });
  }
  const receiptId =
    typeof record['receiptId'] === 'string' && record['receiptId'].length > 0
      ? record['receiptId']
      : options.ownReceiptId;
  return { receiptId, revision: rpcNumber(record, 'revision') ?? 0 };
}

export async function commitRoomFallback(options: {
  client: SupabaseClient;
  rpc: string;
  roomId: string;
  cursor: string;
  payload: unknown;
  expectedRevision: number | undefined;
}): Promise<{ stored: boolean; revision: number }> {
  const response = await options.client.rpc(options.rpc, {
    p_room_id: options.roomId,
    p_cursor: options.cursor,
    p_payload: options.payload,
    p_expected_revision: options.expectedRevision ?? null,
  });
  if (response.error) throw new Error(`commit fallback failed: ${response.error.message}`);
  const record = rpcRecord(response.data);
  return { stored: record['stored'] === true, revision: rpcNumber(record, 'revision') ?? 0 };
}

export async function resolveRoomTimeout(options: {
  client: SupabaseClient;
  rpc: string;
  roomId: string;
}): Promise<{
  roomId: Id;
  commandId: CommandId;
  ordinal: number;
  revision: number;
} | null> {
  const response = await options.client.rpc(options.rpc, { p_room_id: options.roomId });
  if (response.error || !response.data) return null;
  const record = rpcRecord(response.data);
  if (record['accepted'] !== true) return null;
  const ordinal = rpcNumber(record, 'ordinal');
  const revision = rpcNumber(record, 'revision');
  if (
    ordinal === undefined ||
    revision === undefined ||
    !Number.isInteger(ordinal) ||
    ordinal < 0 ||
    !Number.isInteger(revision) ||
    revision < 0
  ) {
    throw new Error('timeout resolve failed: malformed response');
  }
  return {
    roomId: idSchema.parse(options.roomId),
    commandId: commandIdSchema.parse(rpcString(record, 'commandId')),
    ordinal,
    revision,
  };
}

export function getCachedTransport<T>(cache: Map<string, T>, key: string, create: () => T): T {
  const existing = cache.get(key);
  if (existing) return existing;
  const created = create();
  cache.set(key, created);
  return created;
}

export function parseRoomCode<T>(
  code: string,
  schema: {
    safeParse(value: string): { success: true; data: T } | { success: false };
  },
): T {
  const clean = code.replace(/\D/g, '').slice(0, 4);
  const parsed = schema.safeParse(clean);
  if (!parsed.success) {
    throw new Error(`invalid-code: expected the host's 4-digit code (got ${code})`);
  }
  return parsed.data;
}

export function stringField(record: Record<string, unknown>, key: string, fallback = ''): string {
  const value = record[key];
  return typeof value === 'string' ? value : fallback;
}

export interface RpcRoomPayload<Code> {
  room_id: Id;
  code: Code | null;
  participant_id: 'p1' | 'p2' | undefined;
}

export function rpcRoomPayload<Code>(
  value: unknown,
  codeSchema: { parse(value: string): Code },
): RpcRoomPayload<Code> {
  const record = value as Record<string, unknown>;
  const participantRaw = record['participant_id'];
  const rawCode = record['code'];
  return {
    room_id: idSchema.parse(stringField(record, 'room_id')),
    code: typeof rawCode === 'string' ? codeSchema.parse(rawCode) : null,
    participant_id: participantRaw === 'p1' || participantRaw === 'p2' ? participantRaw : undefined,
  };
}

export async function readRoomSync(
  client: SupabaseClient,
  mode: 'fixed-five' | 'havoc' | 'cap-rush',
  roomId: string,
  afterOrdinal: number,
) {
  await ensureAnonymous(client);
  const response = await client.rpc('multiplayer_room_sync', {
    p_mode: mode,
    p_room_id: roomId,
    p_after_ordinal: afterOrdinal,
    p_protocol_version: ROOM_PROTOCOL_VERSION,
  });
  if (response.error) throw roomProtocolError(response.error);
  return multiplayerRoomSyncSchema.parse(response.data);
}

/**
 * Turn a protocol refusal into a message a player can act on.
 *
 * The server refuses outdated rooms and versionless clients with stable error
 * codes; the spec requires old clients be told to start a new room rather than
 * silently half-work. Anything else passes through unchanged.
 */
export function roomProtocolError(error: { message: string; details?: string | null }): Error {
  const message = error.message;
  if (message.includes('outdated-room')) {
    return new Error(describeLegacyRoomRejection(ROOM_PROTOCOL_VERSION));
  }
  if (message.includes('unsupported-protocol')) {
    return new Error(
      'This version of the game cannot talk to the server. Reload the page, then start a new room.',
    );
  }
  return new Error(`room sync failed: ${message}`);
}

export interface RealtimeRoomRegistryOptions {
  label: string;
  topic: (roomId: string) => string;
  getClient: () => Promise<SupabaseClient>;
}

export function createRealtimeRoomRegistry(options: RealtimeRoomRegistryOptions) {
  const rooms = new Map<
    string,
    {
      handlers: Map<() => void, ((error: Error) => void) | undefined>;
      channel: RealtimeChannel | null;
      subscribed: boolean;
    }
  >();

  function invalidate(roomId: string): void {
    for (const handler of rooms.get(roomId)?.handlers.keys() ?? []) handler();
  }

  function failed(roomId: string, error: Error): void {
    for (const onError of rooms.get(roomId)?.handlers.values() ?? []) onError?.(error);
  }

  return {
    notify(roomId: string, payload?: Record<string, unknown>): void {
      const record = rooms.get(roomId);
      const channel = record?.channel;
      // Broadcast is only a wake-up hint: with no live subscribed channel the
      // authoritative RPC + sync path still converges, so fail silently.
      if (!record?.subscribed || !channel) return;
      try {
        Promise.resolve(
          channel.send({ type: 'broadcast', event: 'room-changed', payload: payload ?? {} }),
        ).catch(() => {});
      } catch {
        // Never let a hint break or delay the mutation that produced it.
      }
    },
    subscribe(roomId: string, handler: () => void, onError?: (error: Error) => void) {
      let record = rooms.get(roomId);
      if (!record) {
        record = { handlers: new Map(), channel: null, subscribed: false };
        rooms.set(roomId, record);
      }
      record.handlers.set(handler, onError);
      if (!record.channel) {
        const target = record;
        void options
          .getClient()
          .then(async (client) => {
            await ensureAnonymous(client);
            // Private channels are authorized against the synced auth token.
            await client.realtime.setAuth();
            const { REALTIME_SUBSCRIBE_STATES } = await loadSupabaseModule();
            const current = rooms.get(roomId);
            if (!current || current !== target || current.channel || current.handlers.size === 0)
              return;
            const channel = client
              .channel(options.topic(roomId), {
                config: { private: true, broadcast: { self: false, ack: false } },
              })
              .on('broadcast', { event: 'room-changed' }, () => {
                invalidate(roomId);
              });
            // The initial SUBSCRIBED must not invalidate: the session syncs
            // right after subscribing. Only a SUBSCRIBED that follows a
            // non-subscribed state (a reconnect) means changes may have
            // landed while the channel was down.
            let disconnected = false;
            current.channel = channel.subscribe((status) => {
              if (rooms.get(roomId) !== target) return;
              if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
                target.subscribed = true;
                if (disconnected) invalidate(roomId);
                disconnected = false;
              } else {
                target.subscribed = false;
                disconnected = true;
                failed(
                  roomId,
                  new Error(`${options.label} realtime connection ${status.toLowerCase()}`),
                );
              }
            });
          })
          .catch((error: unknown) => {
            if (rooms.get(roomId) === target)
              failed(roomId, error instanceof Error ? error : new Error(String(error)));
          });
      }
      return {
        unsubscribe: () => {
          const existing = rooms.get(roomId);
          if (!existing) return;
          existing.handlers.delete(handler);
          if (existing.handlers.size === 0) {
            const channel = existing.channel;
            rooms.delete(roomId);
            if (channel)
              void channel
                .unsubscribe()
                .then(() => options.getClient())
                .then((client) => client.removeChannel(channel))
                .catch(() => {});
          }
        },
      };
    },
  };
}
