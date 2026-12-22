#!/usr/bin/env python3
"""Build a local scouting database from the GRID starter dataset."""
import argparse
import csv
import json
import math
import os
import sqlite3
import subprocess
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRANSFORMS = {
    'abyss': (.000081, -.000081, .5, .5), 'ascent': (.00007, -.00007, .813895, .573242),
    'bind': (.000059, -.000059, .576941, .967566), 'breeze': (.00007, -.00007, .465123, .833078),
    'corrode': (.00007, -.00007, .526158, .5), 'fracture': (.000078, -.000078, .556952, 1.155886),
    'haven': (.000075, -.000075, 1.09345, .642728), 'icebox': (.000072, -.000072, .460214, .304687),
    'lotus': (.000072, -.000072, .454789, .917752), 'pearl': (.000078, -.000078, .480469, .916016),
    'split': (.000078, -.000078, .842188, .697578), 'summit': (.000075, -.000075, .047401, .978891),
    'sunset': (.000078, -.000078, .5, .515625),
}


def rows(path):
    with path.open(encoding='utf-8', newline='') as f:
        yield from csv.DictReader(f)


def jsonlines(path, keep=None):
    """Yield parsed lines; with `keep`, skip lines that contain none of those strings."""
    process = subprocess.Popen(['zstd', '-dc', str(path)], stdout=subprocess.PIPE, text=True)
    try:
        for line in process.stdout:
            if keep is None or any(k in line for k in keep):
                yield json.loads(line)
    finally:
        process.stdout.close()
        if process.wait():
            raise RuntimeError(f'Could not decompress {path}')


def short(game):
    """First block of the game UUID: unique within a series, and keeps the database small."""
    return game.split('-')[0]


def radar(name, position):
    if name not in TRANSFORMS or not position:
        return None
    try:
        x, y = float(position['x']), float(position['y'])
        xm, ym, xa, ya = TRANSFORMS[name]
        u, v = y * xm + xa, x * ym + ya
        return (u, v) if math.isfinite(u) and math.isfinite(v) and 0 <= u <= 1 and 0 <= v <= 1 else None
    except (KeyError, TypeError, ValueError):
        return None


def extract(envelopes, series, games, roster, supplements):
    sessions = defaultdict(list)
    session = 0
    for envelope in envelopes:
        if any(e.get('type') == 'grid-started-feed' for e in envelope['events']):
            session += 1
        if session == 0:
            session = 1
        sessions[session].extend(e for e in envelope['events'] if e.get('type') in {
            'game-started-round', 'player-used-ability', 'team-won-round',
            'game-ended-round', 'series-ended-game',
        } or ('!' in e.get('type', '') and any(k in e['type'] for k in ('round', 'game', 'ability'))))
    result_rounds, result_casts = [], []
    for session, events in sessions.items():
        # Structural or cast reversal cannot safely be matched without replaying full state.
        if any('!' in e.get('type', '') and any(k in e['type'] for k in ('round', 'game', 'ability')) for e in events):
            continue
        pending = None
        completed = {}
        ambiguous = set()
        for e in events:
            typ = e.get('type')
            actor, target = e.get('actor') or {}, e.get('target') or {}
            if typ == 'game-started-round':
                gid = actor.get('id')
                meta = games.get((session, gid))
                state = target.get('state') or {}
                num = state.get('sequenceNumber')
                teams = state.get('teams') or []
                sides = {t.get('id'): t.get('side') for t in teams}
                expected = {meta['team1_id'], meta['team2_id']} if meta else set()
                if meta and isinstance(num, int) and num > 0 and set(sides) == expected and set(sides.values()) == {'attacker', 'defender'}:
                    key = (gid, num)
                    if key in completed:
                        ambiguous.add(gid)
                    pending = (key, meta, sides, [])
                else:
                    pending = None
            elif typ == 'player-used-ability' and pending:
                key, meta, sides, casts = pending
                state = actor.get('state') or {}
                player = roster.get((session, key[0], actor.get('id')))
                supp = supplements.get(e.get('id'))
                if not player or not supp or supp.get('game_id') != key[0] or supp.get('player_id') != actor.get('id'):
                    continue
                team = state.get('teamId')
                if team != player['team_id'] or state.get('side') != sides.get(team):
                    continue
                pos = (supp.get('interpolated') or {}).get('position') if supp.get('quality') == 'ok' else None
                xy = radar(meta['map'].lower(), pos)
                ability = target.get('id')
                if xy and ability and player['character_name'] and player['player_name']:
                    casts.append((series, short(key[0]), key[1], team, player['player_name'], player['character_name'], ability, *xy))
            elif typ == 'team-won-round' and pending:
                key, meta, sides, casts = pending
                if actor.get('id') in sides:
                    if key in completed:
                        ambiguous.add(key[0])
                    completed[key] = (meta, sides, casts)
                pending = None
            elif typ in ('game-ended-round', 'series-ended-game'):
                pending = None
        for (gid, number), (meta, sides, casts) in completed.items():
            if gid in ambiguous:
                continue
            result_rounds.extend((series, short(gid), number, team, meta['map'].lower(), side) for team, side in sides.items())
            result_casts.extend(casts)
    return result_rounds, result_casts


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--data-dir', type=Path, default=Path(os.environ.get('STL_DATA_DIR', Path.home() / 'PycharmProjects/stl-hackathon-2026-grid-starter')))
    parser.add_argument('--db', type=Path, default=Path(os.environ.get('SCOUTING_DB_PATH', ROOT / 'data/scouting.db')))
    parser.add_argument('--series', help='Limit to one series ID')
    args = parser.parse_args()
    games = defaultdict(dict)
    for row in rows(args.data_dir / 'meta/games.csv'):
        if row['title'] == 'val' and row['session_valid'] == 'True' and row['finished'] == 'True':
            games[row['series_id']][(int(row['session']), row['game_id'])] = row
    rosters = defaultdict(dict)
    for row in rows(args.data_dir / 'meta/rosters.csv'):
        if row['title'] == 'val':
            rosters[row['series_id']][(int(row['session']), row['game_id'], row['player_id'])] = row
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(args.db) as db:
        db.executescript('''DROP TABLE IF EXISTS casts; DROP TABLE IF EXISTS rounds; DROP TABLE IF EXISTS teams;
            CREATE TABLE teams(id TEXT PRIMARY KEY, name TEXT NOT NULL);
            CREATE TABLE rounds(series TEXT, game TEXT, round INTEGER, team TEXT, map TEXT, side TEXT, PRIMARY KEY(series,game,round,team));
            CREATE TABLE casts(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, ability TEXT, x REAL, y REAL);
            CREATE INDEX casts_round ON casts(series,game,round,team);''')
        for series_games in games.values():
            for game in series_games.values():
                for n in (1, 2):
                    db.execute('INSERT OR REPLACE INTO teams VALUES (?, ?)', (game[f'team{n}_id'], game[f'team{n}_name']))
        for row in rows(args.data_dir / 'val/series.csv'):
            sid = row['series_id']
            if (args.series and sid != args.series) or sid not in games:
                continue
            path = args.data_dir / row['file']
            supplement = args.data_dir / row['ability_supplement'] if row['ability_supplement'] else None
            supplements = {r['grid_event_id']: r for r in jsonlines(supplement) if r.get('grid_event_id')} if supplement and supplement.is_file() else {}
            round_rows, cast_rows = extract(jsonlines(path), sid, games[sid], rosters[sid], supplements)
            db.executemany('INSERT INTO rounds VALUES (?,?,?,?,?,?)', round_rows)
            db.executemany('INSERT INTO casts VALUES (?,?,?,?,?,?,?,?,?)', cast_rows)
            print(f'{sid}: {len(round_rows)} team-rounds, {len(cast_rows)} casts', flush=True)


if __name__ == '__main__':
    main()