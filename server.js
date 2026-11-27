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
