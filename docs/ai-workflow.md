# How AI helped us build the Match brief

> DRAFT. Items marked **[CONFIRM]** need a team member to fill in or check them before this is published.

Two people built a scouting tool that turns raw GRID feeds into one page a coach can read before a match. One of us worked on the web app and the other on data and VALORANT knowledge. This is how JetBrains tools and AI agents fit into that work, including where they got it wrong.

## The toolchain

- **WebStorm** for the web app. The repo shares its project settings and two run configurations, Dev server and Server tests. **[CONFIRM: what you used most, such as the debugger, database view or Git tools]**
- **PyCharm** for the analysis project and notebooks. **[CONFIRM with gaeun6983: two examples]**
- **Junie** for planning. Project rules live in `.junie/AGENTS.md`, so every agent reads the same limits.
- **JetBrains Air** in PyCharm, running agent sessions next to the code. **[CONFIRM: which tasks, and what you changed in review]**
- **YouTrack** as the shared plan. Agents read the issues and posted progress on them.
- **Claude Code**, outside the JetBrains tools, wrote much of the scouting code described below. We say so because the story is only useful if it is accurate.

## Challenge 1: plan work for two people without blocking each other

On December 13 we gave Junie our four scouting questions and the hackathon requirements. It produced a plan with owners, dates and dependencies, and we turned that into a milestone and subtasks in YouTrack.

The most useful task was the first one: agree on a JSON contract. With the shape of the data fixed, the web panels could be built on labeled mock data while the real numbers were still being worked out.

## Challenge 2: keep mock data honest

Mock data in a demo is a risk, because a judge or coach could take it for a real result. The rules were written down before the panels were built: every mock panel carries a MOCK banner, mock teams have fictional names, and mock data never follows a real team's selection. Tests check the labels. The live demo now runs on real aggregates, with the mock mode kept for people who do not have the data.

## Challenge 3: find out what the data can support

Our plan had an open question: does the feed say which weapon made a kill? If not, Operator positions would have been a guess. An agent inspected the raw events and found that the feed records the weapon itself. Kills without one, mostly ability kills, stay unattributed. That allowed an Operator map built only from recorded Operator shots.

The same inspection set a limit. The 2025 VCT Americas feeds are sampled once per second, so we leave them out of positions and timing by default, even though they include Cloud9's own matches.

## Challenge 4: stop the tool from overclaiming

The first version of the brief wrote confident sentences from weak evidence. It recommended a site on a win-rate gap of a few points. It named an "Operator player" who held the weapon in only a minority of its rounds. It also treated any Operator holder's death as a cause of losing, when players often die because the round is already lost.

Reading the output on real opponents exposed this. The fixes became rules in the code:

- no sentence from fewer than 10 observations
- no contrast between win rates less than 15 points apart
- no named Operator player below 40% of Operator rounds
- only deaths in the first 40 seconds count as early deaths

To check the numbers, a second script recounted one opponent directly from the raw feeds without using the pipeline's code. Rounds, wins, Operator holders and Operator kills all matched.

## What went wrong

- An early version of the demo opened on a team and map with zero rounds.
- A label described the wrong rule for force buys until it was compared with the analysis code.
- The milestone was set for December 19, but the Devpost deadline is January 12 (US time). An agent planned around the wrong date, and nobody had checked it.

## What we learned

1. **Give agents limits, not only goals.** "Show n on every claim" and "do not claim what the data does not support" shaped the product more than any feature request.
2. **Agree on the contract first.** It is what lets two people and several agents work in parallel.
3. **Read the output as the user would.** The tests passed while the brief was still saying things no coach should act on.
4. **Recount what you put on the first screen.** An independent check took minutes.

**[CONFIRM: time saved, if you have a basis for it. Leave it out otherwise.]**
