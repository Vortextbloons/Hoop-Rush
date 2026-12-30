import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';

type Transport = 'cdc' | 'broadcast' | 'room-broadcast';

interface TimingStats {
  sampleCount: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  meanMs: number;
}

interface StageReport {
  transport: Transport;
  roomPairs: number;
  samples: number;
  singlePlayerRoundTripMs: TimingStats;
  submitAckMs: TimingStats;
  peerDeliveryMs: TimingStats;
  syncReadMs: TimingStats;
  clientToClientMs: TimingStats;
  clientToClientVsSinglePlayer: {
    p50Multiplier: number;
    p95Multiplier: number;
  };
}

interface HarnessReport {
  generatedAt: string;
  config: {
    supabaseUrl: string;
    transports: Transport[];
    pairMatrix: number[];
    messagesPerPair: number;
    warmupPerPair: number;
    payloadBytes: number;
    eventTimeoutMs: number;
  };
  stages: StageReport[];
  roomIds: string[];
  errors: string[];
}

interface PairSample {
  singlePlayerRoundTripMs: number;
  submitAckMs: number;
  peerDeliveryMs: number;
  syncReadMs: number;
  clientToClientMs: number;
}

function numericEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`invalid ${name}: ${raw}`);
  return parsed;
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] ?? 0;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function stats(samples: readonly number[]): TimingStats {
  const sorted = [...samples].sort((left, right) => left - right);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  return {
    sampleCount: sorted.length,
    minMs: round(sorted[0] ?? 0),
    p50Ms: round(percentile(sorted, 0.5)),
    p95Ms: round(percentile(sorted, 0.95)),
    p99Ms: round(percentile(sorted, 0.99)),
    maxMs: round(sorted[sorted.length - 1] ?? 0),
    meanMs: round(sorted.length > 0 ? total / sorted.length : 0),
  };
}

async function makeClient(url: string, anonKey: string): Promise<SupabaseClient> {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 200 } },
  });
  const { error } = await client.auth.signInAnonymously();
  if (error) throw new Error(`anonymous sign-in failed: ${error.message}`);
  await client.realtime.setAuth();
  return client;
}

async function roomVersions(client: SupabaseClient): Promise<Record<string, string>> {
  const { data, error } = await client.from('fixed_five_server_versions').select('key, value');
  if (error) throw new Error(`cannot read server versions: ${error.message}`);
  const locked = Object.fromEntries((data ?? []).map((row) => [row.key, row.value]));
  return {
    dataVersion: 'data-v1',
    ratingVersion: 'ratings-v7.1',
    positionNormalizationVersion: 'position-v4',
    engineVersion: 'm3-engine-v29',
    bracketVersion: 'bracket-v1',
    scheduleVersion: 'schedule-v1',
    seedDerivationVersion: 'seed-v1',
    classicRollVersion: 'classic-roll-v1',
    profileVersion: 'profile-2010s-v1',
    multiplayerVersion: 'fixed-five-multiplayer-v5',
    autopickVersion: 'fixed-five-autopick-v1',
    ...locked,
  };
}

function subscribeChannel(
  client: SupabaseClient,
  topic: string,
  configure: (channel: RealtimeChannel) => RealtimeChannel,
  timeoutMs: number,
  channelOptions?: Parameters<SupabaseClient['channel']>[1],
): Promise<RealtimeChannel> {
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`realtime subscribe timed out for ${topic}`));
      }
    }, timeoutMs);
    const channel = configure(client.channel(topic, channelOptions)).subscribe((status, error) => {
      if (process.env.DEBUG === '1') {
        console.log(`  realtime ${topic} ${status}${error ? `: ${error.message}` : ''}`);
      }
      if (status === 'SUBSCRIBED') {
        settled = true;
        clearTimeout(timer);
        resolvePromise(channel);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`realtime subscription ${status} for ${topic}`));
      }
    });
  });
}

function waitForDelivery(
  pending: Map<string, { sentAt: number; resolve: (elapsedMs: number) => void }>,
  commandId: string,
  timeoutMs: number,
): Promise<number> {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => {
      pending.delete(commandId);
      reject(new Error(`client B did not receive ${commandId} within ${String(timeoutMs)} ms`));
    }, timeoutMs);
    pending.set(commandId, {
      sentAt: performance.now(),
      resolve: (elapsedMs) => {
        clearTimeout(timer);
        resolvePromise(elapsedMs);
      },
    });
  });
}

async function submitCommand(
  client: SupabaseClient,
  roomId: string,
  commandId: string,
  ready: boolean,
  probe: string | undefined,
): Promise<{ accepted: boolean; rejectionCode: string | null }> {
  const payload = probe === undefined ? { kind: 'ready', ready } : { kind: 'ready', ready, probe };
  const { data, error } = await client.rpc('fixed_five_command_submit', {
    p_room_id: roomId,
    p_command_id: commandId,
    p_expected_revision: null,
    p_actor: 'p1',
    p_payload: payload,
  });
  if (error) throw new Error(`command submit failed: ${error.message}`);
  const result = data as { accepted?: boolean; rejection_code?: string | null } | null;
  return {
    accepted: result?.accepted === true,
    rejectionCode: result?.rejection_code ?? null,
  };
}

async function readCommandsAfter(
  client: SupabaseClient,
  roomId: string,
  afterOrdinal: number,
): Promise<Array<{ command_id: string; ordinal: number }>> {
  const { data, error } = await client.rpc('multiplayer_room_sync', {
    p_mode: 'fixed-five',
    p_room_id: roomId,
    p_after_ordinal: afterOrdinal,
    p_protocol_version: 2,
  });
  if (error) throw new Error(`room sync failed: ${error.message}`);
  const commands = (data as { commands?: unknown } | null)?.commands;
  if (!Array.isArray(commands)) throw new Error('room sync omitted commands');
  return commands as Array<{ command_id: string; ordinal: number }>;
}

async function runPair(
  config: HarnessReport['config'],
  transport: Transport,
  pairIndex: number,
  runId: string,
  onRoomCreated: (roomId: string) => void,
): Promise<{ roomId: string; samples: PairSample[] }> {
  const clientA = await makeClient(config.supabaseUrl, process.env.SUPABASE_ANON_KEY ?? '');
  const clientB = await makeClient(config.supabaseUrl, process.env.SUPABASE_ANON_KEY ?? '');
  const versions = await roomVersions(clientA);

  const created = await clientA.rpc('fixed_five_room_create', {
    p_mode: 'classic-shared-82',
    p_source_mode: 'classic',
    p_variant: 'ratings',
    p_versions: versions,
  });
  if (created.error || !created.data) {
    throw new Error(`room create failed: ${created.error?.message ?? 'no data'}`);
  }
  const { room_id: roomId, code } = created.data as { room_id: string; code: string };
  onRoomCreated(roomId);
  const joined = await clientB.rpc('fixed_five_room_join', { p_code: code });
  if (joined.error) throw new Error(`room join failed: ${joined.error.message}`);

  const pending = new Map<string, { sentAt: number; resolve: (elapsedMs: number) => void }>();
  let channel: RealtimeChannel;
  if (transport === 'cdc') {
    channel = await subscribeChannel(
      clientB,
      `fixed-five-room-${roomId}`,
      (c) =>
        c.on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'fixed_five_room_commands',
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            const commandId = (payload.new as { command_id?: unknown } | undefined)?.command_id;
            if (typeof commandId !== 'string') return;
            const entry = pending.get(commandId);
            if (!entry) return;
            pending.delete(commandId);
            entry.resolve(performance.now() - entry.sentAt);
          },
        ),
      config.eventTimeoutMs,
    );
  } else if (transport === 'room-broadcast') {
    const topic = `fixed-five:${roomId}`;
    channel = await subscribeChannel(
      clientB,
      topic,
      (c) =>
        c.on('broadcast', { event: 'room-changed' }, (payload) => {
          const commandId = (payload.payload as { commandId?: unknown } | undefined)?.commandId;
          if (typeof commandId !== 'string') return;
          const entry = pending.get(commandId);
          if (!entry) return;
          pending.delete(commandId);
          entry.resolve(performance.now() - entry.sentAt);
        }),
      config.eventTimeoutMs,
      { config: { private: true, broadcast: { self: false, ack: false } } },
    );
    await clientA.realtime.setAuth();
  } else {
    channel = await subscribeChannel(
      clientB,
      `profile-fixed-five:${roomId}`,
      (c) =>
        c.on('broadcast', { event: 'latency-ping' }, (payload) => {
          const commandId = (payload.payload as { commandId?: unknown } | undefined)?.commandId;
          if (typeof commandId !== 'string') return;
          const entry = pending.get(commandId);
          if (!entry) return;
          pending.delete(commandId);
          entry.resolve(performance.now() - entry.sentAt);
        }),
      config.eventTimeoutMs,
    );
    await clientA.realtime.setAuth();
  }
  const sender =
    transport === 'broadcast'
      ? await subscribeChannel(
          clientA,
          `profile-fixed-five:${roomId}`,
          (c) => c,
          config.eventTimeoutMs,
        )
      : transport === 'room-broadcast'
        ? await subscribeChannel(
            clientA,
            `fixed-five:${roomId}`,
            (c) => c,
            config.eventTimeoutMs,
            { config: { private: true, broadcast: { self: false, ack: false } } },
          )
        : null;

  const probe = config.payloadBytes > 0 ? 'x'.repeat(config.payloadBytes) : undefined;
  const totalMessages = config.warmupPerPair + config.messagesPerPair;
  let aOrdinal = -1;
  let bOrdinal = -1;
  const samples: PairSample[] = [];

  try {
    for (let i = 0; i < totalMessages; i += 1) {
      const commandId = `lat-${runId}-${pairIndex}-${String(i)}-${randomUUID().slice(0, 8)}`;
      const delivery = waitForDelivery(pending, commandId, config.eventTimeoutMs);
      let submitAckMs = 0;
      let syncReadMs = 0;

      if (transport === 'cdc') {
        const sentAt = performance.now();
        const submitted = await submitCommand(clientA, roomId, commandId, i % 2 === 0, probe);
        submitAckMs = performance.now() - sentAt;
        if (!submitted.accepted) {
          pending.delete(commandId);
          throw new Error(`command rejected (${submitted.rejectionCode ?? 'unknown'})`);
        }
      } else if (transport === 'room-broadcast') {
        if (!sender) throw new Error('room-broadcast sender channel missing');
        const sentAt = performance.now();
        const submitted = await submitCommand(clientA, roomId, commandId, i % 2 === 0, probe);
        submitAckMs = performance.now() - sentAt;
        if (!submitted.accepted) {
          pending.delete(commandId);
          throw new Error(`command rejected (${submitted.rejectionCode ?? 'unknown'})`);
        }
        void sender.send({
          type: 'broadcast',
          event: 'room-changed',
          payload: { commandId, probe },
        });
      } else {
        if (!sender) throw new Error('broadcast sender channel missing');
        const sentAt = performance.now();
        void sender.send({
          type: 'broadcast',
          event: 'latency-ping',
          payload: { commandId, probe },
        });
        submitAckMs = performance.now() - sentAt;
      }

      const peerDeliveryMs = await delivery;
      let clientToClientMs = peerDeliveryMs;

      if (transport === 'cdc' || transport === 'room-broadcast') {
        const syncStart = performance.now();
        const commands = await readCommandsAfter(clientB, roomId, bOrdinal);
        syncReadMs = performance.now() - syncStart;
        const synced = commands.find((command) => command.command_id === commandId);
        if (!synced) throw new Error(`client B sync missing command ${commandId}`);
        bOrdinal = Math.max(bOrdinal, synced.ordinal);
        clientToClientMs = peerDeliveryMs + syncReadMs;
      }

      const baselineStart = performance.now();
      const baselineId = `lat-base-${runId}-${pairIndex}-${String(i)}-${randomUUID().slice(0, 8)}`;
      const baselineSubmit = await submitCommand(clientA, roomId, baselineId, i % 2 === 0, probe);
      if (!baselineSubmit.accepted) {
        throw new Error(`baseline command rejected (${baselineSubmit.rejectionCode ?? 'unknown'})`);
      }
      const baselineCommands = await readCommandsAfter(clientA, roomId, aOrdinal);
      const baselineSynced = baselineCommands.find((command) => command.command_id === baselineId);
      if (!baselineSynced) throw new Error('single-player baseline sync missing its command');
      aOrdinal = Math.max(aOrdinal, baselineSynced.ordinal);
      const singlePlayerRoundTripMs = performance.now() - baselineStart;

      if (i >= config.warmupPerPair) {
        samples.push({
          singlePlayerRoundTripMs,
          submitAckMs,
          peerDeliveryMs,
          syncReadMs,
          clientToClientMs,
        });
      }
    }
  } finally {
    await channel.unsubscribe().catch(() => {});
    if (sender) await sender.unsubscribe().catch(() => {});
    await clientA.removeAllChannels().catch(() => {});
    await clientB.removeAllChannels().catch(() => {});
  }

  return { roomId, samples };
}

async function cleanupRooms(roomIds: readonly string[]): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || roomIds.length === 0) return;
  try {
    const sql = new Bun.SQL(databaseUrl);
    for (const roomId of roomIds) {
      await sql`delete from public.fixed_five_rooms where id = ${roomId}`;
    }
    await sql.end();
  } catch (error) {
    console.error(
      `room cleanup skipped: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function cell(statsValue: TimingStats): string {
  return `${statsValue.p50Ms} / ${statsValue.p95Ms}`;
}

function markdownReport(report: HarnessReport): string {
  const lines = [
    '# Hoop Rush client-to-client latency',
    '',
    `Run: ${report.generatedAt} · Supabase: ${report.config.supabaseUrl}`,
    `Messages per room pair: ${report.config.messagesPerPair} (plus ${report.config.warmupPerPair} warmup) · payload padding: ${report.config.payloadBytes} bytes`,
    '',
    'Two real client-to-client paths are measured with independent anonymous sessions and',
    'WebSocket connections: `cdc` (command submit → `postgres_changes` on `fixed_five_room_commands` →',
    '`multiplayer_room_sync`, used by room state) and `broadcast` (private `profile-fixed-five:<roomId>`',
    'channel, used by presence/profile updates). Single-player baseline is one client submitting',
    'and syncing its own command with no peer notification.',
    '',
    'Same-host Docker measurement: internet RTT between real players is not included.',
    '',
    '| Path | Room pairs | Samples | Single-player p50 / p95 (ms) | Send p50 (ms) | Peer delivery p50 / p95 (ms) | Peer sync p50 (ms) | Client-to-client p50 / p95 / p99 (ms) | Ratio p50 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const stage of report.stages) {
    const s = stage.singlePlayerRoundTripMs;
    const a = stage.submitAckMs;
    const r = stage.peerDeliveryMs;
    const y = stage.syncReadMs;
    const c = stage.clientToClientMs;
    lines.push(
      `| ${stage.transport} | ${stage.roomPairs} | ${stage.samples} | ${cell(s)} | ${a.p50Ms} | ${cell(r)} | ${stage.transport === 'broadcast' ? '—' : y.p50Ms} | ${c.p50Ms} / ${c.p95Ms} / ${c.p99Ms} | ${stage.clientToClientVsSinglePlayer.p50Multiplier}x |`,
    );
  }
  lines.push('', `Errors: ${report.errors.length === 0 ? 'none' : report.errors.join('; ')}`, '');
  return lines.join('\n');
}

async function main(): Promise<void> {
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!anonKey) throw new Error('SUPABASE_ANON_KEY is required');
  const pairMatrix = (process.env.PAIR_MATRIX ?? '1,4,8')
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
  if (pairMatrix.length === 0) throw new Error('PAIR_MATRIX must contain positive integers');
  const transports: Transport[] = (process.env.TRANSPORTS ?? 'cdc,broadcast')
    .split(',')
    .map((part) => part.trim())
    .filter(
      (part): part is Transport =>
        part === 'cdc' || part === 'broadcast' || part === 'room-broadcast',
    );
  if (transports.length === 0) throw new Error('TRANSPORTS must include cdc and/or broadcast');

  const config: HarnessReport['config'] = {
    supabaseUrl: process.env.SUPABASE_URL ?? 'http://supabase_kong_Hoop_Rush:8000',
    transports,
    pairMatrix,
    messagesPerPair: numericEnv('MESSAGES_PER_PAIR', 20),
    warmupPerPair: numericEnv('WARMUP_PER_PAIR', 3),
    payloadBytes: numericEnv('PAYLOAD_BYTES', 0),
    eventTimeoutMs: numericEnv('EVENT_TIMEOUT_MS', 8000),
  };
  const resultsDir = resolve(process.env.RESULTS_DIR ?? 'results');
  mkdirSync(resultsDir, { recursive: true });

  const runId = randomUUID().slice(0, 8);
  const report: HarnessReport = {
    generatedAt: new Date().toISOString(),
    config,
    stages: [],
    roomIds: [],
    errors: [],
  };

  try {
    for (const transport of config.transports) {
      for (const roomPairs of config.pairMatrix) {
        const started = performance.now();
        console.log(
          `stage: ${transport}, ${roomPairs} concurrent room pair(s), ${config.messagesPerPair} messages each`,
        );
        const results = await Promise.all(
          Array.from({ length: roomPairs }, (_, pairIndex) =>
            runPair(config, transport, pairIndex, runId, (roomId) => report.roomIds.push(roomId)),
          ),
        );
        const all = results.flatMap((result) => result.samples);
        const single = stats(all.map((sample) => sample.singlePlayerRoundTripMs));
        const submit = stats(all.map((sample) => sample.submitAckMs));
        const peer = stats(all.map((sample) => sample.peerDeliveryMs));
        const sync = stats(all.map((sample) => sample.syncReadMs));
        const endToEnd = stats(all.map((sample) => sample.clientToClientMs));
        const stage: StageReport = {
          transport,
          roomPairs,
          samples: all.length,
          singlePlayerRoundTripMs: single,
          submitAckMs: submit,
          peerDeliveryMs: peer,
          syncReadMs: sync,
          clientToClientMs: endToEnd,
          clientToClientVsSinglePlayer: {
            p50Multiplier: single.p50Ms > 0 ? round(endToEnd.p50Ms / single.p50Ms) : 0,
            p95Multiplier: single.p95Ms > 0 ? round(endToEnd.p95Ms / single.p95Ms) : 0,
          },
        };
        report.stages.push(stage);
        console.log(
          `  p50 client-to-client ${endToEnd.p50Ms} ms · p95 ${endToEnd.p95Ms} ms · single-player p50 ${single.p50Ms} ms · ${Math.round(performance.now() - started)} ms wall`,
        );
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.errors.push(message);
    console.error(`harness error: ${message}`);
  } finally {
    await cleanupRooms(report.roomIds);
  }

  const markdown = markdownReport(report);
  writeFileSync(resolve(resultsDir, 'latest.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  writeFileSync(resolve(resultsDir, 'latest.md'), markdown, 'utf8');
  console.log(markdown);
  if (report.errors.length > 0) process.exitCode = 1;
}

await main();
