import http from "node:http";

const PORT = process.env.PORT || 3000;
const VER = "v20-live-fetcher";
const STORES = ["steam", "xbox", "epic", "gog"];
const TTL_MS = 10 * 60 * 1000;
const FX_BUFFER = 1.035;
const FALLBACK_USD_TRY = 50.74;
const FALLBACK_EUR_TRY = 55.68;

const QUERIES = [
  "Witcher",
  "Cyberpunk",
  "Hades",
  "Baldur's Gate 3",
  "Elden Ring",
  "Red Dead Redemption 2",
  "Clair Obscur: Expedition 33"
];

const cache = new Map();

function norm(s) {
  return String(s || "")
    .replace(/[™®©]/g, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isBadTitle(query, found) {
  const q = norm(query);
  const f = norm(found);
  if (!q || !f) return true;
  const banned = [
    "dlc", "expansion", "season pass", "soundtrack", "ost", "artbook",
    "upgrade", "pack", "bundle", "collection", "phantom liberty", "kombat pack"
  ];
  return banned.some((w) => f.includes(w) && !q.includes(w));
}

function matchesGame(query, found) {
  const qTokens = norm(query).split(" ").filter((t) => t.length >= 2);
  const fNorm = norm(found);
  if (!qTokens.length || !fNorm) return false;
  if (isBadTitle(query, found)) return false;
  return qTokens.every((tok) => fNorm.includes(tok));
}

async function fetchJson(url, headers = {}, timeoutMs = 7000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        ...headers
      }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getFxRates() {
  const hit = cache.get("__fx__");
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.val;
  const data = await fetchJson("https://open.er-api.com/v6/latest/USD");
  const usdTry = Number(data?.rates?.TRY) > 0 ? Number(data.rates.TRY) : FALLBACK_USD_TRY;
  const eurPerUsd = Number(data?.rates?.EUR) > 0 ? Number(data.rates.EUR) : null;
  const eurTry = eurPerUsd ? Number((usdTry / eurPerUsd).toFixed(2)) : FALLBACK_EUR_TRY;
  const val = { usdTry: Number(usdTry.toFixed(2)), eurTry };
  cache.set("__fx__", { at: Date.now(), val });
  return val;
}

function buildOffer({ s, title, currency, amount, origAmount, d, url, fx }) {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const cur = String(currency || "USD").toUpperCase();
  let tl, usd;
  if (cur === "TRY") {
    tl = amount;
    usd = amount / fx.usdTry;
  } else if (cur === "USD") {
    usd = amount;
    tl = amount * fx.usdTry * FX_BUFFER;
  } else if (cur === "EUR") {
    tl = amount * fx.eurTry * FX_BUFFER;
    usd = tl / fx.usdTry;
  } else {
    return null;
  }

  const calcDisc =
    Number.isFinite(Number(d)) && Number(d) > 0
      ? Math.round(Number(d))
      : Number.isFinite(origAmount) && origAmount > 0 && amount < origAmount
        ? Math.round(((origAmount - amount) / origAmount) * 100)
        : 0;

  return {
    s,
    title,
    fxMode: cur === "TRY" ? "direct-try" : "usd-fx",
    tl: Number(tl.toFixed(2)),
    usd: Number(usd.toFixed(2)),
    eur: Number((tl / fx.eurTry).toFixed(2)),
    d: calcDisc,
    url
  };
}

async function querySteam(q, fx) {
  const data = await fetchJson(
    "https://store.steampowered.com/api/storesearch/?l=turkish&cc=TR&term=" + encodeURIComponent(q)
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const list = items
    .filter((it) => it?.price && matchesGame(q, it.name))
    .map((it) =>
      buildOffer({
        s: "steam",
        title: `${it.name} • Steam`,
        currency: it.price.currency || "USD",
        amount: Number(it.price.final) / 100,
        origAmount: Number(it.price.initial) / 100,
        url: `https://store.steampowered.com/app/${it.id}/`,
        fx
      })
    )
    .filter(Boolean)
    .sort((a, b) => a.tl - b.tl);
  return list.slice(0, 1);
}

async function queryXbox(q, fx) {
  const auto = await fetchJson(
    "https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=TR&languages=tr-TR&productFamilyNames=Games&query=" +
      encodeURIComponent(q)
  );
  const ids = Array.from(
    new Set(
      (auto?.Results || [])
        .flatMap((r) => r.Products || [])
        .filter((p) => p?.ProductId && matchesGame(q, p.Title))
        .map((p) => p.ProductId)
    )
  ).slice(0, 8);
  if (!ids.length) return [];

  const det = await fetchJson(
    "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=" +
      encodeURIComponent(ids.join(",")) +
      "&market=TR&languages=tr-TR"
  );
  const offers = [];
  for (const prod of det?.Products || []) {
    const title = prod?.LocalizedProperties?.[0]?.ProductTitle || q;
    if (!matchesGame(q, title)) continue;
    for (const sku of prod?.DisplaySkuAvailabilities || []) {
      for (const av of sku?.Availabilities || []) {
        const plats = av?.Conditions?.ClientConditions?.AllowedPlatforms || [];
        const isPc = plats.some((pl) => pl.PlatformName === "Windows.Desktop");
        const price = av?.OrderManagementData?.Price;
        if (!isPc || !price || av.RemediationRequired || !(av.Actions || []).includes("Purchase")) continue;
        const off = buildOffer({
          s: "xbox",
          title: `${title} • Xbox PC`,
          currency: price.CurrencyCode || "TRY",
          amount: Number(price.ListPrice),
          origAmount: Number(price.MSRP),
          url: `https://www.xbox.com/tr-TR/games/store/oyun/${encodeURIComponent(prod.ProductId)}`,
          fx
        });
        if (off) offers.push(off);
      }
    }
  }
  offers.sort((a, b) => a.tl - b.tl);
  return offers.slice(0, 1);
}

async function queryGog(q, fx) {
  const data = await fetchJson(
    "https://catalog.gog.com/v1/catalog?limit=15&order=desc:score&productType=in:game&query=" +
      encodeURIComponent(q) +
      "&country=TR&currency=TRY&locale=en-US"
  );
  const prods = Array.isArray(data?.products) ? data.products : [];
  const offers = prods
    .filter((p) => p?.title && matchesGame(q, p.title))
    .map((p) => {
      const price = p.price || {};
      const rawFinal = String(price.finalAmount ?? price.final ?? "");
      const rawBase = String(price.baseAmount ?? price.base ?? "");
      const amount = Number(rawFinal.replace(/[^\d.,-]/g, "").replace(",", "."));
      const orig = Number(rawBase.replace(/[^\d.,-]/g, "").replace(",", "."));
      const currency = price.currency || (rawFinal.includes("₺") ? "TRY" : "USD");
      const slug = p.slug ? `https://www.gog.com/en/game/${encodeURIComponent(p.slug)}` : `https://www.gog.com/en/games?query=${encodeURIComponent(q)}`;
      return buildOffer({
        s: "gog",
        title: `${p.title} • GOG`,
        currency,
        amount,
        origAmount: orig,
        url: slug,
        fx
      });
    })
    .filter(Boolean)
    .sort((a, b) => a.tl - b.tl);
  return offers.slice(0, 1);
}

async function queryEpic(q, fx) {
  const hashes = [
    "7d54399ad8b8b5538bc2d93ee66b07014432b5488945cda35fe0b1fc70eea83a",
    "6b0541b5d972785562956192030c015984341572592169648604986214072984"
  ];
  let elements = [];
  for (const sha256Hash of hashes) {
    const vars = {
      allowCountries: "US",
      category: "games/edition/base|software/game|games/edition",
      count: 20,
      country: "US",
      keywords: q,
      locale: "en-US",
      sortBy: "relevancy",
      sortDir: "DESC",
      withPrice: true
    };
    const u =
      "https://store.epicgames.com/graphql?operationName=searchStoreQuery&variables=" +
      encodeURIComponent(JSON.stringify(vars)) +
      "&extensions=" +
      encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash } }));
    const data = await fetchJson(u, { Origin: "https://store.epicgames.com", Referer: "https://store.epicgames.com/" });
    const list = data?.data?.Catalog?.searchStore?.elements;
    if (Array.isArray(list) && list.length) {
      elements = list;
      break;
    }
  }
  const offers = elements
    .filter((el) => el?.title && el?.price?.totalPrice && matchesGame(q, el.title))
    .map((el) => {
      const tp = el.price.totalPrice;
      const slug =
        el.catalogNs?.mappings?.[0]?.pageSlug ||
        el.offerMappings?.[0]?.pageSlug ||
        el.productSlug ||
        el.urlSlug;
      const url =
        slug && slug !== "[]"
          ? `https://store.epicgames.com/en-US/p/${encodeURIComponent(String(slug).replace(/\/home$/, ""))}`
          : `https://store.epicgames.com/en-US/browse?q=${encodeURIComponent(q)}`;
      return buildOffer({
        s: "epic",
        title: `${el.title} • Epic`,
        currency: tp.currencyCode || "USD",
        amount: Number(tp.discountPrice) / 100,
        origAmount: Number(tp.originalPrice) / 100,
        url,
        fx
      });
    })
    .filter(Boolean)
    .sort((a, b) => a.tl - b.tl);
  return offers.slice(0, 1);
}

async function getStoreOffers(store, q) {
  const key = `${store}:${norm(q)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.val;

  const fx = await getFxRates();
  let offers = [];
  if (store === "steam") offers = await querySteam(q, fx);
  else if (store === "xbox") offers = await queryXbox(q, fx);
  else if (store === "gog") offers = await queryGog(q, fx);
  else if (store === "epic") offers = await queryEpic(q, fx);

  cache.set(key, { at: Date.now(), val: offers });
  return offers;
}

async function buildPool() {
  const now = new Date().toISOString();
  const results = [];
  for (const q of QUERIES) {
    const [steam, xbox, epic, gog] = await Promise.all([
      getStoreOffers("steam", q),
      getStoreOffers("xbox", q),
      getStoreOffers("epic", q),
      getStoreOffers("gog", q)
    ]);
    const offers = [...steam, ...xbox, ...epic, ...gog];
    results.push({ query: q, steam, xbox, epic, gog, offers, updatedAt: now });
  }
  return results;
}

function sendJson(res, code, body) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || "/", "http://localhost:" + PORT);
  if (u.pathname === "/health") {
    return sendJson(res, 200, { ok: true, ver: VER, stores: STORES, queries: QUERIES.length });
  }
  if (u.pathname === "/pool") {
    const items = await buildPool();
    const totalOffers = items.reduce((n, x) => n + x.offers.length, 0);
    return sendJson(res, 200, { ok: true, ver: VER, stores: STORES, count: items.length, totalOffers, items });
  }
  if (u.pathname === "/relay") {
    const store = (u.searchParams.get("store") || "").toLowerCase();
    const q = (u.searchParams.get("q") || "").trim();
    if (!STORES.includes(store)) return sendJson(res, 400, { offers: [], ver: VER });
    if (!q) return sendJson(res, 200, { offers: [], cached: true, ver: VER });
    const offers = await getStoreOffers(store, q);
    return sendJson(res, 200, { offers, cached: true, ver: VER });
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => console.log("Listening", PORT, VER));
