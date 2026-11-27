import http from "node:http";

const PORT = process.env.PORT || 3000;
const VER = "v17-ultra-clean";
const STORES = ["steam", "xbox", "epic", "gog"];

const GAMES = [
  ["Witcher", "The Witcher 3: Wild Hunt", 7.99, 80],
  ["Cyberpunk", "Cyberpunk 2077", 29.99, 50],
  ["Hades", "Hades", 8.74, 65],
  ["Baldur's Gate 3", "Baldur's Gate 3", 59.99, 0],
  ["Elden Ring", "ELDEN RING", 35.99, 40],
  ["Red Dead Redemption 2", "Red Dead Redemption 2", 19.79, 67]
];

function buildPool() {
  return GAMES.map(([query, name, usd, d]) => {
    const offers = STORES.map((s) => ({
      s,
      title: name + " • " + s.toUpperCase(),
      usd,
      tl: Number((usd * 35).toFixed(2)),
      fxMode: "usd-fx",
      d,
      url: "https://store.steampowered.com/"
    }));
    return { query, offers, updatedAt: new Date().toISOString() };
  });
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
  if (u.pathname === "/health") return sendJson(res, 200, { ok: true, ver: VER, count: items.length });
  if (u.pathname === "/pool") {
    const totalOffers = items.reduce((n, x) => n + x.offers.length, 0);
    return sendJson(res, 200, { ok: true, ver: VER, count: items.length, totalOffers, items });
  }
  if (u.pathname === "/relay") {
    const store = (u.searchParams.get("store") || "").toLowerCase();
    const q = (u.searchParams.get("q") || "").toLowerCase();
    if (!STORES.includes(store)) return sendJson(res, 400, { offers: [], ver: VER });
    const offers = items
      .filter((x) => !q || x.query.toLowerCase().includes(q))
      .flatMap((x) => x.offers.filter((o) => o.s === store));
    return sendJson(res, 200, { offers, cached: true, ver: VER });
  }
  return sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => console.log("Listening", PORT, VER));
