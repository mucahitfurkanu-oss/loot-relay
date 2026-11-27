import http from "node:http";

const PORT = process.env.PORT || 3000;
const RELAY_TOKEN = process.env.RELAY_TOKEN || "";
const CACHE_TTL_MS = 10 * 60 * 1000;

const cache = new Map();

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

function getQueryTerms(q) {
  return String(q || "")
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length >= 2);
}

function matchesQuery(title, q) {
  const cleanTitle = String(title || "").toLowerCase();
  const terms = getQueryTerms(q);
  if (terms.length === 0) return true;
  // Tüm terimlerin başlıkta geçmesini iste; tek terim varsa birebir içermeli
  return terms.every((term) => cleanTitle.includes(term));
}

function parsePriceValue(val) {
  if (val == null) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string") {
    const s = val.replace(/[^\d.,-]/g, "").trim();
    if (!s) return null;
    if (s.includes(",") && s.includes(".")) {
      const lastComma = s.lastIndexOf(",");
      const lastDot = s.lastIndexOf(".");
      const norm =
        lastComma > lastDot
          ? s.replace(/\./g, "").replace(",", ".")
          : s.replace(/,/g, "");
      const n = Number(norm);
      return Number.isFinite(n) ? n : null;
    }
    if (s.includes(",")) {
      const parts = s.split(",");
      const norm =
        parts[parts.length - 1].length <= 2
          ? s.replace(",", ".")
          : s.replace(/,/g, "");
      const n = Number(norm);
      return Number.isFinite(n) ? n : null;
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function extractAnyPrice(obj) {
  if (obj == null) return null;
  if (typeof obj === "number") return Number.isFinite(obj) ? obj : null;
  if (typeof obj === "string") return parsePriceValue(obj);
  if (typeof obj === "object") {
    const keys = [
      "finalMoney",
      "finalPrice",
      "finalAmount",
      "final",
      "amount",
      "value",
      "numeric",
      "price",
      "baseMoney",
      "basePrice",
      "baseAmount",
      "base"
    ];
    for (const k of keys) {
      if (obj[k] != null) {
        const v = extractAnyPrice(obj[k]);
        if (v != null) return v;
      }
    }
  }
  return null;
}

async function fetchJson(url, options = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8500);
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

async function queryCheapSharkGamesFallback(storeId, storeCode, labelSuffix, q) {
  const listUrl = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(
    q
  )}&limit=8`;
  const games = await fetchJson(listUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });

  if (!Array.isArray(games) || games.length === 0) return [];

  const matchedGames = games
    .filter((g) => g && g.gameID && g.external && matchesQuery(g.external, q))
    .slice(0, 6);

  if (matchedGames.length === 0) return [];

  const ids = matchedGames.map((g) => g.gameID).join(",");
  const infoUrl = `https://www.cheapshark.com/api/1.0/games?ids=${encodeURIComponent(
    ids
  )}`;
  const infoMap = await fetchJson(infoUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });

  if (!infoMap || typeof infoMap !== "object") return [];

  const offers = [];
  for (const g of matchedGames) {
    const detail = infoMap[g.gameID];
    const deals = Array.isArray(detail?.deals) ? detail.deals : [];
    const storeDeal = deals.find((d) => String(d.storeID) === String(storeId));
    if (!storeDeal) continue;

    const disc = Number(storeDeal.price);
    const orig = Number(storeDeal.retailPrice);
    if (!Number.isFinite(disc) || disc < 0) continue;

    offers.push({
      s: storeCode,
      title: `${g.external} • ${labelSuffix}`,
      usd: disc,
      fxMode: "usd-fx",
      d:
        orig > disc
          ? Math.round(((orig - disc) / orig) * 100)
          : Math.round(Number(storeDeal.savings || 0)),
      url: storeDeal.dealID
        ? `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(
            storeDeal.dealID
          )}`
        : `https://www.cheapshark.com/`
    });
  }

  return offers.slice(0, 8);
}

async function queryCheapSharkStore(storeId, storeCode, labelSuffix, q) {
  const csUrl = `https://www.cheapshark.com/api/1.0/deals?storeID=${storeId}&title=${encodeURIComponent(
    q
  )}&pageSize=20`;
  const csDeals = await fetchJson(csUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });

  const dealOffers = Array.isArray(csDeals)
    ? csDeals
        .filter(
          (d) => d && d.title && d.salePrice != null && matchesQuery(d.title, q)
        )
        .slice(0, 8)
        .map((d) => {
          const disc = Number(d.salePrice);
          const orig = Number(d.normalPrice);
          if (!Number.isFinite(disc) || disc < 0) return null;

          return {
            s: storeCode,
            title: `${d.title} • ${labelSuffix}`,
            usd: disc,
            fxMode: "usd-fx",
            d:
              orig > disc
                ? Math.round(((orig - disc) / orig) * 100)
                : Math.round(Number(d.savings || 0)),
            url: d.dealID
              ? `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(
                  d.dealID
                )}`
              : `https://www.cheapshark.com/`
          };
        })
        .filter(Boolean)
    : [];

  if (dealOffers.length > 0) return dealOffers;

  return queryCheapSharkGamesFallback(storeId, storeCode, labelSuffix, q);
}

async function queryGog(q) {
  const url = `https://catalog.gog.com/v1/catalog?limit=25&order=desc:score&productType=in:game&query=${encodeURIComponent(
    q
  )}&country=US&currency=USD&locale=en-US`;

  const data = await fetchJson(url, {
    headers: { Referer: "https://www.gog.com/en/games" }
  });

  const list =
    data?.products ||
    data?.items ||
    data?.games ||
    data?.data?.products ||
    [];

  const directOffers = Array.isArray(list)
    ? list
        .filter(
          (item) =>
            item &&
            item.title &&
            matchesQuery(item.title, q) &&
            item.price &&
            typeof item.price === "object"
        )
        .map((item) => {
          const p = item.price;
          let disc = extractAnyPrice(
            p.finalMoney ?? p.finalPrice ?? p.final ?? p
          );
          let orig = extractAnyPrice(p.baseMoney ?? p.basePrice ?? p.base ?? null);

          if (disc != null && disc >= 100 && Number.isInteger(disc)) {
            disc = Number((disc / 100).toFixed(2));
          }
          if (orig != null && orig >= 100 && Number.isInteger(orig)) {
            orig = Number((orig / 100).toFixed(2));
          }

          if (disc == null || !Number.isFinite(disc) || disc < 0) return null;

          const slug =
            item.slug ||
            (item.storeLink ? String(item.storeLink).split("/game/")[1] : "");

          return {
            s: "gog",
            title: `${item.title} • GOG Relay`,
            usd: disc,
            fxMode: "usd-fx",
            d:
              orig && orig > disc
                ? Math.round(((orig - disc) / orig) * 100)
                : Number(p.discountPercentage || p.discount || 0),
            url: slug
              ? `https://www.gog.com/en/game/${encodeURIComponent(
                  String(slug).replace(/^\/+|\/+$/g, "")
                )}`
              : `https://www.gog.com/en/games?query=${encodeURIComponent(q)}`
          };
        })
        .filter(Boolean)
        .slice(0, 8)
    : [];

  if (directOffers.length > 0) return directOffers;

  return queryCheapSharkStore(31, "gog", "GOG (CheapShark)", q);
}

async function queryEpic(q) {
  const graphqlBody = {
    query: `
      query searchStoreQuery($allowCountries: String, $category: String, $count: Int, $country: String, $keywords: String, $locale: String, $sortBy: String, $sortDir: String, $withPrice: Boolean) {
        Catalog {
          searchStore(allowCountries: $allowCountries, category: $category, count: $count, country: $country, keywords: $keywords, locale: $locale, sortBy: $sortBy, sortDir: $sortDir, withPrice: $withPrice) {
            elements {
              title
              productSlug
              urlSlug
              catalogNs { mappings(pageType: "productHome") { pageSlug } }
              offerMappings { pageSlug }
              price(country: $country) {
                totalPrice {
                  discountPrice
                  originalPrice
                  currencyCode
                }
              }
            }
          }
        }
      }
    `,
    variables: {
      allowCountries: "US",
      category: "games/edition/base|software/game|games/edition",
      count: 15,
      country: "US",
      keywords: q,
      locale: "en-US",
      sortBy: "relevancy",
      sortDir: "DESC",
      withPrice: true
    }
  };

  const data = await fetchJson("https://store.epicgames.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://store.epicgames.com",
      Referer: "https://store.epicgames.com/en-US/browse"
    },
    body: JSON.stringify(graphqlBody)
  });

  const elements = data?.data?.Catalog?.searchStore?.elements || [];
  const directOffers = elements
    .filter(
      (el) =>
        el &&
        el.title &&
        matchesQuery(el.title, q) &&
        el.price?.totalPrice
    )
    .slice(0, 8)
    .map((el) => {
      const p = el.price.totalPrice;
      const disc = Number(p.discountPrice) / 100;
      const orig = Number(p.originalPrice) / 100;
      if (!Number.isFinite(disc) || disc < 0) return null;
      if (disc === 0 && !(orig > 0)) return null;

      const slug =
        el.catalogNs?.mappings?.[0]?.pageSlug ||
        el.offerMappings?.[0]?.pageSlug ||
        el.productSlug ||
        el.urlSlug;

      return {
        s: "epic",
        title: `${el.title} • Epic Relay`,
        usd: p.currencyCode === "USD" ? disc : undefined,
        tl: p.currencyCode === "TRY" ? disc : undefined,
        fxMode: p.currencyCode === "TRY" ? "direct-try" : "usd-fx",
        d:
          orig > 0 && disc < orig
            ? Math.round(((orig - disc) / orig) * 100)
            : 0,
        url: slug
          ? `https://store.epicgames.com/en-US/p/${encodeURIComponent(
              String(slug).replace(/\/home$/, "")
            )}`
          : `https://store.epicgames.com/en-US/browse?q=${encodeURIComponent(q)}`
      };
    })
    .filter(Boolean);

  if (directOffers.length > 0) return directOffers;

  return queryCheapSharkStore(25, "epic", "Epic (CheapShark)", q);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${PORT}`);

  if (url.pathname === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  if (RELAY_TOKEN) {
    const auth = req.headers.authorization || "";
    if (auth !== `Bearer ${RELAY_TOKEN}`) {
      return sendJson(res, 401, { error: "Unauthorized" });
    }
  }

  if (url.pathname === "/debug") {
    const store = (url.searchParams.get("store") || "").toLowerCase();
    const q = (url.searchParams.get("q") || "Witcher").trim().slice(0, 100);

    if (store === "gog") {
      const gogUrl = `https://catalog.gog.com/v1/catalog?limit=15&order=desc:score&productType=in:game&query=${encodeURIComponent(
        q
      )}&country=US&currency=USD&locale=en-US`;
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8500);
      try {
        const r = await fetch(gogUrl, {
          headers: { ...HEADERS, Referer: "https://www.gog.com/en/games" },
          signal: ctl.signal
        });
        const text = await r.text();
        const idx = text.indexOf('"price"');
        const snippet =
          idx > -1
            ? text.slice(Math.max(0, idx - 40), idx + 220)
            : text.slice(0, 800);
        return sendJson(res, 200, {
          store: "gog",
          status: r.status,
          hasPriceKey: idx > -1,
          sample: snippet
        });
      } catch (e) {
        return sendJson(res, 200, { store: "gog", error: String(e) });
      } finally {
        clearTimeout(t);
      }
    }

    if (store === "epic") {
      const csUrl = `https://www.cheapshark.com/api/1.0/deals?storeID=25&title=${encodeURIComponent(
        q
      )}&pageSize=5`;
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8500);
      try {
        const r = await fetch(csUrl, {
          headers: { ...HEADERS, Referer: "https://www.cheapshark.com/" },
          signal: ctl.signal
        });
        const text = await r.text();
        return sendJson(res, 200, {
          store: "epic-cheapshark",
          status: r.status,
          sample: text.slice(0, 800)
        });
      } catch (e) {
        return sendJson(res, 200, { store: "epic-cheapshark", error: String(e) });
      } finally {
        clearTimeout(t);
      }
    }
  }

  if (url.pathname !== "/relay") {
    return sendJson(res, 404, { error: "Not found" });
  }

  const store = (url.searchParams.get("store") || "").toLowerCase();
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  if (!q || (store !== "gog" && store !== "epic")) {
    return sendJson(res, 400, { offers: [] });
  }

  const key = `${store}:${q.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return sendJson(res, 200, { offers: hit.offers, cached: true });
  }

  const offers = store === "gog" ? await queryGog(q) : await queryEpic(q);
  cache.set(key, { at: Date.now(), offers });
  return sendJson(res, 200, { offers, cached: false });
});

server.listen(PORT, () => {
  console.log(`Loot relay listening on port ${PORT}`);
});
