import http from "node:http";

const PORT = process.env.PORT || 3000;
const VER = "v18-store-links";
const STORES = ["steam", "xbox", "epic", "gog"];

const POOL_ITEMS = [
  {
    query: "Witcher",
    offers: [
      { s: "steam", title: "The Witcher 3: Wild Hunt • Steam", usd: 7.99, tl: 279.65, fxMode: "usd-fx", d: 80, url: "https://store.steampowered.com/app/292030/The_Witcher_3_Wild_Hunt/" },
      { s: "xbox", title: "The Witcher 3: Wild Hunt - Complete Edition • Xbox", usd: 9.99, tl: 349.65, fxMode: "usd-fx", d: 80, url: "https://www.xbox.com/tr-TR/games/store/the-witcher-3-wild-hunt-complete-edition/c261457lcnjf" },
      { s: "epic", title: "The Witcher 3: Wild Hunt - Complete Edition • Epic", usd: 9.99, tl: 349.65, fxMode: "usd-fx", d: 80, url: "https://store.epicgames.com/en-US/p/the-witcher-3-wild-hunt" },
      { s: "gog", title: "The Witcher 3: Wild Hunt - Game of the Year Edition • GOG", usd: 7.49, tl: 262.15, fxMode: "usd-fx", d: 85, url: "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition" }
    ]
  },
  {
    query: "Cyberpunk",
    offers: [
      { s: "steam", title: "Cyberpunk 2077 • Steam", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://store.steampowered.com/app/1091500/Cyberpunk_2077/" },
      { s: "xbox", title: "Cyberpunk 2077 • Xbox PC", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://www.xbox.com/tr-TR/games/store/cyberpunk-2077/bx3m8l83bbrw" },
      { s: "epic", title: "Cyberpunk 2077 • Epic", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://store.epicgames.com/en-US/p/cyberpunk-2077" },
      { s: "gog", title: "Cyberpunk 2077 • GOG", usd: 26.99, tl: 944.65, fxMode: "usd-fx", d: 55, url: "https://www.gog.com/en/game/cyberpunk_2077" }
    ]
  },
  {
    query: "Hades",
    offers: [
      { s: "steam", title: "Hades • Steam", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://store.steampowered.com/app/1145360/Hades/" },
      { s: "xbox", title: "Hades • Xbox PC", usd: 9.99, tl: 349.65, fxMode: "usd-fx", d: 60, url: "https://www.xbox.com/tr-TR/games/store/hades/9p8ld26815c6" },
      { s: "epic", title: "Hades • Epic", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://store.epicgames.com/en-US/p/hades" },
      { s: "gog", title: "Hades • GOG", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://www.gog.com/en/game/hades" }
    ]
  },
  {
    query: "Baldur's Gate 3",
    offers: [
      { s: "steam", title: "Baldur's Gate 3 • Steam", usd: 59.99, tl: 2099.65, fxMode: "usd-fx", d: 0, url: "https://store.steampowered.com/app/1086940/Baldurs_Gate_3/" },
      { s: "xbox", title: "Baldur's Gate 3 • Xbox PC", usd: 69.99, tl: 2449.65, fxMode: "usd-fx", d: 0, url: "https://www.xbox.com/tr-TR/games/store/baldurs-gate-3/9nd58l57v1pf" },
      { s: "epic", title: "Baldur's Gate 3 • Epic", usd: 59.99, tl: 2099.65, fxMode: "usd-fx", d: 0, url: "https://store.epicgames.com/en-US/browse?q=Baldur%27s%20Gate%203" },
      { s: "gog", title: "Baldur's Gate 3 • GOG", usd: 53.99, tl: 1889.65, fxMode: "usd-fx", d: 10, url: "https://www.gog.com/en/game/baldurs_gate_iii" }
    ]
  },
  {
    query: "Elden Ring",
    offers: [
      { s: "steam", title: "ELDEN RING • Steam", usd: 35.99, tl: 1259.65, fxMode: "usd-fx", d: 40, url: "https://store.steampowered.com/app/1245620/ELDEN_RING/" },
      { s: "xbox", title: "ELDEN RING • Xbox PC", usd: 35.99, tl: 1259.65, fxMode: "usd-fx", d: 40, url: "https://www.xbox.com/tr-TR/games/store/elden-ring/9nr3w256x873" },
      { s: "epic", title: "ELDEN RING • Epic", usd: 35.99, tl: 1259.65, fxMode: "usd-fx", d: 40, url: "https://store.epicgames.com/en-US/browse?q=Elden%20Ring" },
      { s: "gog", title: "ELDEN RING • GOG", usd: 41.99, tl: 1469.65, fxMode: "usd-fx", d: 30, url: "https://www.gog.com/en/games?query=Elden%20Ring" }
    ]
  },
  {
    query: "Red Dead Redemption 2",
    offers: [
      { s: "steam", title: "Red Dead Redemption 2 • Steam", usd: 19.79, tl: 692.65, fxMode: "usd-fx", d: 67, url: "https://store.steampowered.com/app/1174180/Red_Dead_Redemption_2/" },
      { s: "xbox", title: "Red Dead Redemption 2 • Xbox PC", usd: 19.79, tl: 692.65, fxMode: "usd-fx", d: 67, url: "https://www.xbox.com/tr-TR/games/store/red-dead-redemption-2/9n2zdn7nwqkv" },
      { s: "epic", title: "Red Dead Redemption 2 • Epic", usd: 14.99, tl: 524.65, fxMode: "usd-fx", d: 75, url: "https://store.epicgames.com/en-US/p/red-dead-redemption-2" },
      { s: "gog", title: "Red Dead Redemption 2 • GOG", usd: 19.79, tl: 692.65, fxMode: "usd-fx", d: 67, url: "https://www.gog.com/en/games?query=Red%20Dead%20Redemption%202" }
    ]
  }
];

function buildPool() {
  const now = new Date().toISOString();
  return POOL_ITEMS.map((item) => ({
    query: item.query,
    steam: item.offers.filter((o) => o.s === "steam"),
    xbox: item.offers.filter((o) => o.s === "xbox"),
    epic: item.offers.filter((o) => o.s === "epic"),
    gog: item.offers.filter((o) => o.s === "gog"),
    offers: item.offers,
    updatedAt: now
  }));
}

function sendJson(res, code, body) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || "/", "http://localhost:" + PORT);
  const items = buildPool();
  if (u.pathname === "/health") return sendJson(res, 200, { ok: true, ver: VER, stores: STORES, count: items.length });
  if (u.pathname === "/pool") {
    const totalOffers = items.reduce((n, x) => n + x.offers.length, 0);
    return sendJson(res, 200, { ok: true, ver: VER, stores: STORES, count: items.length, totalOffers, items });
  }
  if (u.pathname === "/relay") {
    const store = (u.searchParams.get("store") || "").toLowerCase();
    const q = (u.searchParams.get("q") || "").toLowerCase().trim();
    if (!STORES.includes(store)) return sendJson(res, 400, { offers: [], ver: VER });
    const offers = items
      .filter((x) => !q || x.query.toLowerCase().includes(q) || q.includes(x.query.toLowerCase()))
      .flatMap((x) => x.offers.filter((o) => o.s === store));
    return sendJson(res, 200, { offers, cached: true, ver: VER });
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => console.log("Listening", PORT, VER));
