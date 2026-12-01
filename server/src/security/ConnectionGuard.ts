import type { IncomingMessage } from "node:http";

export interface ConnectionGuardOptions {
  /** Max BattleRoom join attempts per IP within joinWindowMs. Default 12. */
  maxJoinsPerWindow?: number;
  /** Sliding window for join attempts (ms). Default 60_000. */
  joinWindowMs?: number;
  /** Max simultaneous BattleRoom connections per IP. Default 4. */
  maxConcurrentPerIp?: number;
  /** Max HTTP /frontier requests per IP within httpWindowMs. Default 60. */
  maxFrontierRequestsPerWindow?: number;
  /** Sliding window for /frontier requests (ms). Default 60_000. */
  httpWindowMs?: number;
  /** Trust X-Forwarded-For when the direct socket is loopback (Caddy proxy). Default true. */
  trustLoopbackProxy?: boolean;
  /** Clock override for deterministic unit tests. */
  now?: () => number;
}

export type JoinCheckResult =
  | { ok: true }
  | { ok: false; reason: "rate" | "concurrent" };

/** Shape shared by Colyseus AuthContext and plain Node HTTP requests. */
export interface IpSource {
  ip?: string | string[];
  headers?: Headers | Record<string, string | string[] | undefined>;
  req?: Partial<IncomingMessage>;
  socket?: { remoteAddress?: string };
}

function normalizeIp(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("::ffff:")) return trimmed.slice(7);
  return trimmed;
}

function isLoopback(ip: string): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip === "localhost";
}

function readHeader(
  headers: Headers | Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name);
  }
  const rec = headers as Record<string, string | string[] | undefined>;
  const val = rec[name] ?? rec[name.toLowerCase()];
  if (Array.isArray(val)) return val.join(", ");
  return typeof val === "string" ? val : null;
}

/**
 * Extract the real client IP safely for direct connections and Caddy loopback
 * reverse proxies (deploy/Caddyfile). When proxied over loopback, uses the
 * rightmost X-Forwarded-For hop (the one Caddy itself appended) so spoofed
 * client-supplied left-hand entries cannot bypass rate limits.
 */
export function extractClientIp(source: IpSource | undefined, trustLoopbackProxy = true): string {
  const socketIp = source?.req?.socket?.remoteAddress ?? source?.socket?.remoteAddress;
  const contextIp = Array.isArray(source?.ip) ? source.ip[source.ip.length - 1] : source?.ip;
  const direct = normalizeIp(socketIp ?? contextIp ?? "unknown");

  if (!trustLoopbackProxy || !isLoopback(direct)) return direct;

  const forwarded =
    readHeader(source?.headers, "x-forwarded-for") ??
    readHeader(source?.req?.headers, "x-forwarded-for");
  if (!forwarded) return direct;

  const hops = forwarded
    .split(",")
    .map((part) => normalizeIp(part))
    .filter((part) => part.length > 0);
  return hops.length > 0 ? hops[hops.length - 1] : direct;
}

/**
 * Invisible server-side anti-spam guard: per-IP join rate limiting, concurrent
 * connection cap, and /frontier HTTP throttling — zero friction for normal
 * players and households, loud protection against scripted floods.
 */
export class ConnectionGuard {
  readonly maxJoinsPerWindow: number;
  readonly joinWindowMs: number;
  readonly maxConcurrentPerIp: number;
  readonly maxFrontierRequestsPerWindow: number;
  readonly httpWindowMs: number;
  readonly trustLoopbackProxy: boolean;
  private readonly now: () => number;

  private readonly joinHits = new Map<string, number[]>();
  private readonly frontierHits = new Map<string, number[]>();
  private readonly activeByIp = new Map<string, Set<string>>();
  private readonly ipBySession = new Map<string, string>();

  constructor(options: ConnectionGuardOptions = {}) {
    this.maxJoinsPerWindow = options.maxJoinsPerWindow ?? 12;
    this.joinWindowMs = options.joinWindowMs ?? 60_000;
    this.maxConcurrentPerIp = options.maxConcurrentPerIp ?? 4;
    this.maxFrontierRequestsPerWindow = options.maxFrontierRequestsPerWindow ?? 60;
    this.httpWindowMs = options.httpWindowMs ?? 60_000;
    this.trustLoopbackProxy = options.trustLoopbackProxy ?? true;
    this.now = options.now ?? (() => Date.now());
  }

  resolveIp(source: IpSource | undefined): string {
    return extractClientIp(source, this.trustLoopbackProxy);
  }

  /** Validate rate and concurrency limits for a new BattleRoom join, reserving
   *  the concurrent slot on success. Call releaseSession() if join fails or on leave. */
  checkAndTrackJoin(ip: string, sessionId: string): JoinCheckResult {
    const t = this.now();
    const hits = this.pruneWindow(this.joinHits, ip, t, this.joinWindowMs);
    if (hits.length >= this.maxJoinsPerWindow) {
      return { ok: false, reason: "rate" };
    }

    const active = this.activeByIp.get(ip);
    const alreadyTracked = active?.has(sessionId) ?? false;
    if (!alreadyTracked && (active?.size ?? 0) >= this.maxConcurrentPerIp) {
      return { ok: false, reason: "concurrent" };
    }

    hits.push(t);
    this.joinHits.set(ip, hits);
    this.trackSession(ip, sessionId);
    return { ok: true };
  }

  /** Re-associate an existing session (e.g. Colyseus reconnection reclaim)
   *  without burning a fresh rate-limit hit. */
  trackSession(ip: string, sessionId: string): void {
    const prevIp = this.ipBySession.get(sessionId);
    if (prevIp && prevIp !== ip) this.releaseSession(sessionId);
    let set = this.activeByIp.get(ip);
    if (!set) {
      set = new Set();
      this.activeByIp.set(ip, set);
    }
    set.add(sessionId);
    this.ipBySession.set(sessionId, ip);
  }

  releaseSession(sessionId: string): void {
    const ip = this.ipBySession.get(sessionId);
    if (!ip) return;
    this.ipBySession.delete(sessionId);
    const set = this.activeByIp.get(ip);
    if (!set) return;
    set.delete(sessionId);
    if (set.size === 0) this.activeByIp.delete(ip);
  }

  allowFrontierRequest(ip: string): boolean {
    const t = this.now();
    const hits = this.pruneWindow(this.frontierHits, ip, t, this.httpWindowMs);
    if (hits.length >= this.maxFrontierRequestsPerWindow) return false;
    hits.push(t);
    this.frontierHits.set(ip, hits);
    return true;
  }

  activeCount(ip: string): number {
    return this.activeByIp.get(ip)?.size ?? 0;
  }

  reset(): void {
    this.joinHits.clear();
    this.frontierHits.clear();
    this.activeByIp.clear();
    this.ipBySession.clear();
  }

  private pruneWindow(
    buckets: Map<string, number[]>,
    ip: string,
    nowMs: number,
    windowMs: number,
  ): number[] {
    const cutoff = nowMs - windowMs;
    const prev = buckets.get(ip);
    if (!prev) return [];
    const kept = prev.filter((ts) => ts > cutoff);
    if (kept.length === 0) buckets.delete(ip);
    else buckets.set(ip, kept);
    return kept;
  }
}
