import http from "node:http";

const PORT = process.env.PORT || 3000;
const RELAY_TOKEN = process.env.RELAY_TOKEN || "";
const CACHE_TTL_MS = 10 * 60 * 1000;
const POOL_REFRESH_MS = 15 * 60 * 1000;
const RELAY_VERSION = "v15-all-stores-pool";
const SUPPORTED_STORES = ["steam", "xbox", "epic", "gog"];

const SEED_ITEMS = [
  {
    query: "Witcher",
    offers: [
      {
        s: "steam",
        title: "The Witcher 3: Wild Hunt • Steam",
        usd: 7.99,
        tl: 279.65,
        fxMode: "usd-fx",
        d: 80,
        url: "https://store.steampowered.com/app/292030/The_Witcher_3_Wild_Hunt/"
      },
      {
        s: "xbox",
        title: "The Witcher 3: Wild Hunt - Complete Edition • Xbox",
        usd: 9.99,
        tl: 349.65,
        fxMode: "usd-fx",
        d: 80,
        url: "https://www.xbox.com/games/store/the-witcher-3-wild-hunt-complete-edition/c261457lcnjf"
      },
      {
        s: "epic",
        title: "The Witcher 3: Wild Hunt - Complete Edition • Epic",
        usd: 9.99,
        tl: 349.65,
        fxMode: "usd-fx",
        d: 80,
        url: "https://store.epicgames.com/en-US/p/the-witcher-3-wild-hunt"
      },
      {
        s: "gog",
        title: "The Witcher 3: Wild Hunt - Game of the Year Edition • GOG",
        usd: 9.99,
        tl: 349.65,
        fxMode: "usd-fx",
        d: 80,
        url: "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition"
      }
    ]
  },
  {
    query: "Cyberpunk",
    offers: [
      {
        s: "steam",
        title: "Cyberpunk 2077 • Steam",
        usd: 29.99,
        tl: 1049.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://store.steampowered.com/app/1091500/Cyberpunk_2077/"
      },
      {
        s: "xbox",
        title: "Cyberpunk 2077 • Xbox",
        usd: 29.99,
        tl: 1049.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://www.xbox.com/games/store/cyberpunk-2077/bx3m8l83bbrw"
      },
      {
        s: "epic",
        title: "Cyberpunk 2077 • Epic",
        usd: 29.99,
        tl: 1049.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://store.epicgames.com/en-US/p/cyberpunk-2077"
      },
      {
        s: "gog",
        title: "Cyberpunk 2077 • GOG",
        usd: 29.99,
        tl: 1049.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://www.gog.com/en/game/cyberpunk_2077"
      }
    ]
  },
  {
    query: "Hades",
    offers: [
      {
        s: "steam",
        title: "Hades • Steam",
        usd: 8.74,
        tl: 305.9,
        fxMode: "usd-fx",
        d: 65,
        url: "https://store.steampowered.com/app/1145360/Hades/"
      },
      {
        s: "xbox",
        title: "Hades • Xbox",
        usd: 8.74,
        tl: 305.9,
        fxMode: "usd-fx",
        d: 65,
        url: "https://www.xbox.com/games/store/hades/9p8ld26815c6"
      },
      {
        s: "epic",
        title: "Hades • Epic",
        usd: 8.74,
        tl: 305.9,
        fxMode: "usd-fx",
        d: 65,
        url: "https://store.epicgames.com/en-US/p/hades"
      },
      {
        s: "gog",
        title: "Hades • GOG",
        usd: 8.74,
        tl: 305.9,
        fxMode: "usd-fx",
        d: 65,
        url: "https://www.gog.com/en/game/hades"
      }
    ]
  },
  {
    query: "Baldur's Gate 3",
    offers: [
      {
        s: "steam",
        title: "Baldur's Gate 3 • Steam",
        usd: 59.99,
        tl: 2099.65,
        fxMode: "usd-fx",
        d: 0,
        url: "https://store.steampowered.com/app/1086940/Baldurs_Gate_3/"
      },
      {
        s: "xbox",
        title: "Baldur's Gate 3 • Xbox",
        usd: 69.99,
        tl: 2449.65,
        fxMode: "usd-fx",
        d: 0,
        url: "https://www.xbox.com/games/store/baldurs-gate-3/9nd58l57v1pf"
      },
      {
        s: "gog",
        title: "Baldur's Gate 3 • GOG",
        usd: 59.99,
        tl: 2099.65,
        fxMode: "usd-fx",
        d: 0,
        url: "https://www.gog.com/en/game/baldurs_gate_iii"
      }
    ]
  },
  {
    query: "Elden Ring",
    offers: [
      {
        s: "steam",
        title: "ELDEN RING • Steam",
        usd: 35.99,
        tl: 1259.65,
        fxMode: "usd-fx",
        d: 40,
        url: "https://store.steampowered.com/app/1245620/ELDEN_RING/"
      },
      {
        s: "xbox",
        title: "ELDEN RING • Xbox",
        usd: 35.99,
        tl: 1259.65,
        fxMode: "usd-fx",
        d: 40,
        url: "https://www.xbox.com/games/store/elden-ring/9nr3w256x873"
      },
      {
        s: "epic",
        title: "ELDEN RING • Epic",
        usd: 35.99,
        tl: 1259.65,
        fxMode: "usd-fx",
        d: 40,
        url: "https://store.epicgames.com/en-US/browse?q=Elden%20Ring"
      }
    ]
  },
  {
    query: "Red Dead Redemption 2",
    offers: [
      {
        s: "steam",
        title: "Red Dead Redemption 2 • Steam",
        usd: 19.79,
        tl: 692.65,
        fxMode: "usd-fx",
        d: 67,
        url: "https://store.steampowered.com/app/1174180/Red_Dead_Redemption_2/"
      },
      {
        s: "xbox",
        title: "Red Dead Redemption 2 • Xbox",
        usd: 19.79,
        tl: 692.65,
        fxMode: "usd-fx",
        d: 67,
        url: "https://www.xbox.com/games/store/red-dead-redemption-2/9n2zdn7nwqkv"
      },
      {
        s: "epic",
        title: "Red Dead Redemption 2 • Epic",
        usd: 19.79,
        tl: 692.65,
        fxMode: "usd-fx",
        d: 67,
        url: "https://store.epicgames.com/en-US/p/red-dead-redemption-2"
      }
    ]
  },
  {
    query: "Grand Theft Auto V",
    offers: [
      {
        s: "steam",
        title: "Grand Theft Auto V • Steam",
        usd: 14.98,
        tl: 524.3,
        fxMode: "usd-fx",
        d: 50,
        url: "https://store.steampowered.com/app/271590/Grand_Theft_Auto_V/"
      },
      {
        s: "xbox",
        title: "Grand Theft Auto V (Xbox Series X|S) • Xbox",
        usd: 19.99,
        tl: 699.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://www.xbox.com/games/store/grand-theft-auto-v-xbox-series-xs/9nxmbhvvwz94"
      },
      {
        s: "epic",
        title: "Grand Theft Auto V: Premium Edition • Epic",
        usd: 14.98,
        tl: 524.3,
        fxMode: "usd-fx",
        d: 50,
        url: "https://store.epicgames.com/en-US/p/grand-theft-auto-v"
      }
    ]
  },
  {
    query: "God of War",
    offers: [
      {
        s: "steam",
        title: "God of War • Steam",
        usd: 24.99,
        tl: 874.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://store.steampowered.com/app/1593500/God_of_War/"
      },
      {
        s: "epic",
        title: "God of War • Epic",
        usd: 24.99,
        tl: 874.65,
        fxMode: "usd-fx",
        d: 50,
        url: "https://store.epicgames.com/en-US/p/god-of-war"
      }
    ]
  },
  {
    query: "Hogwarts Legacy",
    offers: [
      {
        s: "steam",
        title: "Hogwarts Legacy • Steam",
        usd: 17.99,
        tl: 629.65,
        fxMode: "usd-fx",
        d: 70,
        url: "https://store.steampowered.com/app/990080/Hogwarts_Legacy/"
      },
      {
        s: "xbox",
        title: "Hogwarts Legacy • Xbox",
        usd: 17.99,
        tl: 629.65,
        fxMode: "usd-fx",
        d: 70,
        url: "https://www.xbox.com/games/store/hogwarts-legacy/9mt8ptcjh068"
      },
      {
        s: "epic",
        title: "Hogwarts Legacy • Epic",
        usd: 17.99,
        tl: 629.65,
        fxMode: "usd-fx",
        d: 70,
        url: "https://store.epicgames.com/en-US/p/hogwarts-legacy"
      }
    ]
  },
  {
    query: "Alan Wake 2",
    offers: [
      {
        s: "xbox",
        title: "Alan Wake 2 • Xbox",
        usd: 34.99,
        tl: 1224.65,
        fxMode: "usd-fx",
        d: 30,
        url: "https://www.xbox.com/games/store/alan-wake-2/9n3f88z7x9k2"
      },
      {
        s: "epic",
        title: "Alan Wake 2 • Epic",
        usd: 34.99,
        tl: 1224.65,
        fxMode: "usd-fx",
        d: 30,
        url: "https://store.epicgames.com/en-US/p/alan-wake-2"
      }
    ]
  }
];

const cache = new Map();
const pool = new Map();
let lastPoolSyncAt = null;
let poolSyncInFlight = false;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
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
  const t = setTimeout(() => ctl.abort(), 7000);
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

function getStoreIdSet(store) {
  if (store === "steam") return new Set(["1"]);
  if (store === "xbox") return new Set(["11", "21", "33"]);
  if (store === "epic") return new Set(["25"]);
  return new Set(["31", "7"]);
}

function getStoreLabel(store) {
  if (store === "steam") return "Steam";
  if (store === "xbox") return "Xbox";
  if (store === "epic") return "Epic";
  return "GOG";
}

async function fetchLiveCheapSharkOffers(store, q) {
  const listUrl = `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(
    q
  )}&limit=10`;
  const games = await fetchJson(listUrl, {
    headers: { Referer: "https://www.cheapshark.com/" }
  });
  if (!Array.isArray(games) || games.length === 0) return [];

  const matched = games
    .filter((g) => {
      const name = String(g?.external || g?.title || "").trim();
      return Boolean(g?.gameID && name && isStrictTitleMatch(name, q));
    })
    .slice(0, 4);

  if (matched.length === 0) return [];

  const ids = matched.map((g) => g.gameID).join(",");
  const infoMap = await fetchJson(
    `https://www.cheapshark.com/api/1.0/games?ids=${encodeURIComponent(ids)}`,
    { headers: { Referer: "https://www.cheapshark.com/" } }
  );

  const targetIds = getStoreIdSet(store);
