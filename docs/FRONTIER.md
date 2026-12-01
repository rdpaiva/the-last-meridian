# Frontier phase 1

Accepted by Ryan and merged into local `main` on 2026-12-01.
The original `frontier-phase-1` branch is retained. Not pushed or deployed.

Multiplayer mission selection is one illustrated frontier with seven selectable
sectors, corresponding to the existing public arenas. Selecting a sector shows
its arena artwork, faction victory totals and a deployment button. The desert
planet is a visual landmark; The Canyon remains hidden. This is an illustrative
chart, not a new canon geography or a physical scale map.

## Local review

Use Node 22.13 or newer; the repository `.nvmrc` selects installed Node 22.22.3.
The server uses built-in `node:sqlite`, with no additional database package or
service. An experimental SQLite warning from Node 22 is expected.

In two terminals, from `Game/`:

```sh
# Terminal 1
nvm use
npm run server
```

```sh
# Terminal 2
nvm use
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173/play/`).
Choose Multiplayer, choose a faction/ship, then select a frontier sector and
deploy. Returning pilots can use Continue → Frontier. Invite links join the
actual room's sector, regardless of the invitee's previously selected map.

Review with two tabs:

1. Enter the same sector in both tabs, on opposing factions, or share the first
   tab's invite URL. Both should join the same available battle. AI fills all
   remaining seats. A full faction starts a new same-sector room on quick match;
   an invite reports the full faction instead.
2. Check a different sector starts a separate room.
3. Destroy a carrier. The banner should say which faction's victory was recorded
   and where. Several human pilots still produce only one battle victory.
4. Return to the menu, open the frontier and inspect the increment. Use Refresh
   while the map is open to load newer totals from other battles.
5. Restart only the game server, then refresh the map. Recorded totals remain.
6. With the server stopped, opening/refreshing the frontier shows unavailable
   totals (dashes, not fictional zeroes). A failed deployment stays at the menu.

The game has not been browser-playtested in this change; the owner runs the dev
server and gameplay review per the project workflow. Automated checks are
`npm run typecheck` and `npm test`.

## What counts

- One server-declared carrier victory adds one win to the actual room's sector.
- All online sectors use Normal AI difficulty, enforced by the server. Solo
  still offers difficulty selection and never writes frontier results.
- AI-filled online battles count with a loaded human pilot and at least one
  human connected when the battle ends. Empty/unwitnessed AI battles do not.
- A unique UUID identifies each battle. Re-delivery cannot double-count or
  overwrite it. Clients have no endpoint to submit winners.
- Interrupted battles are not recovered after a server crash/restart. Completed
  records survive. A database write failure is reported as unsaved on the end
  screen and logged, rather than falsely claiming success.
- No accounts, faction allegiance locks, seasons, capture threshold, ownership
  bonuses or automatic resets. More wins means "leading"; equal wins means
  "Even". Every sector remains open, including one with a large lead.

Players respawn after a base 20-second wait and relaunch from their carrier.
The rapid-redeploy upgrade multiplies that delay by 0.6. Hangar destruction
increases the delay up to 2.5 times; the modifiers combine. A pilot death is
not a battle loss. Carrier destruction ends the battle.

## Storage and later migration

`npm run server` runs in the server workspace, so the default database is
`Game/server/data/frontier.sqlite`. The SQLite file and its `-wal`/`-shm` siblings
are ignored by Git. `FRONTIER_DB_PATH` overrides the path. Keep local testing
separate from any production database.

`frontier_results` stores one row per completed match: its UUID, sector, winning
faction, completion timestamp and simulated duration. Totals are derived from
that ledger. WAL and full synchronous writes protect completed transactions.
Use SQLite's backup API/tooling for live backups, or stop the server before
copying its database directory; copying only a live main file can miss WAL data.

`FrontierRepository` separates the game from SQLite. A later shared database
can implement the same record/snapshot operations and retain unique match IDs.
SQLite is the initial single-server solution; do not share this file across
multiple hosts.

Public `GET /frontier` on the game server returns totals with CORS for the game
client and no caching. No player names or other personal data are exposed.
The browser derives this endpoint from `VITE_SERVER_URL` (localhost by default).

`RoomSimulationContext` keeps each room's config objects and RNG stream separate
while accommodating the legacy simulation's module globals. It swaps context
only for synchronous work and restores it afterward. Protocol **36** requires
the matching client and server.

## Before a future deployment

Deploy only when Ryan requests it. Verify Node 22.13+ on the target. The updated
systemd unit supplies a persistent writable `StateDirectory=space-duel` and
`FRONTIER_DB_PATH=/var/lib/space-duel/frontier.sqlite`; install/reload that unit
before shipping the server. The bundle deployment does not install the unit.
Keep the database outside replacement build directories and include it in
backups. No Caddy change is required.
