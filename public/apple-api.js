/**
 * Browser client for the AM for TV MusicKit user API.
 *
 * Include with:
 *   <script src="/apple-api.js"></script>
 *
 * Existing TV login flow:
 *   /json/auth/start -> phone /phone-auth?k=... -> /json/auth/callback
 *   then pass the same k to AppleMusicAPI.*({ k })
 *
 * Generic web login:
 *   MusicKit.authorize() -> AppleMusicAPI.session(musicUserToken)
 */
(function (global) {
  "use strict";

  async function request(path, options) {
    const opts = options || {};
    const query = new URLSearchParams();
    if (opts.k) query.set("k", opts.k);
    for (const [key, value] of Object.entries(opts.query || {})) {
      if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString();
    const response = await fetch(path + (suffix ? "?" + suffix : ""), {
      method: opts.method || "GET",
      headers: opts.body ? { "content-type": "application/json" } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: "include",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({ ok: false, error: "bad_json" }));
    if (!response.ok || data.ok === false) {
      const error = new Error(data.error || ("HTTP " + response.status));
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  const AppleMusicAPI = {
    status(k) {
      return request("/json/apple/status", { k });
    },
    me(k) {
      return request("/json/apple/me", { k });
    },
    search(q, options) {
      const opts = options || {};
      return request("/json/apple/search", {
        k: opts.k,
        query: { q, types: opts.types || "songs,albums,artists,playlists", limit: opts.limit || 25 },
      });
    },
    charts(options) {
      const opts = options || {};
      return request("/json/apple/charts", {
        k: opts.k,
        query: { types: opts.types || "songs,albums,playlists", limit: opts.limit || 25 },
      });
    },
    library(k, options) {
      const opts = options || {};
      return request("/json/apple/library", {
        k,
        query: { limit: opts.limit || 25, offset: opts.offset || 0 },
      });
    },
    libraryKind(kind, k, options) {
      const opts = options || {};
      return request("/json/apple/library/" + encodeURIComponent(kind), {
        k,
        query: { limit: opts.limit || 25, offset: opts.offset || 0 },
      });
    },
    recent(k, options) {
      const opts = options || {};
      return request("/json/apple/recent", { k, query: { limit: opts.limit || 25 } });
    },
    recommendations(k, options) {
      const opts = options || {};
      return request("/json/apple/recommendations", { k, query: { limit: opts.limit || 25 } });
    },
    album(id, k) {
      return request("/json/apple/album", { k, query: { id } });
    },
    playlist(id, k) {
      return request("/json/apple/playlist", { k, query: { id } });
    },
    session(musicUserToken, storefront) {
      return request("/json/apple/session", {
        method: "POST",
        body: { musicUserToken, storefront: storefront || "cn" },
      });
    },
    logout() {
      return request("/json/apple/session", { method: "DELETE" });
    },
  };

  global.AppleMusicAPI = AppleMusicAPI;
})(window);
