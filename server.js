import http from "node:http";

const PORT = process.env.PORT || 3000;
const RELAY_TOKEN = process.env.RELAY_TOKEN || "";
const CACHE_TTL_MS = 10 * 60 * 1000;
const POOL_REFRESH_MS = 15 * 60 * 1000;
const RELAY_VERSION = "v12-pool-populated";

const SEED_QUERIES = [
  "Witcher",
  "Cyberpunk",
  "Hades",
  "Baldur's Gate 3",
  "Elden Ring",
  "Red Dead Redemption 2",
  "Grand Theft Auto V",
  "God of War",
  "Hogwarts Legacy",
  "Alan Wake 2"
];

const cache = new Map();
const pool = new Map();
let lastPoolSyncAt = null;
let poolSyncInFlight = false;
let resolvedStores = {
  epicStoreIds: ["25"],
  gogStoreIds: ["31"],
  allStores: []
};

const HEADERS = {
  "User-Agent":
    "LootRelay/1.0 (Mozilla/5.0; Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9"
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

function normalizeText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getQueryTerms(q) {
  return normalizeText(q)
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function isStrictTitleMatch(title, q) {
  const normTitle = normalizeText(title);
  const terms = getQueryTerms(q);
  if (!normTitle || terms.length === 0) return false;
  if (normTitle.includes("train sim world")) return false;
  return terms.every((term) => normTitle.includes(term));
}

async function fetchJson(url, options = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 9500);
  try {
    const r = await fetch(url, {
      ...options,
      signal: ctl.signal,
      headers: { ...HEADERS, ...(options.headers || {}) }
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function refreshStoreIds() {
  const stores = await fetchJson("https://www.cheapshark.com/api/1.0/stores", {
    headers: { Referer: "https://www.cheapshark.com/" }
  });
  if (!Array.isArray(stores) || stores.length === 0) return resolvedStores;

  const epicIds = ["25"];
  const gogIds = ["31"];
  const compactList = [];

  for (const s of stores) {
    if (!s || s.storeID == null) continue;
    const id = String(s.storeID);
    const name = String(s.storeName || "");
    const low = name.toLowerCase();
    compactList.push({ storeID: id, storeName: name, isActive: s.isActive });
    if (low.includes("epic") && !epicIds.includes(id)) epicIds.push(id);
    if (low.includes("gog") && !gogIds.includes(id)) gogIds.push(id);
  }

  resolvedStores = {
    epicStoreIds: epicIds,
    gogStoreIds: gogIds,
    allStores: compactList
  };
  return resolvedStores;
}

async function queryCheapSharkDealsByStore(storeIds, storeCode, labelSuffix, q) {
  const idsParam = Array.from(new Set(storeIds)).join(",");
  const dealsUrl = `https://www.cheapshark.com/api/1.0/deals?storeID=${encodeURIComponent(
    idsParam
  )}&title=${encodeURIComponent(q)}&pageSize=25`;

  const deals = await fetchJson(dealsUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });

  if (!Array.isArray(deals) || deals.length === 0) return [];

  const offers = [];
  for (const d of deals) {
    const title = String(d?.title || "").trim();
    if (!isStrictTitleMatch(title, q)) continue;

    const disc = Number(d?.salePrice);
    const orig = Number(d?.normalPrice);
    if (!Number.isFinite(disc) || disc < 0) continue;

    const savingsPct =
      orig > disc
        ? Math.round(((orig - disc) / orig) * 100)
        : Math.round(Number(d?.savings || 0));

    offers.push({
      s: storeCode,
      title: `${title} • ${labelSuffix}`,
      usd: disc,
      tl: Number((disc * 35).toFixed(2)),
      normalUsd: Number.isFinite(orig) && orig > 0 ? orig : undefined,
      fxMode: "usd-fx",
      d: savingsPct,
      url: d?.dealID
        ? `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(
            d.dealID
          )}`
        : "https://www.cheapshark.com/"
    });
  }

  return offers.slice(0, 8);
}

async function queryCheapSharkGamesFallback(storeIds, storeCode, labelSuffix, q) {
  const listUrl = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(
    q
  )}&limit=15`;
  const games = await fetchJson(listUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });

  if (!Array.isArray(games) || games.length === 0) return [];

  const matchedGames = games
    .filter((g) => {
      const name = String(g?.external || g?.title || "").trim();
      return Boolean(g?.gameID && name && isStrictTitleMatch(name, q));
    })
    .slice(0, 8);

  if (matchedGames.length === 0) return [];

  const ids = matchedGames.map((g) => g.gameID).join(",");
  const infoUrl = `https://www.cheapshark.com/api/1.0/games?ids=${encodeURIComponent(
    ids
  )}`;
  const infoMap = await fetchJson(infoUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });

  if (!infoMap || typeof infoMap !== "object") return [];

  const idSet = new Set(storeIds.map(String));
  const offers = [];

  for (const g of matchedGames) {
    const detail = infoMap[g.gameID];
    const deals = Array.isArray(detail?.deals) ? detail.deals : [];
    const storeDeal = deals.find((d) => idSet.has(String(d.storeID)));
    if (!storeDeal) continue;

    const gameTitle = String(
      detail?.info?.title || g.external || g.title || ""
    ).trim();
    if (!isStrictTitleMatch(gameTitle, q)) continue;

    const disc = Number(storeDeal.price);
    const orig = Number(storeDeal.retailPrice);
    if (!Number.isFinite(disc) || disc < 0) continue;

    offers.push({
      s: storeCode,
      title: `${gameTitle} • ${labelSuffix}`,
      usd: disc,
      tl: Number((disc * 35).toFixed(2)),
      normalUsd: Number.isFinite(orig) && orig > 0 ? orig : undefined,
      fxMode: "usd-fx",
      d:
        orig > disc
          ? Math.round(((orig - disc) / orig) * 100)
          : Math.round(Number(storeDeal.savings || 0)),
      url: storeDeal.dealID
        ? `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(
            storeDeal.dealID
          )}`
        : "https://www.cheapshark.com/"
    });
  }

  return offers.slice(0, 8);
}

async function queryStore(store, q) {
  if (!resolvedStores.allStores || resolvedStores.allStores.length === 0) {
    await refreshStoreIds();
  }

  const isEpic = store === "epic";
  const storeIds = isEpic
    ? resolvedStores.epicStoreIds
    : resolvedStores.gogStoreIds;
  const labelSuffix = isEpic ? "Epic" : "GOG";

  const primaryOffers = await queryCheapSharkDealsByStore(
    storeIds,
    store,
    labelSuffix,
    q
  );
  if (primaryOffers.length > 0) return primaryOffers;

  const fallbackOffers = await queryCheapSharkGamesFallback(
    storeIds,
    store,
    labelSuffix,
    q
  );
  return fallbackOffers;
}

async function syncPool(queries = SEED_QUERIES) {
  if (poolSyncInFlight) return;
  poolSyncInFlight = true;
  try {
    await refreshStoreIds();
    for (const q of queries) {
      const key = q.toLowerCase();
      const [epicOffers, gogOffers] = await Promise.all([
        queryStore("epic", q),
        queryStore("gog", q)
      ]);
      const combined = [...epicOffers, ...gogOffers];
      pool.set(key, {
        query: q,
        epic: epicOffers,
        gog: gogOffers,
        offers: combined,
        updatedAt: new Date().toISOString()
      });
      cache.set(`${RELAY_VERSION}:epic:${key}`, {
        at: Date.now(),
        offers: epicOffers
      });
      cache.set(`${RELAY_VERSION}:gog:${key}`, {
        at: Date.now(),
        offers: gogOffers
      });
    }
    lastPoolSyncAt = new Date().toISOString();
  } finally {
    poolSyncInFlight = false;
  }
}

setInterval(() => {
  syncPool().catch(() => {});
}, POOL_REFRESH_MS);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${PORT}`);

  if (url.pathname === "/health") {
    return sendJson(res, 200, {
      ok: true,
      ver: RELAY_VERSION,
      poolCount: pool.size,
      lastPoolSyncAt,
      epicStoreIds: resolvedStores.epicStoreIds,
      gogStoreIds: resolvedStores.gogStoreIds
    });
  }

  if (RELAY_TOKEN) {
    const auth = req.headers.authorization || "";
    if (auth !== `Bearer ${RELAY_TOKEN}`) {
      return sendJson(res, 401, { error: "Unauthorized" });
    }
  }

  if (url.pathname === "/debug-prices") {
    const q = (url.searchParams.get("q") || "Witcher").trim().slice(0, 100);
    await refreshStoreIds();
    const rawDeals = await fetchJson(
      `https://www.cheapshark.com/api/1.0/deals?title=${encodeURIComponent(
        q
      )}&pageSize=15`,
      { headers: { Referer: "https://www.cheapshark.com/" } }
    );
    return sendJson(res, 200, {
      ver: RELAY_VERSION,
      q,
      epicStoreIds: resolvedStores.epicStoreIds,
      gogStoreIds: resolvedStores.gogStoreIds,
      dealsSample: Array.isArray(rawDeals)
        ? rawDeals.slice(0, 5).map((d) => ({
            title: d.title,
            storeID: d.storeID,
            salePrice: d.salePrice,
            normalPrice: d.normalPrice
          }))
        : []
    });
  }

  if (url.pathname === "/pool") {
    if (pool.size === 0 && !poolSyncInFlight) {
      await syncPool();
    }
    const items = Array.from(pool.values());
    const totalOffers = items.reduce(
      (acc, item) => acc + (item.offers?.length || 0),
      0
    );
    return sendJson(res, 200, {
      ok: true,
      ver: RELAY_VERSION,
      count: items.length,
      totalOffers,
      lastPoolSyncAt,
      items
    });
  }

  if (url.pathname !== "/relay") {
    return sendJson(res, 404, { error: "Not found" });
  }

  const store = (url.searchParams.get("store") || "").toLowerCase();
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  if (!q || (store !== "gog" && store !== "epic")) {
    return sendJson(res, 400, { offers: [], ver: RELAY_VERSION });
  }

  const key = `${RELAY_VERSION}:${store}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return sendJson(res, 200, {
      offers: hit.offers,
      cached: true,
      ver: RELAY_VERSION
    });
  }

  const offers = await queryStore(store, q);
  cache.set(key, { at: Date.now(), offers });
  return sendJson(res, 200, {
    offers,
    cached: false,
    ver: RELAY_VERSION
  });
});

server.listen(PORT, () => {
  console.log(`Loot relay listening on port ${PORT} (${RELAY_VERSION})`);
  syncPool().catch(() => {});
});
