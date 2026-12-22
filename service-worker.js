"use strict";
const CACHE = "smartcalendar-v18";
/* Aparte cache voor de gekozen kleuren (per toestel), zodat ze een
   herstart van de service worker en een versie-update overleven. */
const THEME_CACHE = "smartcalendar-theme";
const ASSETS = ["./", "index.html", "manifest.json", "icon.svg"];

/* De Android-systeembalken van een geïnstalleerde PWA krijgen hun kleur
   uit manifest.json, niet uit de pagina: theme_color voor de bovenste
   balk en background_color voor de onderste navigatiebalk (gezien op
   Kurts OnePlus 13: boven paars, onder lichtblauw). Beide balken moeten
   de gekozen randkleur krijgen, dus serveert deze worker manifest.json
   met twee keer de randkleur; de achtergrondkleur in de app zelf blijft
   apart instelbaar. Omdat Chrome het manifest bij zijn periodieke
   updatecontrole vermoedelijk buiten deze worker om ophaalt, zet de
   pagina de manifest-link ook op manifest.json?theme=<rand>&bg=<rand>;
   de Worker serveert die variant server-side met dezelfde kleuren. Bij
   een conflict wint de query: dat is wat de pagina net koos. Android
   leest het manifest bij installatie en bij periodieke app-updates. */
const THEME_KEY = new URL("theme-colors.json", self.registration.scope).href;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

async function saveThemeColors(border, bg) {
  if (!HEX_COLOR.test(border || "") || !HEX_COLOR.test(bg || "")) return false;
  const cache = await caches.open(THEME_CACHE);
  await cache.put(THEME_KEY, new Response(
    JSON.stringify({ border: border.toUpperCase(), bg: bg.toUpperCase() }),
    { headers: { "Content-Type": "application/json" } }
  ));
  return true;
}

async function loadThemeColors() {
  try {
    const cache = await caches.open(THEME_CACHE);
    const res = await cache.match(THEME_KEY);
    if (!res) return null;
    const data = await res.json();
    if (data && HEX_COLOR.test(data.border || "") && HEX_COLOR.test(data.bg || ""))
      return { border: data.border.toUpperCase(), bg: data.bg.toUpperCase() };
  } catch { /* geen bewaarde kleuren: statisch manifest gebruiken */ }
  return null;
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "smartcalendar-theme")
    event.waitUntil(saveThemeColors(data.border, data.bg));
});

function manifestResponse(manifest, colors) {
  if (colors) {
    /* Beide balken de randkleur: theme_color (boven) én
       background_color (onder). Alleen als er geen randkleur bekend is
       valt background_color terug op de bewaarde achtergrondkleur. */
    if (colors.border) {
      manifest.theme_color = colors.border;
      manifest.background_color = colors.border;
    } else if (colors.bg) {
      manifest.background_color = colors.bg;
    }
  }
  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate"
    }
  });
}

/* Manifest altijd vers van het netwerk (nooit cache-first en het
   gethemede resultaat wordt nergens gecachet), zodat een kleurwissel
   meteen in het manifest staat dat Android bij een update ophaalt.
   Offline of bij een netwerkfout: het geprecachete statische manifest,
   alsnog met de bewaarde kleuren erin als die er zijn. */
const HEX6 = /^[0-9A-Fa-f]{6}$/;

/* Kleuren uit de query van de manifest-link (manifest.json?theme=..&bg=..)
   winnen van de hier bewaarde kleuren: de query is wat de pagina net
   koos. Ongeldige of ontbrekende querywaarden vallen per kleur terug op
   de bewaarde keuze. */
function queryThemeColors(url) {
  const theme = url.searchParams.get("theme") || "";
  const bg = url.searchParams.get("bg") || "";
  return {
    border: HEX6.test(theme) ? "#" + theme.toUpperCase() : null,
    bg: HEX6.test(bg) ? "#" + bg.toUpperCase() : null
  };
}

async function handleManifest(req) {
  const saved = await loadThemeColors();
  const query = queryThemeColors(new URL(req.url));
  const border = query.border || (saved && saved.border) || null;
  const bg = query.bg || (saved && saved.bg) || null;
  const colors = border || bg ? { border, bg } : null;
  let networkRes = null;
  try {
    networkRes = await fetch(req.url, { cache: "no-store", credentials: "same-origin" });
  } catch { /* offline: hieronder terugvallen op de cache */ }
  if (networkRes && networkRes.ok) {
    const manifest = await networkRes.clone().json().catch(() => null);
    if (manifest && typeof manifest === "object") return manifestResponse(manifest, colors);
    return networkRes;
  }
  const cached = await caches.match("manifest.json", { ignoreSearch: true });
  if (cached) {
    if (!colors) return cached;
    const manifest = await cached.clone().json().catch(() => null);
    if (manifest && typeof manifest === "object") return manifestResponse(manifest, colors);
    return cached;
  }
  if (networkRes) return networkRes;
  return Response.error();
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE && k !== THEME_CACHE)
          .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  // Synchronisatie-API nooit cachen: altijd rechtstreeks naar het netwerk.
  if (url.pathname.startsWith("/api/")) return;
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  // Manifest apart afhandelen, vóór de generieke network-first logica,
  // zodat er nooit een gethemed manifest in de gewone cache belandt.
  if (url.pathname.endsWith("/manifest.json")) {
    event.respondWith(handleManifest(req));
    return;
  }
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") return caches.match("index.html");
        return Response.error();
      })
  );
});
