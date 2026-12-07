/**
 * MusicKit user-session API for AM for TV.
 *
 * This module is mounted by server.js and deliberately has no npm
 * dependencies. It bridges the existing phone-login session (`?k=`) or a
 * cookie session to Apple Music API's Music-User-Token header.
 *
 * Apple still owns the actual login UI: MusicKit JS calls authorize() in the
 * browser, then the browser posts the returned Music-User-Token here.
 */
"use strict";

const crypto = require("crypto");
const { URL } = require("url");

const APPLE_API = String(process.env.AM_APPLE_API_BASE || "https://api.music.apple.com/v1").replace(/\/$/, "");
const COOKIE = "am_apple_sid";
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
const SESSION_LIMIT = 200;
const DEFAULT_STOREFRONT = "cn";
const USER_AGENT = "AM-TV/1.0 (+local MusicKit bridge)";

const cookieSessions = new Map();

function configuredOrigins() {
  const raw = process.env.AM_APPLE_ALLOWED_ORIGINS ||
    "http://127.0.0.1:8787,http://localhost:8787,http://127.0.0.1:8790,http://localhost:8790,http://127.0.0.1:8080,http://localhost:8080";
  return new Set(raw.split(",").map(s => s.trim()).filter(Boolean));
}

function allowedOrigin(req) {
  const origin = String(req.headers.origin || "");
  if (!origin) return "";
  if (configuredOrigins().has(origin)) return origin;
  // Same-origin requests can arrive through a LAN IP or hostname. Trust the
  // exact Host header, not an arbitrary Origin.
  try {
    const parsed = new URL(origin);
    if (parsed.host && parsed.host === String(req.headers.host || "")) return origin;
  } catch {
    return "";
  }
  return "";
}

function applyCors(req, res) {
  const origin = allowedOrigin(req);
  if (!origin) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
}

function json(req, res, body, status = 200) {
  applyCors(req, res);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body));
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setSessionCookie(res, sid) {
  const secure = process.env.AM_APPLE_SECURE_COOKIE === "1";
  res.setHeader("Set-Cookie",
    `${COOKIE}=${encodeURIComponent(sid)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${COOKIE_MAX_AGE}${secure ? "; Secure" : ""}`);
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie",
    `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
}

function pruneCookieSessions() {
  const cutoff = Date.now() - COOKIE_MAX_AGE * 1000;
  for (const [sid, session] of cookieSessions) {
    if (session.lastSeen < cutoff) cookieSessions.delete(sid);
  }
  while (cookieSessions.size > SESSION_LIMIT) {
    const oldest = cookieSessions.keys().next().value;
    cookieSessions.delete(oldest);
  }
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", chunk => {
      size += Buffer.byteLength(chunk);
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error("invalid json")); }
    });
    req.on("error", reject);
  });
}

function sessionFromRequest(req, u, ctx) {
  const key = u.searchParams.get("k") || "";
  if (key && ctx && ctx.sessions) {
    const phone = ctx.sessions.get(key);
    if (phone && phone.state === "done" && phone.userToken) {
      phone.at = Date.now();
      return { userToken: phone.userToken, storefront: ctx.storefront, kind: "phone", key };
    }
  }

  const sid = parseCookies(req)[COOKIE];
  const cookie = sid ? cookieSessions.get(sid) : null;
  if (cookie) {
    cookie.lastSeen = Date.now();
    return { userToken: cookie.userToken, storefront: cookie.storefront, kind: "cookie", sid };
  }
  return null;
}

function requireDeveloperToken(ctx) {
  const token = String((ctx && ctx.token) || "").trim();
  if (!token) {
    const error = new Error("developer_token_missing");
    error.status = 503;
    error.publicMessage = "服务端还没有配置 MusicKit Developer Token";
    throw error;
  }
  return token;
}

function appleUrl(path, query) {
  const url = new URL(APPLE_API + path);
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
  return url;
}

async function appleGet(path, { token, userToken, query } = {}) {
  const headers = {
    "authorization": `Bearer ${token}`,
    "accept": "application/json",
    "user-agent": USER_AGENT,
  };
  if (userToken) headers["music-user-token"] = userToken;

  let response;
  try {
    response = await fetch(appleUrl(path, query), {
      headers,
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    const wrapped = new Error("apple_upstream_unreachable");
    wrapped.status = 502;
    wrapped.publicMessage = "无法连接 Apple Music API";
    wrapped.cause = error;
    throw wrapped;
  }

  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; }
  catch { body = text; }

  if (!response.ok) {
    const error = new Error(`apple_http_${response.status}`);
    error.status = response.status === 401 ? 401 : 502;
    error.appleStatus = response.status;
    error.body = body;
    error.publicMessage = response.status === 401
      ? "Apple Music 授权已失效，请重新登录"
      : "Apple Music API 请求失败";
    throw error;
  }
  return body;
}

function libraryQuery(u) {
  return {
    limit: Math.min(100, Math.max(1, parseInt(u.searchParams.get("limit"), 10) || 25)),
    offset: Math.max(0, parseInt(u.searchParams.get("offset"), 10) || 0),
  };
}

function storefront(ctx, u) {
  return String((ctx && ctx.storefront) || u.searchParams.get("storefront") || DEFAULT_STOREFRONT);
}

function profileName(me) {
  const item = me && me.data && me.data[0];
  return item && (item.attributes?.name || item.attributes?.artistName) || "";
}

async function handle(req, res, u, ctx) {
  if (req.method === "OPTIONS") {
    applyCors(req, res);
    res.writeHead(204);
    res.end();
    return true;
  }

  // State-changing requests from a browser must come from an allowed origin.
  const origin = String(req.headers.origin || "");
  if (origin && !allowedOrigin(req)) {
    json(req, res, { ok: false, error: "origin_not_allowed" }, 403);
    return true;
  }

  const path = u.pathname;
  const method = req.method || "GET";

  try {
    if (path === "/json/apple/status" && method === "GET") {
      const session = sessionFromRequest(req, u, ctx);
      return json(req, res, {
        ok: true,
        authorized: Boolean(session),
        storefront: session?.storefront || storefront(ctx, u),
        kind: session?.kind || "",
      }), true;
    }

    if (path === "/json/apple/config" && method === "GET") {
      return json(req, res, {
        ok: true,
        developerToken: requireDeveloperToken(ctx),
        storefront: storefront(ctx, u),
      }), true;
    }

    if (path === "/json/apple/session" && method === "POST") {
      const body = await readBody(req);
      const userToken = String(body.musicUserToken || body.token || "").trim();
      if (userToken.length < 20 || userToken.length > 4096) {
        return json(req, res, { ok: false, error: "invalid_music_user_token" }, 400), true;
      }
      const token = requireDeveloperToken(ctx);
      const sf = String(body.storefront || storefront(ctx, u));

      // Do not create a session for a token Apple already rejects.
      const me = await appleGet("/me", { token, userToken });
      const sid = crypto.randomBytes(24).toString("base64url");
      cookieSessions.set(sid, {
        userToken,
        storefront: sf,
        createdAt: Date.now(),
        lastSeen: Date.now(),
      });
      pruneCookieSessions();
      setSessionCookie(res, sid);
      return json(req, res, {
        ok: true,
        authorized: true,
        storefront: sf,
        accountName: profileName(me),
      }), true;
    }

    if (path === "/json/apple/session" && method === "GET") {
      const session = sessionFromRequest(req, u, ctx);
      return json(req, res, {
        ok: true,
        authorized: Boolean(session),
        storefront: session?.storefront || storefront(ctx, u),
      }), true;
    }

    if (path === "/json/apple/session" && method === "DELETE") {
      const sid = parseCookies(req)[COOKIE];
      if (sid) cookieSessions.delete(sid);
      clearSessionCookie(res);
      return json(req, res, { ok: true, authorized: false }), true;
    }

    // All endpoints below need a Developer Token. Catalog endpoints can work
    // anonymously; only personal/library endpoints require a Music-User-Token.
    const session = sessionFromRequest(req, u, ctx);
    const catalogOnly = new Set([
      "/json/apple/search",
      "/json/apple/charts",
      "/json/apple/album",
      "/json/apple/playlist",
    ]).has(path);
    if (!session && !catalogOnly) {
      return json(req, res, { ok: false, error: "not_authorized" }, 401), true;
    }

    const token = requireDeveloperToken(ctx);
    const userToken = session?.userToken || "";
    const sf = storefront({ ...ctx, storefront: session?.storefront || ctx.storefront }, u);

    if (path === "/json/apple/me" && method === "GET") {
      const me = await appleGet("/me", { token, userToken });
      return json(req, res, { ok: true, data: me, accountName: profileName(me) }), true;
    }

    if (path === "/json/apple/storefront" && method === "GET") {
      const data = await appleGet("/me/storefront", { token, userToken });
      return json(req, res, { ok: true, data }), true;
    }

    if (path === "/json/apple/search" && method === "GET") {
      const q = String(u.searchParams.get("q") || u.searchParams.get("term") || "").trim();
      if (!q) return json(req, res, { ok: false, error: "missing_q" }, 400), true;
      const types = String(u.searchParams.get("types") || "songs,albums,artists,playlists");
      const limit = Math.min(50, Math.max(1, parseInt(u.searchParams.get("limit"), 10) || 25));
      const data = await appleGet(`/catalog/${encodeURIComponent(sf)}/search`, {
        token,
        userToken,
        query: { term: q, types, limit },
      });
      return json(req, res, { ok: true, term: q, storefront: sf, data }), true;
    }

    if (path === "/json/apple/charts" && method === "GET") {
      const types = String(u.searchParams.get("types") || "songs,albums,playlists");
      const limit = Math.min(50, Math.max(1, parseInt(u.searchParams.get("limit"), 10) || 25));
      const data = await appleGet(`/catalog/${encodeURIComponent(sf)}/charts`, {
        token,
        userToken,
        query: { types, limit },
      });
      return json(req, res, { ok: true, storefront: sf, data }), true;
    }

    if (path === "/json/apple/library" && method === "GET") {
      const query = libraryQuery(u);
      const [me, playlists, albums, songs, artists, recent] = await Promise.all([
        appleGet("/me", { token, userToken }).catch(() => null),
        appleGet("/me/library/playlists", { token, userToken, query }).catch(() => ({ data: [] })),
        appleGet("/me/library/albums", { token, userToken, query }).catch(() => ({ data: [] })),
        appleGet("/me/library/songs", { token, userToken, query }).catch(() => ({ data: [] })),
        appleGet("/me/library/artists", { token, userToken, query }).catch(() => ({ data: [] })),
        appleGet("/me/recent/played", { token, userToken, query }).catch(() => ({ data: [] })),
      ]);
      return json(req, res, {
        ok: true,
        accountName: profileName(me),
        playlists: playlists?.data || [],
        albums: albums?.data || [],
        songs: songs?.data || [],
        artists: artists?.data || [],
        recent: recent?.data || [],
      }), true;
    }

    const libraryMatch = path.match(/^\/json\/apple\/library\/(playlists|albums|songs|artists)$/);
    if (libraryMatch && method === "GET") {
      const kind = libraryMatch[1];
      const data = await appleGet(`/me/library/${kind}`, {
        token,
        userToken,
        query: libraryQuery(u),
      });
      return json(req, res, { ok: true, kind, data }), true;
    }

    if (path === "/json/apple/recent" && method === "GET") {
      const data = await appleGet("/me/recent/played", {
        token,
        userToken,
        query: libraryQuery(u),
      });
      return json(req, res, { ok: true, data }), true;
    }

    if (path === "/json/apple/recommendations" && method === "GET") {
      const data = await appleGet("/me/recommendations", {
        token,
        userToken,
        query: libraryQuery(u),
      });
      return json(req, res, { ok: true, data }), true;
    }

    if (path === "/json/apple/album" && method === "GET") {
      const id = String(u.searchParams.get("id") || "");
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) return json(req, res, { ok: false, error: "bad_id" }, 400), true;
      const data = await appleGet(`/catalog/${encodeURIComponent(sf)}/albums/${encodeURIComponent(id)}`, {
        token,
        userToken,
        query: { include: "tracks" },
      });
      return json(req, res, { ok: true, data }), true;
    }

    if (path === "/json/apple/playlist" && method === "GET") {
      const id = String(u.searchParams.get("id") || "");
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(id)) return json(req, res, { ok: false, error: "bad_id" }, 400), true;
      const data = await appleGet(`/catalog/${encodeURIComponent(sf)}/playlists/${encodeURIComponent(id)}`, {
        token,
        userToken,
        query: { include: "tracks" },
      });
      return json(req, res, { ok: true, data }), true;
    }

    return json(req, res, { ok: false, error: "not_found" }, 404), true;
  } catch (error) {
    if (error && error.status === 401 && sessionFromRequest(req, u, ctx)?.kind === "cookie") {
      const sid = parseCookies(req)[COOKIE];
      if (sid) cookieSessions.delete(sid);
      clearSessionCookie(res);
    }
    return json(req, res, {
      ok: false,
      error: error?.publicMessage || error?.message || "apple_api_error",
      appleStatus: error?.appleStatus || 0,
    }, error?.status || 500), true;
  }
}

module.exports = {
  handle,
  // Exported for contract tests / future server reuse.
  appleGet,
  sessionFromRequest,
  _cookieSessions: cookieSessions,
};
