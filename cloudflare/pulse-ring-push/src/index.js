import { DurableObject } from "cloudflare:workers";
import {
  buildCorsHeaders,
  createVapidAuthHeader,
  decodeAddressToHash160,
  encryptWebPushPayload,
  isAllowedOrigin,
  parseRingTx,
  validateSubscription,
} from "./lib.js";

const POLL_INTERVAL_MS = 5_000;
const SUBSCRIPTION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_SUBS_PER_HASH160 = 5;
const SEEN_TX_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_NEW_TXS_PER_TICK = 20;
const FETCH_TIMEOUT_MS = 4_000;
const IP_RATE_LIMIT_MAX = 20;
const IP_RATE_LIMIT_WINDOW_MS = 60_000;
const TEST_RATE_LIMIT_MAX = 5;
const TEST_RATE_LIMIT_WINDOW_MS = 60_000;

function jsonResponse(body, status, corsHeaders) {
  const headers = new Headers(corsHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

export class RingWatcher extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ipHits = new Map();
    this.testHits = new Map();

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS subscriptions (
          endpoint TEXT PRIMARY KEY,
          hash160 TEXT NOT NULL,
          p256dh TEXT NOT NULL,
          auth TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_subscriptions_hash160 ON subscriptions(hash160);
        CREATE INDEX IF NOT EXISTS idx_subscriptions_expires ON subscriptions(expires_at);
        CREATE TABLE IF NOT EXISTS seen_txids (
          txid TEXT PRIMARY KEY,
          seen_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_seen_txids_at ON seen_txids(seen_at);
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
    });
  }

  _checkRateLimit(map, key, maxHits, windowMs, now) {
    const cutoff = now - windowMs;
    const prev = map.get(key) || [];
    const kept = prev.filter((t) => t > cutoff);
    if (kept.length >= maxHits) {
      map.set(key, kept);
      return false;
    }
    kept.push(now);
    map.set(key, kept);
    // Opportunistic cleanup so map stays bounded
    if (map.size > 500) {
      for (const [k, list] of map.entries()) {
        if (list.length === 0 || list[list.length - 1] <= cutoff) map.delete(k);
      }
    }
    return true;
  }

  _countActive(now) {
    const row = this.ctx.storage.sql
      .exec("SELECT COUNT(*) AS count FROM subscriptions WHERE expires_at > ?", now)
      .one();
    return Number(row.count || 0);
  }

  _pruneExpired(now) {
    this.ctx.storage.sql.exec("DELETE FROM subscriptions WHERE expires_at <= ?", now);
  }

  async _sendWebPush(sub, payloadObj, topic = "pulse-ring") {
    const body = await encryptWebPushPayload({
      payload: JSON.stringify(payloadObj),
      p256dh: sub.p256dh,
      auth: sub.auth,
    });
    const authorization = await createVapidAuthHeader({
      endpoint: sub.endpoint,
      subject: this.env.VAPID_SUBJECT || "mailto:admin@pulsemobile.app",
      publicKey: this.env.VAPID_PUBLIC_KEY,
      privateJwk: this.env.VAPID_PRIVATE_JWK,
    });

    const resp = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        TTL: "60",
        Urgency: "high",
        Topic: topic,
        Authorization: authorization,
      },
      body,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    // Drain body so runtime frees connection cleanly
    await resp.arrayBuffer().catch(() => {});

    if (resp.status === 404 || resp.status === 410) {
      this.ctx.storage.sql.exec("DELETE FROM subscriptions WHERE endpoint = ?", sub.endpoint);
      if (this._countActive(Date.now()) === 0) {
        await this.ctx.storage.deleteAlarm();
        this.ctx.storage.sql.exec("DELETE FROM seen_txids");
      this.ctx.storage.sql.exec("DELETE FROM meta WHERE key = 'seeded'");
      }
    }
    return resp.status;
  }

  async getHealth() {
    const now = Date.now();
    this._pruneExpired(now);
    const activeSubscribers = this._countActive(now);
    return {
      ok: true,
      service: "pulse-ring-push",
      activeSubscribers,
    };
  }

  async subscribe({ address, subscription, clientIp }) {
    const now = Date.now();
    if (!this._checkRateLimit(this.ipHits, clientIp || "unknown", IP_RATE_LIMIT_MAX, IP_RATE_LIMIT_WINDOW_MS, now)) {
      return { status: 429, body: { ok: false, error: "Rate limit exceeded" } };
    }

    const hash160 = await decodeAddressToHash160(address);
    if (!hash160) {
      return { status: 400, body: { ok: false, error: "Invalid Elektron address (expected 1... or be1q...)" } };
    }

    const validated = validateSubscription(subscription);
    if (!validated.ok) {
      return { status: 400, body: { ok: false, error: validated.error } };
    }

    const expiresAt = now + SUBSCRIPTION_TTL_MS;
    this.ctx.storage.sql.exec(
      `INSERT INTO subscriptions (endpoint, hash160, p256dh, auth, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         hash160 = excluded.hash160,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         created_at = excluded.created_at,
         expires_at = excluded.expires_at`,
      validated.endpoint,
      hash160,
      validated.p256dh,
      validated.auth,
      now,
      expiresAt
    );

    // Enforce cap of 5 subscriptions per hash160 (evict oldest)
    const rows = this.ctx.storage.sql
      .exec(
        "SELECT endpoint FROM subscriptions WHERE hash160 = ? ORDER BY created_at DESC",
        hash160
      )
      .toArray();
    if (rows.length > MAX_SUBS_PER_HASH160) {
      for (const extra of rows.slice(MAX_SUBS_PER_HASH160)) {
        this.ctx.storage.sql.exec("DELETE FROM subscriptions WHERE endpoint = ?", extra.endpoint);
      }
    }

    const existingAlarm = await this.ctx.storage.getAlarm();
    if (existingAlarm === null) {
      await this.ctx.storage.setAlarm(now + POLL_INTERVAL_MS);
    }

    return {
      status: 200,
      body: { ok: true, hash160, expiresAt },
    };
  }

  async unsubscribe({ endpoint, clientIp }) {
    const now = Date.now();
    if (!this._checkRateLimit(this.ipHits, clientIp || "unknown", IP_RATE_LIMIT_MAX, IP_RATE_LIMIT_WINDOW_MS, now)) {
      return { status: 429, body: { ok: false, error: "Rate limit exceeded" } };
    }
    if (typeof endpoint !== "string" || endpoint.length === 0) {
      return { status: 400, body: { ok: false, error: "Missing endpoint" } };
    }

    const before = this._countActive(now);
    this.ctx.storage.sql.exec("DELETE FROM subscriptions WHERE endpoint = ?", endpoint);
    this._pruneExpired(now);
    const remaining = this._countActive(now);

    if (remaining === 0) {
      await this.ctx.storage.deleteAlarm();
      this.ctx.storage.sql.exec("DELETE FROM seen_txids");
      this.ctx.storage.sql.exec("DELETE FROM meta WHERE key = 'seeded'");
    }

    return {
      status: 200,
      body: { ok: true, removed: before > remaining, activeSubscribers: remaining },
    };
  }

  async testPush({ endpoint, clientIp }) {
    const now = Date.now();
    if (!this._checkRateLimit(this.ipHits, clientIp || "unknown", IP_RATE_LIMIT_MAX, IP_RATE_LIMIT_WINDOW_MS, now)) {
      return { status: 429, body: { ok: false, error: "Rate limit exceeded" } };
    }
    if (typeof endpoint !== "string" || endpoint.length === 0) {
      return { status: 400, body: { ok: false, error: "Missing endpoint" } };
    }
    if (!this._checkRateLimit(this.testHits, endpoint, TEST_RATE_LIMIT_MAX, TEST_RATE_LIMIT_WINDOW_MS, now)) {
      return { status: 429, body: { ok: false, error: "Too many test pushes for this subscription" } };
    }

    const rows = this.ctx.storage.sql
      .exec(
        "SELECT endpoint, p256dh, auth FROM subscriptions WHERE endpoint = ? AND expires_at > ?",
        endpoint,
        now
      )
      .toArray();
    if (rows.length === 0) {
      return { status: 404, body: { ok: false, error: "Subscription not found or expired" } };
    }

    try {
      const pushStatus = await this._sendWebPush(rows[0], { t: "test" }, "pulse-test");
      const ok = pushStatus >= 200 && pushStatus < 300;
      return {
        status: ok ? 200 : 502,
        body: { ok, pushStatus },
      };
    } catch (err) {
      return {
        status: 502,
        body: { ok: false, error: err instanceof Error ? err.message : "Push delivery failed" },
      };
    }
  }

  async alarm() {
    const now = Date.now();
    this._pruneExpired(now);
    const active = this._countActive(now);
    if (active === 0) {
      this.ctx.storage.sql.exec("DELETE FROM seen_txids");
      this.ctx.storage.sql.exec("DELETE FROM meta WHERE key = 'seeded'");
      return; // Do NOT reschedule — DO idles at 0 requests/day
    }

    // Schedule next tick first so transient API errors never stop the watcher
    await this.ctx.storage.setAlarm(Date.now() + POLL_INTERVAL_MS);

    // Prune old seen txids (>30 min)
    this.ctx.storage.sql.exec("DELETE FROM seen_txids WHERE seen_at < ?", now - SEEN_TX_TTL_MS);

    const apiBase = (this.env.ELEKTRON_API || "https://mempool.elektron-net.org/api").replace(/\/+$/, "");
    let txids;
    try {
      const res = await fetch(`${apiBase}/mempool/txids`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) return;
      txids = await res.json();
      if (!Array.isArray(txids)) return;
    } catch {
      return;
    }

    // Cold-start seed: on the first tick after startup/idle, record current mempool without pushing
    const seededRow = this.ctx.storage.sql
      .exec("SELECT value FROM meta WHERE key = 'seeded'")
      .toArray();
    if (seededRow.length === 0) {
      for (const txid of txids) {
        if (typeof txid === "string" && /^[0-9a-fA-F]{64}$/.test(txid)) {
          this.ctx.storage.sql.exec(
            "INSERT OR IGNORE INTO seen_txids (txid, seen_at) VALUES (?, ?)",
            txid,
            now
          );
        }
      }
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')"
      );
      return;
    }

    // Collect brand-new txids (capped at 20 per tick to stay safely under 50 subrequests/req)
    const newTxids = [];
    for (const txid of txids) {
      if (typeof txid !== "string" || !/^[0-9a-fA-F]{64}$/.test(txid)) continue;
      const exists = this.ctx.storage.sql
        .exec("SELECT 1 AS hit FROM seen_txids WHERE txid = ?", txid)
        .toArray();
      if (exists.length === 0) {
        newTxids.push(txid);
        if (newTxids.length >= MAX_NEW_TXS_PER_TICK) break;
      }
    }

    if (newTxids.length === 0) return;

    let subrequestsUsed = 1; // /mempool/txids
    const MAX_SUBREQUESTS = 44; // Leave headroom under Cloudflare's 50 subrequest limit

    for (const txid of newTxids) {
      if (subrequestsUsed >= MAX_SUBREQUESTS) break;
      subrequestsUsed++;
      let hex;
      try {
        const txRes = await fetch(`${apiBase}/tx/${txid}/hex`, {
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!txRes.ok) continue; // Leave unseen so next 5s tick retries if still in mempool
        hex = await txRes.text();
      } catch {
        continue;
      }

      // Mark seen once raw hex is fetched
      this.ctx.storage.sql.exec(
        "INSERT OR IGNORE INTO seen_txids (txid, seen_at) VALUES (?, ?)",
        txid,
        now
      );

      let parsed;
      try {
        parsed = await parseRingTx(hex);
      } catch {
        continue;
      }

      if (parsed.ringHash160s.size === 0) continue;

      for (const h of parsed.ringHash160s) {
        if (parsed.spenderHash160s.has(h)) continue; // Skip self-sent rings
        const subs = this.ctx.storage.sql
          .exec(
            "SELECT endpoint, p256dh, auth FROM subscriptions WHERE hash160 = ? AND expires_at > ?",
            h,
            now
          )
          .toArray();
        for (const sub of subs) {
          if (subrequestsUsed >= MAX_SUBREQUESTS) break;
          subrequestsUsed++;
          await this._sendWebPush(sub, { t: "ring" }, "pulse-ring").catch(() => {});
        }
      }
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowedOrigin = env.ALLOWED_ORIGIN || "https://pulsemobile.app";
    const corsHeaders = buildCorsHeaders(origin, allowedOrigin);

    if (request.method === "OPTIONS") {
      if (origin && !isAllowedOrigin(origin, allowedOrigin)) {
        return new Response(null, { status: 403, headers: { Vary: "Origin" } });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === "GET" && url.pathname === "/vapid-public-key") {
      if (!env.VAPID_PUBLIC_KEY) {
        return jsonResponse({ ok: false, error: "VAPID key not configured" }, 503, corsHeaders);
      }
      return jsonResponse({ publicKey: env.VAPID_PUBLIC_KEY }, 200, corsHeaders);
    }

    if (request.method === "GET" && url.pathname === "/health") {
      const stub = env.RING_WATCHER.getByName("main");
      const health = await stub.getHealth();
      return jsonResponse(health, 200, corsHeaders);
    }

    if (request.method === "POST") {
      // Strictly reject disallowed cross-origin mutation requests
      if (origin && !isAllowedOrigin(origin, allowedOrigin)) {
        return jsonResponse({ ok: false, error: "Origin not allowed" }, 403, { Vary: "Origin" });
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400, corsHeaders);
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
      const stub = env.RING_WATCHER.getByName("main");

      if (url.pathname === "/subscribe") {
        const result = await stub.subscribe({
          address: body?.address,
          subscription: body?.subscription,
          clientIp,
        });
        return jsonResponse(result.body, result.status, corsHeaders);
      }

      if (url.pathname === "/unsubscribe") {
        const result = await stub.unsubscribe({
          endpoint: body?.endpoint,
          clientIp,
        });
        return jsonResponse(result.body, result.status, corsHeaders);
      }

      if (url.pathname === "/test") {
        const result = await stub.testPush({
          endpoint: body?.endpoint,
          clientIp,
        });
        return jsonResponse(result.body, result.status, corsHeaders);
      }
    }

    return jsonResponse({ ok: false, error: "Not found" }, 404, corsHeaders);
  },
};
