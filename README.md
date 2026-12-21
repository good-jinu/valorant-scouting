# VALORANT Scouting

VALORANT Scouting helps players and analysts explore match data and prepare for opponents. It offers team and player analysis, map visualizations, and scouting reports that highlight recurring sentinel ability cast locations.

Scouting locations show where a player stood when casting an ability, not necessarily where it landed or was placed. Results depend on the data available and may not cover every match or cast.

## Getting started with JetBrains WebStorm

1. Install [WebStorm](https://www.jetbrains.com/webstorm/) and Node.js. This project specifies Node.js `26.14.0` in `mise.toml`.
2. Clone this repository and open its folder in WebStorm.
3. Configure the Node.js runtime in WebStorm if it is not detected automatically.
4. Open WebStorm's built-in terminal and run:

   ```bash
   npm install
   npm run dev
   ```

5. Open [http://127.0.0.1:8787](http://127.0.0.1:8787) in your browser. Stop the app with `Ctrl+C` in the terminal.

## Analysis data

The app starts without local analysis data, but its analysis views need data to show results. Existing Cloud9 analysis requires a separately prepared `data/analysis-bundle.json`. Opponent scouting requires licensed GRID starter data to be imported locally; see the [scouting data guide](pipeline/README.md) for setup and limitations. Do not commit or redistribute licensed data or the derived database; check the GRID license for permitted uses.

### Economy, Operator and utility-by-buy views

The Economy scouting and Operator tabs, and the utility-by-buy section at the bottom of Opponent scouting, read optional bundle views (`econ_scouting`, `operator`, `buy_tactics`). The utility section follows the team, map and side picked above it when its data has them, and otherwise keeps its own selector. When the loaded bundle does not include them, each one shows an explicit empty state. To preview them without real data, run:

```bash
npm run dev:mock
```

This serves a synthetic fixture (`server/fixtures/scouting-mock.json`, made by `npm run mock:scouting`) only for views the bundle lacks, and every panel shows a MOCK banner. The fixture contains no match data; its teams are fictional. Each panel shows one team, map and side at a time, puts the sample size n next to every figure, and lists the exact source rows behind each visual.

Map images require an internet connection.
