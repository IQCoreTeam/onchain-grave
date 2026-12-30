# Onchain Graveyard

Nobody knows the day, so carve the stone first.

https://onchain-grave.web.app

A walkable pixel graveyard. A visitor writes an epitaph while still alive and it is inscribed on Solana through [IQ Labs](https://iqlabs.dev) code-in, for free. Nobody can edit or remove a stone afterwards, including us.

## How it works

- **Graves are rows of one on-chain table.** The site reads them straight from the chain through the IQ gateway, the newest hundred first and older ones as you walk down. There is no database of graves.
- **The gravedigger pays.** A small server holds one wallet and carves each stone with it, one per visitor address. When the wallet runs dry the yard asks for a donation, and the stone a visitor was writing is carved the moment SOL arrives.
- **Offerings are off chain.** Flowers, incense and soju are counters on the server. Plots change as they collect them: a wreath, flower beds, trees in bloom. A stone nobody visits for a week grows weeds.
- **Shared links show the stone.** A third service draws each grave as a picture for link previews.

## Layout

| Folder | What it is |
| --- | --- |
| `web/` | The site. Plain HTML, CSS and one canvas module. No build step, no framework. |
| `server/` | The gravedigger. Node, no framework, SQLite. Carves stones and counts offerings. |
| `og/` | Share cards. Python and Pillow. Holds no keys, only reads the public table. |

## Running it

```sh
cd server && npm install && npm start      # devnet by default, port 8791
cd web && python3 -m http.server 8790      # then open http://localhost:8790
```

On first start the server makes its own wallet in `server/data/` and prints the address. Send it a little devnet SOL and it creates the table before the first burial. `server/data/` is never committed: it holds the wallet key, the salt for visitor address hashes and the offerings database.

Tests: `cd server && npm test`.

Server settings, all optional environment variables: `RPC`, `GATEWAY`, `CORS_ORIGIN`, `PORT`, `DATA_DIR`, `MIN_BALANCE` (lamports below which the yard asks for donations), `DAILY_MAX` (burials per day).

## Hosting

The site is static, so it sits on Firebase Hosting: it is free, and for a free host the `web.app` link looks rather nice. `firebase deploy --only hosting` publishes `web/`.

The server and the card service run as two small containers behind a reverse proxy. The server trusts the proxy's visitor address header for the one stone per address rule, so it must only be reachable through that proxy.

## Privacy

Visitor addresses are stored only as salted hashes. What a visitor writes on a stone is public and permanent by design.

## Credits

- Tiles: "Forest / Graveyard tileset" by marionline, CC0
- Character: "16x16 Mage" by saint11, CC0
- Music: "Slow melancholic theme (C64 style)" by skrjablin, CC-BY 3.0 / CC0
- Font: Galmuri11 by Lee Minseo, SIL Open Font License 1.1 (`og/assets/Galmuri-OFL.md`)
