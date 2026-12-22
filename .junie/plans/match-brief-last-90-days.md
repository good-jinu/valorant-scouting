---
sessionId: session-261223-011512-px36
---

# Requirements

### Behavior
- Add **Last 90 days**, keeping **All dates** as the default and **2026 only** unchanged.
- Anchor the period to the newest date in the entire `series_info` table, not today or the selected team. Include matches on and after the date exactly 90 calendar days before it.
- Keep filters visible and show a clear, actionable message when the selection has no rounds. If no usable newest date is available, explain that the period is unavailable instead of silently showing all dates.
- Add synthetic server tests; add no dependencies or licensed data.

# Technical Design

### Existing flow
`server/scouting.ts` supplies cached filter options; `MatchBrief.tsx` sends a `since` date to `/api/scouting/brief`; `server/brief.ts` uses an inclusive `s.date >= since` condition. `pipeline/details.py` stores match dates as `YYYY-MM-DD`.

### Changes
- Extend `scoutingOptions` in `server/scouting.ts` with `latestMatchDate: string | null` and `last90Since: string | null`, calculated across `series_info` using SQLite `MAX(date)` and `date(MAX(date), '-90 days')`. Keep the existing brief endpoint and caching conventions.
- In `src/components/analysis/MatchBrief.tsx`, represent the three periods as distinct choices and translate the new choice to `last90Since` for the existing query. Display the anchor/cutoff and clarify that filter-list round counts are all-date coverage; the utility-by-buy panel remains explicitly labeled **All dates**.
- Preserve the existing `sample.rounds === 0` branch, with wording that includes team, map, side, and period and suggests changing filters. If the cutoff is unavailable, show an explanatory status without sending an empty `since` as a fallback.

```mermaid
graph LR
  DB[series_info] --> Options[scoutingOptions]
  Options --> UI[MatchBrief filters]
  UI -->|since date| Brief[brief endpoint]
  Brief --> UI
```

# Testing

### Validation
- Extend `server/scouting.test.ts` with made-up SQLite data spanning the exact cutoff and the day before it, including a newer series unrelated to the selected team, year/leap-day boundaries, and absent dates.
- Verify `/api/scouting/options` and `/api/scouting/brief` with a temporary synthetic database: inclusive cutoff, existing date choices, and successful zero-round responses for team/map/side combinations, including when the team has rounds elsewhere. Keep the existing invalid-parameter tests.
- Verify the client uses the returned cutoff, keeps the filters visible, and shows the appropriate empty or unavailable-date message. Run `npm run lint`, `npm test`, and `npm run build` after implementation.

# Delivery Steps

### ✓ Step 1: Expose the database-anchored cutoff
The scouting options response provides the newest match date and its 90-day cutoff.

- Extend `scoutingOptions` in `server/scouting.ts` with nullable date metadata computed from all `series_info` rows using SQLite date arithmetic.
- Add synthetic tests in `server/scouting.test.ts` for global anchoring, inclusive boundaries, year/leap transitions, missing dates, and the existing brief endpoint’s zero-round behavior.
- Exercise the HTTP routes against a temporary made-up SQLite database without using or modifying the project’s scouting database.

### ✓ Step 2: Add the period choice and empty states
The Match brief offers the new period and remains usable when no rounds match.

- Update `MatchBrief.tsx` to map the new period to the server cutoff while preserving the existing defaults and date choice.
- Show the cutoff context, identify all-date coverage counts, and retain an actionable empty-selection message; show a separate status if the cutoff cannot be computed.
- Verify the client behavior and run `npm run lint`, `npm test`, and `npm run build`.