### Local scouting ingestion

Run both steps, in this order. The second takes about 80 seconds on a 14-core Mac and downloads map callouts from valorant-api.com once.

```bash
python3 pipeline/ingest.py
python3 pipeline/details.py
```

`details.py` reads only the rounds `ingest.py` accepted. It adds round economy, loadouts, plants, kills with the weapon the feed recorded, Operator hits, and the nearest map callout for every position. `t` is seconds after the buy phase ends. A plant the feed records only for the team keeps its time but has no site. Shields come from the inventory, or from armor points in feeds that never list them. `team_rounds` also stores what the buy type needs: how many players hold a full kit, how many are armed, and each player's credits left (`buyType` in `server/brief.ts`). The app treats a database built before these columns existed as missing, so run both steps again after updating. Kills without exactly one recorded weapon (mostly ability kills) stay unattributed. VCT Americas 2025 series are flagged `low_rate` because their feed is sampled at 1 Hz; the app leaves them out of positions and timing unless asked, or unless fewer than 10 full-rate rounds are left for the selection.

#### Step 1: ingest.py

Run `python3 pipeline/ingest.py` with Python 3 and the `zstd` executable installed. Set `STL_DATA_DIR` to the local GRID starter root (default `~/PycharmProjects/stl-hackathon-2026-grid-starter`) and `SCOUTING_DB_PATH` to the output (default `data/scouting.db`). `--data-dir`, `--db`, and `--series ID` override these; every run replaces its tables, including when `--series` is used, so run `details.py` again afterwards. Do not commit or distribute the source data or derived database. Use an ignored local output path.

The tables use GRID series, game and team IDs; player and agent are roster names. Maps are lowercase radar route keys. A round contributes both sides only when its valid, finished game has a round start with two known opposite sides and a team-win event. Duplicate round starts for an already completed round exclude the entire game. Sessions containing game, round, or ability reversal events are excluded rather than replayed; invalid sessions and incomplete games are excluded using session-specific metadata. This is conservative, not complete reconstruction. Unfinished and unmatched rounds are omitted.

All abilities are ingested. The Match brief groups them into placeables, recon, smokes, stall and flashes (`UTILITY` in `server/brief.ts`). Counts are cast events, not successful placements or devices remaining active. The denominator is the selected team's rounds with that agent in the lineup.

Casts are joined using supplement `grid_event_id` to GRID event `id`, restricted to eligible rounds and consistent player/team/side. Only supplement positions of `quality=ok` with known radar transforms and coordinates in [0,1] are retained. The axis-swapped valorant-api transforms match the existing radar routes; x/y represent the caster's location, not the ability's landing location. Missing supplements, other quality values, unknown maps, out-of-bounds positions and supplement-only casts are omitted, so cast coverage varies. Feed caveats such as maps merged into another game are not independently reconstructed.

Run synthetic tests with `python3 -m unittest discover -s pipeline -p 'test_*.py'`.