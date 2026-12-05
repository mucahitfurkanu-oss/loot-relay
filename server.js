import http from "node:http";
import zlib from "node:zlib";

const PORT = process.env.PORT || 3000;
const VER = "v36-xbox";
const STORES = ["steam", "xbox", "epic", "gog"];
const TTL_MS = 10 * 60 * 1000;
const FX_BUFFER = 1.035;
const FALLBACK_USD_TRY = 50.74;
const FALLBACK_EUR_TRY = 55.68;

// Yedek liste: site adresine ulaşılamazsa bunlar kullanılır
const QUERIES = [
  "Marvel's Spider-Man 2", "Resident Evil Requiem", "Forza Horizon 6", "Crimson Desert", "007 First Light",
  "EA SPORTS FC 27", "Battlefield 6", "Dying Light: The Beast", "DOOM: The Dark Ages", "Kingdom Come: Deliverance II",
  "Assassin's Creed Shadows", "God of War Ragnarök", "Final Fantasy VII Rebirth", "Alan Wake 2", "Hogwarts Legacy",
  "Resident Evil 4", "Elden Ring", "Baldur's Gate 3", "The Witcher 3 Remastered", "Cyberpunk 2077",
  "ARC Raiders", "Clair Obscur: Expedition 33", "Hollow Knight: Silksong", "Black Myth: Wukong", "Monster Hunter Wilds",
  "Split Fiction", "HELLDIVERS 2", "Elden Ring Nightreign", "Borderlands 4", "Silent Hill f",
  "Mafia: The Old Country", "Metal Gear Solid Delta: Snake Eater", "Red Dead Redemption 2", "Grand Theft Auto V", "Control Resonant",
  "Resonance: A Plague Tale Legacy", "High on Life 2", "The Outer Worlds 2", "South of Midnight", "The Alters",
  "WUCHANG: Fallen Feathers", "Like a Dragon: Pirate Yakuza in Hawaii", "The Last of Us Part II Remastered", "EA SPORTS FC 26", "Frostpunk 2",
  "Senua's Saga: Hellblade II", "Diablo IV", "Star Wars Jedi: Survivor", "Dead Space", "Cities: Skylines II",
  "Mortal Kombat 1", "Assassin's Creed Mirage", "Dead Island 2", "Marvel's Spider-Man Remastered", "Marvel's Spider-Man: Miles Morales",
  "Ghostrunner 2", "Dying Light 2 Stay Human", "Need for Speed Unbound", "The Callisto Protocol", "Sifu",
  "Ghostwire: Tokyo", "Resident Evil Village", "Deathloop", "Assassin's Creed Valhalla", "Watch Dogs: Legion",
  "Death Stranding", "Resident Evil 3", "Call of Duty: Modern Warfare", "Control", "Resident Evil 2",
  "Anno 1800", "Civilization VI", "Rise of the Tomb Raider", "The Witcher 3: Wild Hunt", "Batman: Arkham Knight"
];

// Mağazalarda farklı adla geçen oyunlar
const SEARCH_ALIASES = { "The Witcher 3 Remastered": "The Witcher 3: Wild Hunt" };
// ---- Ayarlar (Render > Environment) ----
const SITE_URL = String(process.env.SITE_URL || "").trim().replace(/\/+$/, ""); // ör. https://siten.workers.dev
const POOL_SIZE = Math.min(1000, Math.max(50, Number(process.env.POOL_SIZE) || 450)); // fiyatı hazır tutulacak oyun sayısı
const POOL_GAP_MS = Number(process.env.POOL_GAP_MS || 2500); // mağazaları yormamak için oyunlar arası bekleme
const POOL_REFRESH_MS = 30 * 60 * 1000;
const PRIORITY_COUNT = 100;                    // listenin başındaki oyunlar her turda yenilenir
const STALE_MS = 6 * 60 * 60 * 1000;           // bundan eski fiyat gösterilmez
const TITLES_TTL_MS = 24 * 60 * 60 * 1000;     // oyun listesi günde bir yenilenir
const TITLES_RETRY_MS = 30 * 60 * 1000;
const RATE_LIMIT_BACKOFF_MS = 15 * 60 * 1000;  // 429 veren mağazaya ara verilir

const STOP_WORDS = new Set(["the", "of", "and", "a", "an", "for", "to", "in", "on", "at"]);

const BLOCKED_WORDS = new Set([
  "hentai", "hacker", "deadrock", "simulator", "sim", "tycoon", "manager",
  "wallpaper", "wallpapers", "theme", "avatar", "avatars", "soundtrack", "ost",
  "artbook", "demo", "playtest", "beta", "dlc", "expansion", "season", "pass",
  "upgrade", "pack", "bundle", "collection", "kombat", "phantom", "liberty",
  "witcher 1", "witcher 2", "red dead redemption 1", "red dead revolver",
  "cyberpunk 2020", "cyberpunk red"
]);

const cache = new Map();
const EMPTY_TTL_MS = 60 * 1000; // boş/başarısız sonuç kısa süre saklanır
const MAX_CACHE = 1500;
const EPIC_BACKOFF_MS = 6 * 60 * 60 * 1000; // 403 sonrası Epic bu süre sorgulanmaz
let epicBlockedUntil = 0;
const lastErrors = {}; // hangi sitenin ne hata verdiği, /health içinde görünür
const hostPause = {};  // mağaza adresi -> bu zamana kadar istek atılmaz
const STORE_HOSTS = { steam: "store.steampowered.com", xbox: "displaycatalog.mp.microsoft.com", epic: "store.epicgames.com", gog: "catalog.gog.com" };
const isPaused = (store) => (hostPause[STORE_HOSTS[store]] || 0) > Date.now() || (store === "epic" && epicBlockedUntil > Date.now());

function noteError(url, reason) {
  const host = new URL(url).hostname;
  lastErrors[host] = { reason, at: new Date().toISOString(), url: String(url).slice(0, 300) };
  console.warn("Alınamadı:", host, reason);
}

function norm(s) {
  return String(s || "")
    .replace(/[™®©]/g, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function coreTokens(text) {
  return norm(text)
    .split(" ")
    .filter((t) => t && !STOP_WORDS.has(t));
}

function isExactOrCoreGameMatch(query, found) {
  const qNorm = norm(query);
  const fNorm = norm(found);
  if (!qNorm || !fNorm) return false;
  // "Complete Season" gibi yalnızca sürüm eki farklı olan adlar aynı oyundur
  const tier = gogMatchTier(query, { title: found });
  if (tier === 0 || tier === 1) return true;

  const qTokens = coreTokens(query);
  const fTokens = coreTokens(found);
  if (!qTokens.length || !fTokens.length) return false;

  for (const qt of qTokens) {
    if (!fTokens.includes(qt)) return false;
  }

  const allowedExtras = new Set([
    "edition", "standard", "game", "year", "goty", "complete", "definitive",
    "ultimate", "deluxe", "royal", "gold", "legendary", "premium", "enhanced",
    "remastered", "pc", "windows", "tr", "global", "base"
  ]);

  for (const ft of fTokens) {
    if (qTokens.includes(ft)) continue;
    if (BLOCKED_WORDS.has(ft)) return false;
    if (!allowedExtras.has(ft)) return false;
  }

  const qNums = qTokens.filter((t) => /^\d+$/.test(t));
  const fNums = fTokens.filter((t) => /^\d+$/.test(t));
  if (qNums.some((n) => !fNums.includes(n))) return false;
  if (fNums.some((n) => !qNums.includes(n))) return false;

  return true;
}

async function fetchText(url, headers = {}, timeoutMs = 7500) {
  const host = new URL(url).hostname;
  if ((hostPause[host] || 0) > Date.now()) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/html, */*",
        "Accept-Language": "en-US,en;q=0.9,tr-TR;q=0.8,tr;q=0.7",
        ...headers
      }
    });
    if (!res.ok) {
      noteError(url, "HTTP " + res.status);
      if (res.status === 429) hostPause[host] = Date.now() + RATE_LIMIT_BACKOFF_MS;
      if (res.status === 403 && new URL(url).hostname === "store.epicgames.com") {
        epicBlockedUntil = Date.now() + EPIC_BACKOFF_MS;
      }
      return null;
    }
    return await res.text();
  } catch (e) {
    noteError(url, e.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, headers = {}, timeoutMs = 7500) {
  const txt = await fetchText(url, headers, timeoutMs);
  if (!txt) return null;
  try {
    return JSON.parse(txt);
  } catch {
    return null;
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

function buildOffer({ s, title, currency, amount, origAmount, url, fx }) {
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

  const disc =
    Number.isFinite(origAmount) && origAmount > 0 && amount < origAmount
      ? Math.round(((origAmount - amount) / origAmount) * 100)
      : 0;

  return {
    s,
    title,
    fxMode: cur === "TRY" ? "direct-try" : "usd-fx",
    tl: Number(tl.toFixed(2)),
    usd: Number(usd.toFixed(2)),
    eur: Number((tl / fx.eurTry).toFixed(2)),
    d: disc,
    url
  };
}

function candidateQueries(q) {
  const cleaned = String(q || "")
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/(:|\s[–—-]\s).*$/, "")
    .trim();
  return Array.from(new Set([q, cleaned].filter((x) => x && x.length >= 2)));
}

// ---- Steam paketleri ----
// Bazı oyunlarda (1. bölümü ücretsiz olanlar gibi) tam sürüm yalnızca paket olarak satılır
// ve mağaza arama API'sinde fiyatı çıkmaz. Arama sayfasındaki paket satırları okunur.
function steamSearchUrl(term) {
  return "https://store.steampowered.com/search/results/?term=" + encodeURIComponent(term) +
    "&cc=TR&l=english&start=0&count=50&ignore_preferences=1&infinite=1";
}

function parseSteamPackRows(html) {
  const rows = [];
  const rx = /<a\s([^>]*data-ds-(?:bundleid|packageid)="\d+[^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(String(html || ""))) !== null) {
    const attrs = m[1], block = m[2];
    const name = ((block.match(/<span class="title">([\s\S]*?)<\/span>/i) || [])[1] || "")
      .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
    const cents = Number((block.match(/data-price-final="(\d+)"/i) || [])[1]);
    const text = ((block.match(/discount_final_price[^"]*">([^<]*)</i) || [])[1] || "").trim();
    const currency = /TL|₺/.test(text) ? "TRY" : (text.includes("$") ? "USD" : "");
    const url = (attrs.match(/href="(https:\/\/store\.steampowered\.com\/(?:bundle|sub)\/\d+)/i) || [])[1];
    if (!name || !url || !currency || !(cents > 0)) continue;
    const disc = Number((block.match(/data-discount="(\d+)"/i) || block.match(/discount_pct">-(\d+)%/i) || [])[1]) || 0;
    rows.push({ name, url: url + "/", amount: cents / 100, currency, disc });
  }
  return rows;
}

// Arama sayfasında çıkmayan paketlerin kimlikleri
const STEAM_BUNDLES = { "life is strange 2": "16140" };

function steamBundleUrl(id) {
  return "https://store.steampowered.com/actions/ajaxresolvebundles?bundleids=" + id + "&cc=TR&l=english";
}

function parseSteamBundle(data) {
  const b = Array.isArray(data) ? data[0] : null;
  if (!b || !b.bundleid) return null;
  const text = String(b.formatted_final_price || "");
  const currency = /TL|₺/.test(text) ? "TRY" : (text.includes("$") ? "USD" : "");
  const cents = Number(b.final_price);
  const amount = cents > 0 ? cents / 100 : parseMoneyNumber(text);
  if (!currency || !(amount > 0)) return null;
  return {
    name: String(b.name || ""),
    url: "https://store.steampowered.com/bundle/" + encodeURIComponent(b.bundleid) + "/",
    amount,
    currency,
    disc: Number(b.discount_percent) || 0
  };
}

async function querySteamPack(q, fx) {
  const bundleId = STEAM_BUNDLES[norm(q)];
  const known = bundleId ? parseSteamBundle(await fetchJson(steamBundleUrl(bundleId))) : null;
  const data = await fetchJson(steamSearchUrl(q));
  return parseSteamPackRows(data?.results_html)
    .filter((r) => gogMatchTier(q, { title: r.name }) >= 0)
    .concat(known ? [known] : [])
    .map((r) => buildOffer({
      s: "steam",
      title: `${r.name} • Steam (paket)`,
      currency: r.currency,
      amount: r.amount,
      origAmount: r.disc > 0 && r.disc < 100 ? r.amount / (1 - r.disc / 100) : r.amount,
      url: r.url,
      fx
    }))
    .filter(Boolean)
    .sort((a, b) => a.tl - b.tl)
    .slice(0, 1);
}

async function querySteam(q, fx) {
  for (const term of candidateQueries(q)) {
    const data = await fetchJson(
      "https://store.steampowered.com/api/storesearch/?l=turkish&cc=TR&term=" + encodeURIComponent(term)
    );
    const items = Array.isArray(data?.items) ? data.items : [];
    const offers = items
      .filter((it) => it?.price && isExactOrCoreGameMatch(q, it.name))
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
    if (offers.some((o) => o.tl > 0)) return offers.slice(0, 1);
  }
  return querySteamPack(q, fx);
}

// Microsoft aramasının bulamayabildiği oyunlar için doğrulanmış ürün kimlikleri
const XBOX_PRODUCTS = { "south park the fractured but whole": ["9PJNXM82ZX47"] };

// Mağaza adındaki platform, yıl ve sürüm eklerini atar (Türkçe sürüm adları dahil)
const XBOX_EDITION_WORDS = "(?:standart|standard|dijital|digital|deluxe|lüks|altın|gold|ultimate|premium|vault|launch|complete|tam|yılın oyunu|game of the year|goty|cross[- ]?gen|pc)";
const XBOX_TAIL = new RegExp("\\s*(?:\\((?:pc|windows|\\d{4})\\)|[-–:]\\s*(?:" + XBOX_EDITION_WORDS + "(?:\\s+[a-zçğıöşü]+){0,2}?\\s*(?:edition|bundle|sürüm[a-zçğıöşü]*|paket[a-zçğıöşü]*)?)|[-–:]?\\s*(?:for\\s+)?windows(?:\\s*1[01])?(?:\\s+edition)?|for\\s+pc)\\s*$", "i");
const XBOX_ADDON_RE = /upgrade|yükselt|\bdlc\b|add-?on|ek paket|eklenti|soundtrack|ses kaydı|season pass|sezon geçişi|expansion|genişleme|cosmetic|kozmetik|currency|points|puan paketi|credits|bonus content/i;
function xboxTitle(t) {
  let out = String(t || "").replace(/[™®©]/g, "");
  for (let i = 0; i < 4; i++) {
    const next = out.replace(XBOX_TAIL, "");
    if (next === out || !next.trim()) break;
    out = next;
  }
  return out.trim();
}

async function queryXbox(q, fx) {
  let known = XBOX_PRODUCTS[gogKey(q).key] || [];
  const variants = [
    "market=TR&languages=tr-TR&productFamilyNames=Games",
    "market=US&languages=en-US&productFamilyNames=Games",
    "market=TR&languages=en-US"
  ];
  const terms = candidateQueries(q);
  const plan = [];
  variants.forEach((v, i) => (i === 0 ? terms : terms.slice(0, 2)).forEach((t) => plan.push([v, t])));
  for (const [variant, term] of plan) {
    const auto = await fetchJson(
      "https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?" + variant + "&query=" + encodeURIComponent(term)
    );
    const ids = Array.from(
      new Set(
        known.concat(
          (auto?.Results || [])
            .flatMap((r) => r.Products || [])
            .filter((p) => p?.ProductId && !XBOX_ADDON_RE.test(p.Title || "") && isExactOrCoreGameMatch(q, xboxTitle(p.Title)))
            .map((p) => p.ProductId)
        )
      )
    ).slice(0, 8);
    known = [];
    if (!ids.length) continue;

    const det = await fetchJson(
      "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=" +
        encodeURIComponent(ids.join(",")) +
        "&market=TR&languages=tr-TR"
    );
    const offers = [];
    for (const prod of det?.Products || []) {
      const title = prod?.LocalizedProperties?.[0]?.ProductTitle || q;
      if (XBOX_ADDON_RE.test(title || "") || !isExactOrCoreGameMatch(q, xboxTitle(title))) continue;
      for (const sku of prod?.DisplaySkuAvailabilities || []) {
        if (sku?.Sku?.SkuType && sku.Sku.SkuType !== "full") continue;
        for (const av of sku?.Availabilities || []) {
          const plats = av?.Conditions?.ClientConditions?.AllowedPlatforms || [];
          const isPc = plats.some((pl) => pl.PlatformName === "Windows.Desktop" || pl.PlatformName === "Windows.Universal");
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
    if (offers.length) return offers.slice(0, 1);
  }
  return [];
}

function parseMoneyNumber(raw) {
  if (raw == null) return NaN;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw === "object") return parseMoneyNumber(raw.amount);
  const s = String(raw).replace(/[^\d.,-]/g, "").trim();
  if (!s) return NaN;
  if (s.includes(",") && s.includes(".")) {
    const lastComma = s.lastIndexOf(",");
    const lastDot = s.lastIndexOf(".");
    return Number(lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""));
  }
  if (s.includes(",")) {
    const parts = s.split(",");
    return Number(parts[parts.length - 1].length <= 2 ? s.replace(",", ".") : s.replace(/,/g, ""));
  }
  return Number(s);
}

function extractGogPrice(prod, fallbackCurrency) {
  const price = prod?.price && typeof prod.price === "object" ? prod.price : {};
  const finalRaw =
    price.finalMoney ??
    price.finalAmount ??
    price.final ??
    price.amount ??
    prod?.price;
  const baseRaw =
    price.baseMoney ??
    price.baseAmount ??
    price.base ??
    price.originalAmount ??
    null;

  const amount = parseMoneyNumber(finalRaw);
  const origAmount = parseMoneyNumber(baseRaw);
  const hint = `${String(finalRaw || "")} ${String(baseRaw || "")} ${String(price.currency || "")}`;
  let currency = String(price.finalMoney?.currency || price.currency || price.currencyCode || "").toUpperCase();
  if (!currency) {
    if (hint.includes("₺") || /TRY/i.test(hint)) currency = "TRY";
    else if (hint.includes("€") || /EUR/i.test(hint)) currency = "EUR";
    else if (hint.includes("$") || /USD/i.test(hint)) currency = "USD";
    else currency = fallbackCurrency || "USD";
  }

  return { amount, origAmount, currency };
}

// ---- GOG ad eşleştirmesi ----
// Sürüm ekleri (Complete Season, GOTY Edition...) atıldıktan sonra adlar BİREBİR aynı olmalı.
// Böylece DLC, sezon bileti, müzik paketi ve devam oyunları kendiliğinden elenir.
const GOG_PREFIX = /^(the|sid meiers|tom clancys|marvels) /;
const GOG_EDITION_TAIL = / (the complete first season|complete first season|the complete season|complete season|the final cut|the directors cut|game of the year edition|game of the year|goty edition|goty|(digital deluxe|deluxe|ultimate|complete|definitive|gold|royal|legendary|premium|enhanced|special|anniversary|standard|collectors|classic) edition|directors cut|final cut|digital deluxe|deluxe|ultimate|complete|definitive|enhanced|gold|classic|standard|edition|hd)$/;
const GOG_REMASTER_TAIL = / (remastered|remaster)$/;
const GOG_ROMAN = { ii: "2", iii: "3", iv: "4", vi: "6", vii: "7", viii: "8", ix: "9" };
const GOG_ALIASES = { "the witcher 3 remastered": "The Witcher 3: Wild Hunt" };

function gogKey(name) {
  let s = norm(String(name || "").replace(/&/g, " and "))
    .split(" ").map(w => GOG_ROMAN[w] || w).join(" ");
  while (GOG_PREFIX.test(s)) s = s.replace(GOG_PREFIX, "");
  let remaster = false;
  for (;;) {
    if (GOG_REMASTER_TAIL.test(s)) { remaster = true; s = s.replace(GOG_REMASTER_TAIL, ""); }
    else if (GOG_EDITION_TAIL.test(s)) s = s.replace(GOG_EDITION_TAIL, "");
    else break;
  }
  return { key: s, remaster };
}

// 0: birebir ad, 1: başka sürüm adı, 2: yalnızca remaster hâli, -1: farklı ürün
function gogMatchTier(query, product) {
  if (!product || !product.title) return -1;
  const type = String(product.productType || "").toLowerCase();
  if (type && type !== "game" && type !== "pack") return -1;
  const wanted = GOG_ALIASES[norm(query)] || query;
  const q = gogKey(wanted);
  const f = gogKey(product.title);
  if (!q.key || q.key !== f.key) return -1;
  if (q.remaster && !f.remaster) return -1;
  if (norm(product.title) === norm(wanted)) return 0;
  return !q.remaster && f.remaster ? 2 : 1;
}

// Tam sürümler arasından en ucuzu; yoksa remaster sürümü
function pickGogOffer(query, products, toOffer) {
  const found = products
    .map(p => ({ tier: gogMatchTier(query, p), p }))
    .filter(x => x.tier >= 0)
    .map(x => ({ tier: x.tier, offer: toOffer(x.p) }))
    .filter(x => x.offer);
  const main = found.filter(x => x.tier < 2);
  return (main.length ? main : found).map(x => x.offer).sort((a, b) => a.tl - b.tl).slice(0, 1);
}

function gogTerms(list, title) {
  const wanted = GOG_ALIASES[norm(title)] || title;
  const short = String(wanted).replace(/[™®©]/g, "").replace(/(:|\s[–—-]\s).*$/, "").trim();
  return Array.from(new Set([wanted].concat(list, short).filter(x => x && x.length >= 2))).slice(0, 4);
}

async function queryGog(q, fx) {
  for (const term of gogTerms(candidateQueries(q), q)) {
    // Önce Türkiye mağazasının TL fiyatı; yanıt gelmezse USD yedeği
    const urls = ["TRY", "USD"].map((cur) => ({
      url:
        "https://catalog.gog.com/v1/catalog?limit=48&order=desc:score&productType=in:game,pack&query=" +
        encodeURIComponent("like:" + term) +
        "&countryCode=TR&currencyCode=" + cur + "&locale=en-US",
      cur
    }));

    for (const cfg of urls) {
      const data = await fetchJson(cfg.url);
      const prods = Array.isArray(data?.products)
        ? data.products
        : Array.isArray(data?.items)
          ? data.items
          : [];

      const offers = pickGogOffer(q, prods, (p) => {
        const { amount, origAmount, currency } = extractGogPrice(p, cfg.cur);
        const slug = p.slug
          ? `https://www.gog.com/en/game/${encodeURIComponent(p.slug)}`
          : `https://www.gog.com/en/games?query=${encodeURIComponent(term)}`;
        return buildOffer({
          s: "gog",
          title: `${p.title} • GOG`,
          currency,
          amount,
          origAmount,
          url: slug,
          fx
        });
      });
      if (offers.length) return offers.slice(0, 1);
    }
  }
  return [];
}

function epicElementsFromData(data) {
  const list = data?.data?.Catalog?.searchStore?.elements ?? data?.Catalog?.searchStore?.elements;
  return Array.isArray(list) ? list.filter(Boolean) : [];
}

async function queryEpic(q, fx) {
  const hashes = [
    "7d54399ad8b8b5538bc2d93ee66b07014432b5488945cda35fe0b1fc70eea83a",
    "6b0541b5d972785562956192030c015984341572592169648604986214072984"
  ];

  for (const term of candidateQueries(q)) {
    for (const sha256Hash of hashes) {
      if (Date.now() < epicBlockedUntil) return [];
      const vars = {
        allowCountries: "US",
        category: "games/edition/base|software/game|games/edition",
        count: 25,
        country: "US",
        keywords: term,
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
      const data = await fetchJson(u, {
        Origin: "https://store.epicgames.com",
        Referer: "https://store.epicgames.com/"
      });
      const list = epicElementsFromData(data);
      if (!list.length) continue;

      const offers = list
        .filter((el) => el?.title && el?.price?.totalPrice && isExactOrCoreGameMatch(q, el.title))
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
              : `https://store.epicgames.com/en-US/browse?q=${encodeURIComponent(term)}`;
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
      if (offers.length) return offers.slice(0, 1);
    }
  }
  return [];
}

async function getStoreOffers(store, q) {
  const key = `${store}:${norm(q)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.val.length ? TTL_MS : EMPTY_TTL_MS)) return hit.val;

  const fx = await getFxRates();
  let offers = [];
  if (store === "steam") offers = await querySteam(q, fx);
  else if (store === "xbox") offers = await queryXbox(q, fx);
  else if (store === "gog") offers = await queryGog(q, fx);
  else if (store === "epic") offers = await queryEpic(q, fx);

  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), val: offers });
  return offers;
}

let epicTurn = Promise.resolve();

// ---- Oyun listesi: sitenin kataloğundan otomatik alınır ----
let titles = QUERIES.slice(0, POOL_SIZE);
let titlesFrom = "yedek liste";
let titlesNextAt = 0;

async function siteJson(path) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(SITE_URL + path, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) { noteError(SITE_URL + path, "HTTP " + res.status); return null; }
    return await res.json();
  } catch (e) {
    noteError(SITE_URL + path, e.name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function refreshTitles() {
  if (!SITE_URL || Date.now() < titlesNextAt) return;
  titlesNextAt = Date.now() + TITLES_RETRY_MS;
  const found = new Map();
  const add = (data) => (data?.items || []).forEach((g) => {
    const t = String(g?.title || "").trim().slice(0, 120);
    if (norm(t) && !found.has(norm(t)) && found.size < POOL_SIZE) found.set(norm(t), t);
  });
  let complete = true;
  // Sitenin takip listesi: ilk sayfa + kategorilerin başındaki oyunlar
  const tracked = await siteJson("/api/titles");
  if (tracked?.titles?.length) add({ items: tracked.titles.map((title) => ({ title })) });
  else complete = false;
  for (let page = 1; page <= 20 && found.size < POOL_SIZE; page++) {
    const data = await siteJson("/api/catalog?page=" + page);
    if (!data?.items?.length) { complete = false; break; }
    add(data);
    for (let part = 1; part < (data.parts || 1); part++) {
      const more = await siteJson("/api/catalog?page=" + page + "&part=" + part);
      if (!more) complete = false;
      add(more);
    }
    if (!data.hasMore) break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (!found.size) return;
  // Site listesi eksik kalırsa yedek listeyle tamamlanır
  if (!complete) QUERIES.forEach((t) => add({ items: [{ title: t }] }));
  titles = Array.from(found.values());
  titlesFrom = complete ? "site" : "site (eksik) + yedek";
  if (complete) titlesNextAt = Date.now() + TITLES_TTL_MS;
  const keep = new Set(titles);
  for (const key of poolMap.keys()) if (!keep.has(key)) poolMap.delete(key);
}

// ---- Fiyat havuzu: fiyatlar tek tek toplanır, hazır olan oyun hemen /pool içinde görünür ----
const poolMap = new Map();
const tried = new Set(); // en az bir kez sorgulananlar
let half = 0;

// Her turda: öncelikli oyunlar + hiç sorgulanmamışlar + kalanların yarısı
function cycleList() {
  return titles.filter((t, i) => i < PRIORITY_COUNT || !tried.has(t) || i % 2 === half);
}

async function updateTitle(q) {
  const term = (SEARCH_ALIASES[q] || q).replace(/[™®©]/g, "").trim();
  const prev = poolMap.get(q);
  const results = await Promise.all(STORES.map((store) => {
    // Ara verilen mağazanın eski fiyatı bir süre daha korunur
    if (isPaused(store)) {
      return Promise.resolve(prev && Date.now() - Date.parse(prev.updatedAt) < STALE_MS ? prev.offers.filter((o) => o.s === store) : []);
    }
    return getStoreOffers(store, term);
  }));
  const offers = results.flat();
  tried.add(q);
  if (offers.length) poolMap.set(q, { query: q, offers, updatedAt: new Date().toISOString() });
}

async function buildPool() {
  await refreshTitles();
  const list = cycleList();
  half = 1 - half;
  for (const q of list) {
    // Steam ara verdiyse tur bekletilir
    while (isPaused("steam")) await new Promise((r) => setTimeout(r, 60 * 1000));
    try { await updateTitle(q); } catch (e) { console.error("Oyun alınamadı", q, e); }
    await new Promise((r) => setTimeout(r, POOL_GAP_MS));
  }
  for (const [key, item] of poolMap) {
    if (Date.now() - Date.parse(item.updatedAt) > STALE_MS) poolMap.delete(key);
  }
}

// Havuz arka planda hazırlanır; /pool isteği beklemeden son hali döndürür
let poolRefresh = null;
let lastRefresh = 0;
function refreshPool() {
  if (!poolRefresh && Date.now() - lastRefresh >= POOL_REFRESH_MS) {
    poolRefresh = buildPool()
      .then(() => { lastRefresh = Date.now(); })
      .catch((e) => console.error("Havuz hatası", e))
      .finally(() => { poolRefresh = null; });
  }
  return poolRefresh;
}

function sendJson(res, code, body) {
  let data = Buffer.from(JSON.stringify(body));
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Vary": "Accept-Encoding"
  };
  if (data.length > 2048 && /\bgzip\b/.test(res.req?.headers["accept-encoding"] || "")) {
    data = zlib.gzipSync(data);
    headers["Content-Encoding"] = "gzip";
  }
  res.writeHead(code, headers);
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url || "/", "http://localhost:" + PORT);
  if (u.pathname === "/health") {
    return sendJson(res, 200, {
      ok: true, ver: VER, stores: STORES, queries: titles.length, poolSize: POOL_SIZE, listSource: titlesFrom,
      siteUrlSet: Boolean(SITE_URL), poolReady: poolMap.size > 0, pooled: poolMap.size, tried: tried.size,
      missing: titles.filter((t) => tried.has(t) && !poolMap.has(t)).slice(0, 30),
      paused: STORES.filter(isPaused), lastErrors
    });
  }
  if (u.pathname === "/pool") {
    refreshPool(); // bekletmeden yenile (önbellek gereksiz isteği önler)
    const items = Array.from(poolMap.values());
    const totalOffers = items.reduce((n, x) => n + x.offers.length, 0);
    return sendJson(res, 200, { ok: true, ver: VER, stores: STORES, count: items.length, totalOffers, items });
  }
  if (u.pathname === "/relay") {
    const store = (u.searchParams.get("store") || "").toLowerCase();
    const q = (u.searchParams.get("q") || "").trim().slice(0, 120);
    if (!STORES.includes(store)) return sendJson(res, 400, { offers: [], ver: VER });
    if (!q) return sendJson(res, 200, { offers: [], cached: true, ver: VER });
    const offers = await getStoreOffers(store, q);
    return sendJson(res, 200, { offers, cached: true, ver: VER });
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => {
  console.log("Listening", PORT, VER);
  refreshPool();
  setInterval(refreshPool, 60 * 1000);
});
