# VALORANT Scouting

Pick the next opponent and get a one-page **Match brief**: what they repeat on a map and side, how often, and which rounds to open in the VOD. Built for Cloud9 VALORANT and Game Changers coaches (Sky's The Limit 2026, Category 1).

**Live demo:** https://valorant-scouting-364953332414.us-central1.run.app

## What a coach gets

- **Their usual setup on two maps.** Attack and defense side by side, with the spots each agent repeatedly casts from and in what share of rounds. When the habit to prepare for first has a spot, it is marked in yellow. Pick an agent to see only that agent, or a pin for the rounds to watch. It uses the last 90 days, or the whole period marked as old when there are fewer than 10 recent rounds.
- **The habit to prepare for first.** One habit they still show in the last 90 days, how often other teams do the same, a response, and the rounds to watch. Without enough recent rounds it is marked as an old habit.
- **Other habits.** Folded below, like every section after the first. Each tendency is one sentence with its count: which ability, from which spot, in how many of the rounds they played that agent. Nothing is written from fewer than 10 observations.
- **Rounds to watch.** Tendencies list the most recent rounds that show them (date, opponent, map, round), so VOD review starts at the right moment.
- **Operator profile.** Who holds it, whether it changes hands, where hits come from by 20-second window, forward or passive on defense, and what happens when the holder dies early.
- **Utility habits.** Heatmaps and round counts per spot for traps, recon, smokes, stall and flashes.
- **How Cloud9 could respond.** Suggestions, each next to the observed numbers it rests on. A suggestion is left out once the last 90 days no longer show its habit.
- **Self-scouting.** Choose Cloud9 or Cloud9 GC to see what opponents can read about us.
- **Print / save PDF** for the match folder.

Positions show where a player stood, not where an ability landed. Operator kills and hits use the weapon recorded in the GRID feed. Rounds the feed cannot confirm are left out.

## Getting started with JetBrains WebStorm

1. Install [WebStorm](https://www.jetbrains.com/webstorm/) and Node.js. This project specifies Node.js `26.14.0` in `mise.toml`.
2. Clone this repository and open its folder in WebStorm.
3. Configure the Node.js runtime in WebStorm if it is not detected automatically.
4. Run `npm install`, then start the shared **Dev server** run configuration (**Server tests** runs the tests). Or use WebStorm's built-in terminal:

   ```bash
   npm install
   npm run dev
   ```

5. Open [http://127.0.0.1:8787](http://127.0.0.1:8787) in your browser. Stop the app with `Ctrl+C` in the terminal.

## Analysis data

The app starts without data and shows an explicit empty state. To fill it:

- **Match brief, Economy scouting and Operator** need the GRID starter data, processed locally into `data/scouting.db`. See the [scouting data guide](pipeline/README.md).
- **Overview, Teams, Economy, Map positions, Skills and Agents** need a separately prepared `data/analysis-bundle.json`.

Do not commit or redistribute the source data or the derived database; the [starter data license](https://github.com/cloud9esports/stl-hackathon-2026-grid-starter/blob/main/LICENSE.md) allows showing results, charts and derived outputs to judges, not publishing the data.

### Preview without data

```bash
npm run dev:mock
```

This serves a synthetic fixture (`server/fixtures/scouting-mock.json`, made by `npm run mock:scouting`) only when neither the bundle nor the scouting database has the view, and those panels show a MOCK banner. The fixture contains no match data; its teams are fictional. Each panel shows one team, map and side at a time, puts the sample size n next to every figure, and lists the exact source rows behind each visual.

Map images require an internet connection.
