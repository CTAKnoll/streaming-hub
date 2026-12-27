import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {z} from 'zod';
import {
  batchEnvelope, bridgeHello, launchClaim, MAX_FRAME_BYTES, PROTOCOL_VERSION, wireEvent,
  type EventAck, type RecordingPermission, type ValidBatch,
} from '../../domain/observation';

const credential = z.strictObject({sourceId: z.uuid(), secret: z.string().regex(/^[A-Za-z0-9_-]{43}$/)});
const seal: unique symbol = Symbol('authenticated bridge source');
export type VerifiedSource = Readonly<{sourceId: string; [seal]: true}>;
type Claim = z.infer<typeof launchClaim>;
export interface BridgeApplication {
  isAuthorized(sourceId: string): boolean;
  permission(source: VerifiedSource): RecordingPermission;
  claim(source: VerifiedSource, request: Claim): {target: string} | null;
  accept(source: VerifiedSource, batch: ValidBatch): Promise<readonly EventAck[]>;
}
const verifier = (secret: string) => createHash('sha256').update(secret).digest();
const NO_MATCH = verifier('invalid');

/** Local operator provisioning. Store only verifiers here; no URL credentials or socket recovery. */
export class LocalCredentials {
  private readonly entries = new Map<string, Buffer>();
  provision(sourceId: string): string {
    z.uuid().parse(sourceId);
    const secret = randomBytes(32).toString('base64url');
    this.entries.set(sourceId, verifier(secret));
    return secret;
  }
  revoke(sourceId: string): void { this.entries.delete(sourceId); }
  authenticate(input: unknown): VerifiedSource | null {
    const parsed = credential.safeParse(input);
    if (!parsed.success) return null;
    const {sourceId, secret} = parsed.data;
    const stored = this.entries.get(sourceId);
    if (!timingSafeEqual(verifier(secret), stored ?? NO_MATCH) || !stored) return null;
    return Object.freeze({sourceId, [seal]: true as const});
  }
}

const extensionOrigin = /^(?:chrome-extension):\/\/[a-p]{32}$/;
const unavailable = {ok: false, code: 'UNAVAILABLE'} as const;
const invalid = {ok: false, code: 'INVALID_INPUT'} as const;
const denied = {ok: false, code: 'UNAUTHORIZED'} as const;
type Reply = (value: unknown) => void;

export async function startBridge(options: {
  host?: string; port?: number; origin: string; credentials: LocalCredentials; app: BridgeApplication;
}) {
  const host = options.host ?? '127.0.0.1';
  if (host !== '127.0.0.1' || !extensionOrigin.test(options.origin)) throw new Error('Invalid local bridge settings');
  const http = createServer((_request, response) => response.writeHead(404).end());
  http.maxConnections = 32;
  const io = new Server(http, {
    transports: ['websocket'], maxHttpBufferSize: MAX_FRAME_BYTES,
    connectTimeout: 3000, perMessageDeflate: false, serveClient: false,
    allowRequest: (request, next) => next(null, request.headers.origin === options.origin),
  });
  const sources = new WeakMap<object, VerifiedSource>();
  let failed = 0, failedSince = 0;
  io.use((socket, next) => {
    const now = Date.now();
    if (now - failedSince >= 30_000) { failed = 0; failedSince = now; }
    if (failed >= 24) return next(new Error('UNAVAILABLE'));
    const source = options.credentials.authenticate(socket.handshake.auth);
    if (!source || !options.app.isAuthorized(source.sourceId)) {
      failed++;
      return next(new Error('UNAUTHORIZED'));
    }
    sources.set(socket, source);
    next();
  });
  io.on('connection', socket => {
    let hello = false;
    let active = false;
    let calls = 0, windowStart = 0;
    const initialize = setTimeout(() => { if (!hello) socket.disconnect(true); }, 3000);
    socket.on('disconnect', () => clearTimeout(initialize));
    const run = (ack: unknown, requiresHello: boolean, task: (source: VerifiedSource, reply: Reply) => void | Promise<void>) => {
      if (typeof ack !== 'function') return;
      const reply = ack as Reply;
      const now = Date.now();
      if (now - windowStart >= 1000) { calls = 0; windowStart = now; }
      if (++calls > 20 || active) { reply(unavailable); return; }
      const source = sources.get(socket);
      const current = options.credentials.authenticate(socket.handshake.auth);
      if (!source || !current || current.sourceId !== source.sourceId || !options.app.isAuthorized(source.sourceId)) {
        reply(denied); socket.disconnect(true); return;
      }
      if (requiresHello && !hello) { reply(denied); return; }
      active = true;
      void Promise.resolve().then(() => task(source, reply)).catch(() => reply(unavailable)).finally(() => { active = false; });
    };
    socket.on('bridge:hello', (input: unknown, ack: unknown) => run(ack, false, (source, reply) => {
      if (!bridgeHello.safeParse(input).success) { reply(invalid); return; }
      hello = true;
      clearTimeout(initialize);
      reply({ok: true, protocolVersion: PROTOCOL_VERSION, recording: options.app.permission(source)});
    }));
    socket.on('bridge:claimLaunch', (input: unknown, ack: unknown) => run(ack, true, (source, reply) => {
      const claim = launchClaim.safeParse(input);
      if (!claim.success) { reply(invalid); return; }
      const result = options.app.claim(source, claim.data);
      reply(result ? {ok: true, ...result} : denied);
    }));
    socket.on('bridge:events', (input: unknown, ack: unknown) => run(ack, true, async (source, reply) => {
      const envelope = batchEnvelope.safeParse(input);
      if (!envelope.success || Buffer.byteLength(JSON.stringify(input)) > MAX_FRAME_BYTES) { reply(invalid); return; }
      const {recordingRevision, events} = envelope.data;
      const indexed = events.map(event => wireEvent.safeParse(event));
      const good = indexed.flatMap(item => item.success ? [item.data] : []);
      const results = good.length ? await options.app.accept(source, {recordingRevision, events: good}) : [];
      if (results.length !== good.length) { reply(unavailable); return; }
      let offset = 0;
      reply({results: indexed.map((item, i) => {
        if (item.success) return results[offset++];
        const candidate = events[i];
        const parsed = z.object({eventId: z.uuid()}).safeParse(candidate);
        return {eventId: parsed.success ? parsed.data.eventId : null, result: 'rejected-permanent', code: 'INVALID_INPUT'};
      })});
    }));
  });
  await new Promise<void>((resolve, reject) => {
    http.once('error', () => reject(new Error('Local bridge port unavailable')));
    http.listen(options.port ?? 45435, host, resolve);
  }).catch(async error => { await io.close(); throw error; });
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Local bridge address unavailable');
  return {
    port: address.port,
    publishRecording() {
      for (const socket of io.sockets.sockets.values()) {
        const source = sources.get(socket);
        if (source && options.credentials.authenticate(socket.handshake.auth) && options.app.isAuthorized(source.sourceId)) {
          socket.emit('bridge:recording', options.app.permission(source));
        } else socket.disconnect(true);
      }
    },
    async close() { await io.close(); },
  };
}
