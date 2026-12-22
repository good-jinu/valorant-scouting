# Methodology

## The problem

Before a match, coaches scrub VODs to learn where an opponent sets traps and where its Operator player holds. The Match brief turns that search into a short list: what the team repeats on one map and side, how often, and which rounds show it.

## Data

The source is the GRID starter data for the hackathon. It covers matches from 2025 and 2026, including VCT and Game Changers events. Map images and callout names come from valorant-api.com.

Two scripts build a local database:

1. `pipeline/ingest.py` accepts a round only if its game is valid and finished, it starts with two known sides, and it has a winner. It skips sessions with rolled-back rounds rather than guessing what happened.
2. `pipeline/details.py` reads only those accepted rounds. It adds economy, loadouts, plants, kills, Operator hits and the nearest callout for each position.

## How each finding is counted

| Finding | Counted | Out of |
|---|---|---|
| Operator frequency | Rounds that start with an Operator | Non-pistol rounds |
| Operator player | Rounds that player holds it | Rounds with an Operator |
| Operator spot and timing | Operator hits from that callout or 20-second window | All Operator hits |
| Aggressive or passive | Defensive hits made closer to the attacker spawn | All defensive Operator hits |
| Utility spot | Rounds with at least one cast from that callout | Rounds with that agent in the lineup |
| After an Operator round | Whether the team still has an Operator when the next buy phase opens, what it buys and whether it wins | Operator rounds with a next round in the same half |
| First contact by buy type | Area where the first victim of the round stood | Rounds of that buy type with a recorded first kill |
| Pistol spending | List price of the sidearm and shield each player holds; abilities as charges used, not credits | Players in pistol rounds |
| After a lost pistol | Rounds they save or force | Rounds after a lost pistol, all maps |

**Operator attribution.** The feed records the weapon for each kill and each damage event. Only events recorded as Operator are used. Nothing is inferred from who bought one.

**Time.** Seconds are counted from the end of the buy phase.

**Buy types.** Eco is a team loadout under 5,000. Full is 20,000 or more. In between, a team with under 2,500 credits left is a Force and the rest are Half buys. Pistol and overtime rounds are kept apart.

The round after a won pistol is labeled Bonus and also kept apart. Those teams have few credits, so the thresholds alone would call many of these rounds force or half buys, but they usually face an eco. Mixing them in would make real force buys look much stronger than they are.

The Force line is a choice. Using the share of credits spent instead of the credits left would move some rounds between Force and Half.

## Rules against overclaiming

- Every percentage appears with its count and denominator.
- No tendency is written from fewer than 10 observations. Tables mark smaller samples as low sample.
- Two win rates are contrasted only if they differ by at least 15 points.
- A player is called the Operator player only with at least 40% of the team's Operator rounds.
- Responses are labeled as suggestions. Win rates after an event describe what followed, not what caused it.

## How the numbers were checked

The economy, rounds, loadouts and positions were parsed twice, by two separately written programs: the team's analysis project and this app's pipeline. A third script then recomputed the figures the app serves from the analysis project's tables.

- For every team round in the app, result, side, starting and remaining credits, loadout value and Operator possession are the same in both.
- Kill counts and first-kill positions are the same. Ability positions come from different sources in the two programs, the feed and the supplement, and are usually within a small fraction of the map width.
- For every listed team, map and side, the served buy-type counts, plant and win rates, credit buckets, Operator rates, next-round results and pistol spending match the recomputed values.

The check found errors, which were fixed: Bonus rounds counted as force buys, plants recorded only for the team counted as no plant, missing shields in feeds that never list them, team totals shown as per-player spending, and an Operator counted as lost when a teammate had picked it up.

Both programs read the same feed, so this checks the counting, not the feed itself. The suggested responses are rules written by the team. They have not been tested in matches.

## Limitations

- Positions are where the player stood. A cast from C Site does not prove the ability landed there.
- A callout is the nearest named point, so a spot near a boundary can take its neighbor's name.
- "Aggressive" uses straight-line distance to the two spawns, not walking distance.
- Some plants are recorded without the planter, so their site is unknown. They count as plants but not toward a site.
- Some feeds do not list shields. There, the shield is read from armor points, which cannot tell a light shield from a regen shield.
- An Operator picked up during a round is not counted as held. Its hits still are.
- VCT Americas 2025 feeds are sampled once per second. They count for possession and economy, but not for positions or timing unless the coach turns them on.
- The All dates setting mixes rosters and patches. The 2026 only filter narrows this but does not separate patches.
- Casts without a reliable position are dropped, so real use can be higher than shown.
