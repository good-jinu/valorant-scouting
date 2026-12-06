# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Analysis (Cloud9 VALORANT data)

The **Analysis** tab shows aggregates computed in `cloud9-hackathon`: overview, team win rates, economy and loadouts, map positions, skill usage, and agent stats.

The data is licensed GRID aggregates, so it stays on this machine. `data/` is git-ignored, and the app never reads cloud9's output folders.

**Stack:** one Node server (`server/index.ts`, Hono) serves both the API and the React app. SQLite through Drizzle ORM (`better-sqlite3`). Migrations live in `drizzle/`.

### Pipeline

1. **Make the bundle** in cloud9-hackathon:

   ```bash
   cd <path-to>/cloud9-hackathon
   mise run publish-bundle
   ```

   This writes `outputs/publish/analysis-bundle.json` and copies it to `data/analysis-bundle.json` here. Set `SCOUTING_DATA_DIR` to change the target folder.

2. **Run the server.** At start it loads `data/analysis-bundle.json` into SQLite, but only when the file's hash differs from the active import. A bundle that fails validation is rejected, and the current data stays.

   ```bash
   npm run dev                 # development: API and app with hot reload, http://127.0.0.1:8787
   npm run build && npm start  # production: one server, http://127.0.0.1:8787
   ```

Without `data/analysis-bundle.json`, the server starts with no analysis data and the Analysis tab shows an error until a bundle is in place.

### Schema changes

Edit `server/db/schema.ts`, then run `npm run db:generate`. Migrations are applied automatically on start.

### Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `DB_PATH` | `data/app.db` | SQLite file (its folder also holds `analysis-bundle.json`) |
| `PORT` | `8787` | Listen port |
| `HOST` | `127.0.0.1` | Bind address |
