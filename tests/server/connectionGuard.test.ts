import { describe, expect, it } from "vitest";
import { ConnectionGuard, extractClientIp } from "../../server/src/security/ConnectionGuard";

describe("ConnectionGuard", () => {
  it("extracts client IPs safely across direct sockets and Caddy loopback proxies", () => {
    expect(extractClientIp({ socket: { remoteAddress: "203.0.113.10" } })).toBe("203.0.113.10");
    expect(extractClientIp({ socket: { remoteAddress: "::ffff:198.51.100.7" } })).toBe("198.51.100.7");

    // Behind Caddy on localhost: rightmost X-Forwarded-For hop wins so a spoofed
    // left-hand client header cannot bypass per-IP limits.
    expect(
      extractClientIp({
        socket: { remoteAddress: "::ffff:127.0.0.1" },
        headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.42" },
      }),
    ).toBe("203.0.113.42");

    // Supports Web Fetch Headers (Colyseus AuthContext.headers).
    const fetchHeaders = new Headers({ "x-forwarded-for": "198.51.100.99" });
    expect(extractClientIp({ ip: "::1", headers: fetchHeaders })).toBe("198.51.100.99");

    // Non-loopback direct peers cannot spoof X-Forwarded-For.
    expect(
      extractClientIp({
        socket: { remoteAddress: "203.0.113.10" },
        headers: { "x-forwarded-for": "9.9.9.9" },
      }),
    ).toBe("203.0.113.10");

    // Local dev without proxy stays loopback.
    expect(extractClientIp({ socket: { remoteAddress: "127.0.0.1" } })).toBe("127.0.0.1");
  });

  it("enforces concurrent socket caps and frees slots on disconnect", () => {
    let now = 1_000;
    const guard = new ConnectionGuard({
      maxConcurrentPerIp: 2,
      maxJoinsPerWindow: 10,
      now: () => now,
    });

    expect(guard.checkAndTrackJoin("10.0.0.1", "s1")).toEqual({ ok: true });
    expect(guard.checkAndTrackJoin("10.0.0.1", "s2")).toEqual({ ok: true });
    expect(guard.checkAndTrackJoin("10.0.0.1", "s3")).toEqual({ ok: false, reason: "concurrent" });
    // Another IP is completely unaffected.
    expect(guard.checkAndTrackJoin("10.0.0.2", "s4")).toEqual({ ok: true });

    guard.releaseSession("s1");
    expect(guard.activeCount("10.0.0.1")).toBe(1);
    expect(guard.checkAndTrackJoin("10.0.0.1", "s3")).toEqual({ ok: true });
  });

  it("enforces sliding-window join rate limits and recovers once the window passes", () => {
    let now = 10_000;
    const guard = new ConnectionGuard({
      maxJoinsPerWindow: 3,
      joinWindowMs: 60_000,
      maxConcurrentPerIp: 10,
      now: () => now,
    });

    for (let i = 0; i < 3; i++) {
      expect(guard.checkAndTrackJoin("10.0.0.5", `s${i}`)).toEqual({ ok: true });
      guard.releaseSession(`s${i}`);
    }
    expect(guard.checkAndTrackJoin("10.0.0.5", "s3")).toEqual({ ok: false, reason: "rate" });

    // Still blocked 59s later; allowed once the 60s window expires.
    now += 59_000;
    expect(guard.checkAndTrackJoin("10.0.0.5", "s3")).toEqual({ ok: false, reason: "rate" });
    now += 1_001;
    expect(guard.checkAndTrackJoin("10.0.0.5", "s3")).toEqual({ ok: true });
  });

  it("re-tracks reconnected sessions without burning a fresh join rate hit", () => {
    let now = 1_000;
    const guard = new ConnectionGuard({
      maxJoinsPerWindow: 1,
      maxConcurrentPerIp: 1,
      now: () => now,
    });

    expect(guard.checkAndTrackJoin("10.0.0.9", "s1")).toEqual({ ok: true });
    guard.releaseSession("s1");
    expect(guard.activeCount("10.0.0.9")).toBe(0);

    // Reconnection reclaims the active slot without hitting checkAndTrackJoin.
    guard.trackSession("10.0.0.9", "s1");
    expect(guard.activeCount("10.0.0.9")).toBe(1);
    expect(guard.checkAndTrackJoin("10.0.0.9", "s2")).toEqual({ ok: false, reason: "rate" });
  });

  it("throttles excessive /frontier HTTP polling per IP", () => {
    let now = 5_000;
    const guard = new ConnectionGuard({
      maxFrontierRequestsPerWindow: 2,
      httpWindowMs: 10_000,
      now: () => now,
    });

    expect(guard.allowFrontierRequest("203.0.113.1")).toBe(true);
    expect(guard.allowFrontierRequest("203.0.113.1")).toBe(true);
    expect(guard.allowFrontierRequest("203.0.113.1")).toBe(false);
    expect(guard.allowFrontierRequest("203.0.113.2")).toBe(true);

    now += 10_001;
    expect(guard.allowFrontierRequest("203.0.113.1")).toBe(true);
  });
});
