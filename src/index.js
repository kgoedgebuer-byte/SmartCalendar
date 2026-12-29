// SmartCalendar sync-API (Cloudflare Worker + D1, gratis tier).
//
// Privacy-ontwerp:
// - De client versleutelt elke afspraak/taak (en de geheime Google
//   Agenda-link als 'setting'-item) met AES-GCM voordat er iets
//   wordt verstuurd. De server ziet alleen: id, type, updated_at, deleted
//   en de versleutelde payload.
// - De koppelcode zelf wordt nooit verstuurd. De client leidt er een
//   vault_id, een auth-secret en de versleutelingssleutel uit af.
// - De server bewaart alleen SHA-256(auth-secret), nooit het secret zelf.
// - Er is maximaal één persoonlijke vault. De eerste registratie kan alleen
//   met een eenmalige setupcode waarvan alleen de SHA-256-hash + vervaltijd
//   in de meta-tabel staan (setup_hash / setup_expires_at).

const MAX_SETUP_BODY_BYTES = 4096;
const MAX_SYNC_BODY_BYTES = 7_000_000; // 100 items x ~64 KB + overhead
const MAX_MUTATIONS = 100;
const MAX_PULL_ITEMS = 500;
const MAX_PAYLOAD_CHARS = 65_536;
const MAX_SETUP_ATTEMPTS = 10;
const HEX64_RE = /^[0-9a-f]{64}$/;
const ITEM_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const PAYLOAD_RE = /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'",
      // Bewust geen CORS-headers: de API is alleen same-origin bedoeld.
    },
  });
}

function genericError(status = 400) {
  return jsonResponse({ ok: false, error: "request_failed" }, status);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Vergelijking zonder vroegtijdig afbreken op het eerste verschil.
function constantTimeEqual(a, b) {
  const left = String(a ?? "");
  const right = String(b ?? "");
  const len = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let i = 0; i < len; i++) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function readJsonBody(request, maxBytes) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) return null;
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === "object" && !Array.isArray(data)
      ? data
      : null;
  } catch {
    return null;
  }
}

async function getMeta(db, key) {
  const row = await db
    .prepare("SELECT value FROM meta WHERE key = ?")
    .bind(key)
    .first();
  return row ? row.value : null;
}

async function setMeta(db, key, value) {
  await db
    .prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(key, String(value))
    .run();
}

async function authenticate(request, db) {
  const vaultId = request.headers.get("x-vault-id") || "";
  const auth = request.headers.get("authorization") || "";
  const match = /^Bearer ([0-9a-f]{64})$/.exec(auth);
  if (!HEX64_RE.test(vaultId) || !match) return null;
  const vault = await db
    .prepare("SELECT vault_id, auth_hash, last_seq FROM vaults WHERE vault_id = ?")
    .bind(vaultId)
    .first();
  if (!vault) return null;
  const presentedHash = await sha256Hex(match[1]);
  if (!constantTimeEqual(presentedHash, vault.auth_hash)) return null;
  return vault;
}

function publicItem(row) {
  return {
    id: row.id,
    type: row.type,
    updated_at: row.updated_at,
    deleted: row.deleted === 1 || row.deleted === true,
    payload: row.payload,
    seq: row.seq,
  };
}

async function handleCreateVault(request, env) {
  const body = await readJsonBody(request, MAX_SETUP_BODY_BYTES);
  if (!body) return jsonResponse({ ok: false, error: "invalid_body" }, 400);
  const vaultId = String(body.vault_id || "").toLowerCase();
  const authHash = String(body.auth_hash || "").toLowerCase();
  const rawSetup = typeof body.setup_code === "string" ? body.setup_code.toUpperCase() : "";
  const setupMatch = rawSetup.match(/SC-SETUP-[A-Z0-9-]+/);
  const setupCode = setupMatch ? setupMatch[0] : rawSetup.trim().replace(/\s+/g, "");
  if (!HEX64_RE.test(vaultId))
    return jsonResponse({ ok: false, error: "invalid_vault" }, 400);
  if (!HEX64_RE.test(authHash))
    return jsonResponse({ ok: false, error: "invalid_auth" }, 400);
  if (typeof setupCode !== "string" || setupCode.length < 8 || setupCode.length > 128)
    return jsonResponse({ ok: false, error: "invalid_setup" }, 400);

  const db = env.DB;
  const attempts = Number((await getMeta(db, "setup_attempts")) || 0);
  if (attempts >= MAX_SETUP_ATTEMPTS) return genericError(403);

  const existing = await db
    .prepare("SELECT vault_id FROM vaults LIMIT 1")
    .first();
  const setupHash = await getMeta(db, "setup_hash");
  const setupExpiresAt = Number((await getMeta(db, "setup_expires_at")) || 0);
  const presentedHash = await sha256Hex(setupCode.trim().toUpperCase().replace(/\s+/g, ""));

  const setupValid =
    !existing &&
    setupHash &&
    setupExpiresAt > Date.now() &&
    constantTimeEqual(presentedHash, setupHash);

  if (!setupValid) {
    // Tel alleen mislukte pogingen zolang er nog geen vault is; daarna is
    // de setup sowieso gesloten. Resetten kan de beheerder in D1 door
    // setup_attempts te verwijderen en een nieuwe setup_hash te zetten.
    if (!existing) await setMeta(db, "setup_attempts", attempts + 1);
    return genericError(403);
  }

  const now = Date.now();
  await db.batch([
    db
      .prepare(
        "INSERT INTO vaults (vault_id, auth_hash, created_at, last_seq) VALUES (?, ?, ?, 0)",
      )
      .bind(vaultId, authHash, now),
    db
      .prepare(
        "DELETE FROM meta WHERE key IN ('setup_hash', 'setup_expires_at', 'setup_attempts')",
      ),
  ]);
  return jsonResponse({ ok: true }, 201);
}

async function handlePull(request, env, vault) {
  const url = new URL(request.url);
  const sinceRaw = url.searchParams.get("since") ?? "0";
  if (!/^\d{1,15}$/.test(sinceRaw)) return genericError(400);
  const since = Number(sinceRaw);

  const result = await env.DB
    .prepare(
      "SELECT id, type, updated_at, deleted, payload, seq FROM items " +
        "WHERE vault_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?",
    )
    .bind(vault.vault_id, since, MAX_PULL_ITEMS + 1)
    .all();
  const rows = result.results || [];
  const hasMore = rows.length > MAX_PULL_ITEMS;
  const page = hasMore ? rows.slice(0, MAX_PULL_ITEMS) : rows;
  return jsonResponse({
    ok: true,
    items: page.map(publicItem),
    next_since: page.length ? page[page.length - 1].seq : since,
    has_more: hasMore,
  });
}

function validateMutation(m, now) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return false;
  if (!ITEM_ID_RE.test(m.id || "")) return false;
  if (m.type !== "event" && m.type !== "task" && m.type !== "setting") return false;
  if (!Number.isInteger(m.updated_at)) return false;
  // Sta kleine klokafwijkingen toe, maar geen verre toekomst (dat zou
  // last-write-wins voor altijd kunnen blokkeren).
  if (m.updated_at <= 0 || m.updated_at > now + 86_400_000) return false;
  if (typeof m.deleted !== "boolean") return false;
  if (typeof m.payload !== "string") return false;
  if (m.payload.length < 10 || m.payload.length > MAX_PAYLOAD_CHARS) return false;
  if (!PAYLOAD_RE.test(m.payload)) return false;
  return true;
}

async function handlePush(request, env, vault) {
  const body = await readJsonBody(request, MAX_SYNC_BODY_BYTES);
  if (!body || !Array.isArray(body.mutations)) return genericError(400);
  if (body.mutations.length < 1 || body.mutations.length > MAX_MUTATIONS) {
    return genericError(400);
  }
  const now = Date.now();
  const seen = new Set();
  for (const m of body.mutations) {
    if (!validateMutation(m, now)) return genericError(400);
    if (seen.has(m.id)) return genericError(400);
    seen.add(m.id);
  }

  const db = env.DB;
  const accepted = [];
  const conflicts = [];

  for (const m of body.mutations) {
    const existing = await db
      .prepare(
        "SELECT id, type, updated_at, deleted, payload, seq FROM items " +
          "WHERE vault_id = ? AND id = ?",
      )
      .bind(vault.vault_id, m.id)
      .first();

    if (existing && existing.updated_at >= m.updated_at) {
      // Last-write-wins: de serverversie is nieuwer of even oud en wint.
      conflicts.push(publicItem(existing));
      continue;
    }

    const seqRow = await db
      .prepare(
        "UPDATE vaults SET last_seq = last_seq + 1 WHERE vault_id = ? RETURNING last_seq",
      )
      .bind(vault.vault_id)
      .first();
    const seq = seqRow.last_seq;

    await db
      .prepare(
        "INSERT INTO items (vault_id, id, type, updated_at, deleted, payload, seq) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(vault_id, id) DO UPDATE SET " +
          "type = excluded.type, updated_at = excluded.updated_at, " +
          "deleted = excluded.deleted, payload = excluded.payload, seq = excluded.seq",
      )
      .bind(
        vault.vault_id,
        m.id,
        m.type,
        m.updated_at,
        m.deleted ? 1 : 0,
        m.payload,
        seq,
      )
      .run();
    accepted.push({ id: m.id, updated_at: m.updated_at, seq });
  }

  return jsonResponse({ ok: true, accepted, conflicts });
}

const MAX_ICS_BYTES = 5_000_000;

function validGoogleIcsUrl(raw) {
  // Zelfde normalisatie als de client: omringende tekst/witruimte van het
  // plakken weg, webcal/http naar https. SSRF-veilig: alleen het geheime
  // iCal-adres van Google Agenda zelf (https, calendar.google.com, geen
  // userinfo, /calendar/ical/.../private-.../*.ics).
  let text = String(raw || "").trim();
  const m = text.match(/(?:https?|webcal):\/\/[^\s"'<>]+/i);
  if (m) text = m[0];
  text = text.replace(/\s+/g, "").replace(/[)\].,;]+$/, "");
  if (/^webcal:/i.test(text)) text = "https:" + text.slice(7);
  if (/^http:\/\/calendar\.google\.com\//i.test(text))
    text = "https://" + text.slice(7);
  let u;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  const path = u.pathname.replace(/\/+$/, "");
  if (
    u.protocol !== "https:" ||
    u.hostname !== "calendar.google.com" ||
    u.username ||
    u.password ||
    (u.port && u.port !== "443") ||
    !path.startsWith("/calendar/ical/") ||
    !/\.ics$/i.test(path) ||
    !/\/private-[^/]+\//i.test(path)
  )
    return null;
  u.pathname = path;
  u.hash = "";
  return u;
}

async function handleGoogleCalendar(request, env, vault) {
  const body = await readJsonBody(request, 4096);
  const target = body ? validGoogleIcsUrl(body.url) : null;
  if (!target) return jsonResponse({ ok: false, error: "invalid_url" }, 400);
  let current = target;
  for (let hop = 0; hop < 4; hop++) {
    let res;
    try {
      res = await fetch(current.toString(), {
        redirect: "manual",
        headers: { accept: "text/calendar, text/plain" },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      return jsonResponse({ ok: false, error: "fetch_failed" }, 502);
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      const next = location ? validGoogleIcsUrl(new URL(location, current).toString()) : null;
      if (!next) return jsonResponse({ ok: false, error: "invalid_url" }, 400);
      current = next;
      continue;
    }
    if (!res.ok)
      return jsonResponse(
        {
          ok: false,
          error: res.status === 404 ? "not_found" : "fetch_failed",
          upstream_status: res.status,
        },
        502,
      );
    const declared = Number(res.headers.get("content-length") || 0);
    if (declared > MAX_ICS_BYTES)
      return jsonResponse({ ok: false, error: "too_large" }, 502);
    const text = await res.text();
    if (new TextEncoder().encode(text).length > MAX_ICS_BYTES)
      return jsonResponse({ ok: false, error: "too_large" }, 502);
    if (!/BEGIN:VCALENDAR/i.test(text))
      return jsonResponse({ ok: false, error: "fetch_failed" }, 502);
    // Niets cachen of bewaren op de server: alleen doorgeven aan de client.
    return new Response(text, {
      status: 200,
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": "default-src 'none'",
      },
    });
  }
  return jsonResponse({ ok: false, error: "fetch_failed" }, 502);
}

// Dynamisch manifest: de Android-systeembalken van een geïnstalleerde
// PWA krijgen hun kleur uit het manifest: theme_color voor de bovenste
// balk en background_color voor de onderste navigatiebalk. Beide balken
// moeten de gekozen randkleur krijgen, dus zet de pagina de
// manifest-link op manifest.json?theme=<randkleur>&bg=<randkleur>
// (6 hex-tekens); de achtergrondkleur in de app zelf blijft apart
// instelbaar. De bg-parameter wordt hier bewust volledig genegeerd:
// een oud, door Chrome opgeslagen manifestadres uit v17
// (?theme=<rand>&bg=<achtergrond>) zou anders nog steeds de oude
// achtergrondkleur als background_color serveren en de onderste balk
// lichtblauw houden. background_color is dus altijd gelijk aan
// theme_color. Chrome haalt dat manifest bij zijn periodieke
// updatecontrole vermoedelijk rechtstreeks van het netwerk, buiten de
// service worker om, dus moet de gekozen kleur (per toestel) ook
// server-side in het manifest staan. Zonder geldige parameters serveert
// dit exact het statische manifest (beide balken paarse professionele
// default van v21), zodat nieuwe installaties daarmee starten. Alle
// andere velden zijn identiek aan manifest.json; "id": "." zorgt dat
// Chrome elke kleurvariant als dezelfde app herkent.
const MANIFEST_BASE = {
  background_color: "#8B7BD8",
  description: "Persoonlijke agenda, gratis en optioneel versleuteld gesynchroniseerd.",
  display: "standalone",
  icons: [
    {
      src: "icon.svg",
      sizes: "any",
      type: "image/svg+xml",
      purpose: "any maskable",
    },
    {
      src: "icon.svg",
      sizes: "192x192",
      type: "image/svg+xml",
      purpose: "any maskable",
    },
    {
      src: "icon.svg",
      sizes: "512x512",
      type: "image/svg+xml",
      purpose: "any maskable",
    },
  ],
  id: ".",
  lang: "nl",
  name: "SmartCalendar",
  orientation: "portrait-primary",
  scope: ".",
  short_name: "SmartCalendar",
  start_url: ".",
  theme_color: "#8B7BD8",
};
const HEX6_RE = /^[0-9A-Fa-f]{6}$/;

function handleManifest(request) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return genericError(405);
  }
  const params = new URL(request.url).searchParams;
  const theme = params.get("theme") || "";
  // bg-parameter bewust genegeerd (zie hierboven): beide balken krijgen
  // de randkleur, ook via een oud v17-manifestadres.
  const barColor = HEX6_RE.test(theme)
    ? "#" + theme.toUpperCase()
    : MANIFEST_BASE.theme_color;
  const manifest = {
    ...MANIFEST_BASE,
    theme_color: barColor,
    background_color: barColor,
  };
  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "no-cache, no-store, must-revalidate",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

async function handleApi(request, env) {
  if (!env.DB) return genericError(500);
  const { pathname } = new URL(request.url);

  if (pathname === "/api/health") {
    if (request.method !== "GET") return genericError(405);
    await env.DB.prepare("SELECT 1 AS ok").first();
    return jsonResponse({ ok: true });
  }
  if (pathname === "/api/vault") {
    if (request.method !== "POST") return genericError(405);
    return handleCreateVault(request, env);
  }
  if (pathname === "/api/google-calendar") {
    if (request.method !== "POST") return genericError(405);
    const vault = await authenticate(request, env.DB);
    if (!vault) return jsonResponse({ ok: false, error: "unauthorized" }, 401);
    return handleGoogleCalendar(request, env, vault);
  }
  if (pathname === "/api/sync") {
    if (request.method !== "GET" && request.method !== "POST") {
      return genericError(405);
    }
    const vault = await authenticate(request, env.DB);
    if (!vault) return jsonResponse({ ok: false, error: "unauthorized" }, 401);
    return request.method === "GET"
      ? handlePull(request, env, vault)
      : handlePush(request, env, vault);
  }
  return genericError(404);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/manifest.json") {
      return handleManifest(request);
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch {
        return genericError(500);
      }
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
};
