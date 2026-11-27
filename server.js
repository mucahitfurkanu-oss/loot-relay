import http from "node:http";

const PORT = process.env.PORT || 3000;
const RELAY_VERSION = "v16-clean-pool";
const STORES = ["steam", "xbox", "epic", "gog"];

const POOL_DATA = [
  {
    query: "Witcher",
    offers: [
      { s: "steam", title: "The Witcher 3: Wild Hunt • Steam", usd: 7.99, tl: 279.65, fxMode: "usd-fx", d: 80, url: "https://store.steampowered.com/app/292030/The_Witcher_3_Wild_Hunt/" },
      { s: "xbox", title: "The Witcher 3: Wild Hunt - Complete Edition • Xbox", usd: 9.99, tl: 349.65, fxMode: "usd-fx", d: 80, url: "https://www.xbox.com/games/store/the-witcher-3-wild-hunt-complete-edition/c261457lcnjf" },
      { s: "epic", title: "The Witcher 3: Wild Hunt - Complete Edition • Epic", usd: 9.99, tl: 349.65, fxMode: "usd-fx", d: 80, url: "https://store.epicgames.com/en-US/p/the-witcher-3-wild-hunt" },
      { s: "gog", title: "The Witcher 3: Wild Hunt - GOTY • GOG", usd: 9.99, tl: 349.65, fxMode: "usd-fx", d: 80, url: "https://www.gog.com/en/game/the_witcher_3_wild_hunt_game_of_the_year_edition" }
    ]
  },
  {
    query: "Cyberpunk",
    offers: [
      { s: "steam", title: "Cyberpunk 2077 • Steam", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://store.steampowered.com/app/1091500/Cyberpunk_2077/" },
      { s: "xbox", title: "Cyberpunk 2077 • Xbox", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://www.xbox.com/games/store/cyberpunk-2077/bx3m8l83bbrw" },
      { s: "epic", title: "Cyberpunk 2077 • Epic", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://store.epicgames.com/en-US/p/cyberpunk-2077" },
      { s: "gog", title: "Cyberpunk 2077 • GOG", usd: 29.99, tl: 1049.65, fxMode: "usd-fx", d: 50, url: "https://www.gog.com/en/game/cyberpunk_2077" }
    ]
  },
  {
    query: "Hades",
    offers: [
      { s: "steam", title: "Hades • Steam", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://store.steampowered.com/app/1145360/Hades/" },
      { s: "xbox", title: "Hades • Xbox", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://www.xbox.com/games/store/hades/9p8ld26815c6" },
      { s: "epic", title: "Hades • Epic", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://store.epicgames.com/en-US/p/hades" },
      { s: "gog", title: "Hades • GOG", usd: 8.74, tl: 305.9, fxMode: "usd-fx", d: 65, url: "https://www.gog.com/en/game/hades" }
    ]
  },
  {
    query: "Baldur's Gate 3",
    offers: [
      { s: "steam", title: "Baldur's Gate 3 • Steam", usd: 59.99, tl: 2099.65, fxMode: "usd-fx", d: 0, url: "https://store.steampowered.com/app/1086940/Baldurs_Gate_3/" },
      { s: "xbox", title: "Baldur's Gate 3 • Xbox", usd: 69.99, tl: 2449.65, fxMode: "usd-fx", d: 0, url: "https://www.xbox.com/games/store/baldurs-gate-3/9nd58l57v1pf" },
      { s: "gog", title: "Baldur's Gate 3 • GOG", usd: 59.99, tl: 2099.65, fxMode: "usd-fx", d: 0, url: "https://www.gog.com/en/game/baldurs_gate_iii" }
    ]
  },
  {
    query: "Elden Ring",
    offers: [
      { s: "steam", title: "ELDEN RING • Steam", usd: 35.99, tl: 1259.65, fxMode: "usd-fx", d: 40, url: "https://store.steampowered.com/app/1245620/ELDEN_RING/" },
      { s: "xbox", title: "ELDEN RING • Xbox", usd: 35.99, tl: 1259.65, fxMode: "usd-fx", d: 40, url: "https://www.xbox.com/games/store/elden-ring/9nr3w256x873" },
      { s: "epic", title: "ELDEN RING • Epic", usd: 35.99, tl: 1259.65, fxMode: "usd-fx", d: 40, url: "https://store.epicgames.com/en-US/browse?q=Elden%20Ring" }
    ]
  },
  {
    query: "Red Dead Redemption 2",
    offers: [
      { s: "steam", title: "Red Dead Redemption 2 • Steam", usd: 19.79, tl: 692.65, fxMode: "usd-fx", d: 67, url: "https://store.steampowered.com/app/1174180/Red_Dead_Redemption_2/" },
      { s: "xbox", title: "Red Dead Redemption 2 • Xbox", usd: 19.79, tl: 692.65, fxMode: "usd-fx", d: 67, url: "https://www.xbox.com/games/store/red-dead-redemption-2/9n2zdn7nwqkv" },
      { s: "epic", title: "Red Dead Redemption 2 • Epic", usd: 19.79, tl: 692.65, fxMode: "usd-fx", d: 67, url: "https://store.epicgames.com/en-US/p/red-dead-redemption-2" }
    ]
  }
];

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

function getPoolItems() {
  const now = new Date().toISOString();
  return POOL_DATA.map((entry) => ({
    query: entry.query,
    steam: entry.offers.filter((o) => o.s === "steam"),
    xbox: entry
