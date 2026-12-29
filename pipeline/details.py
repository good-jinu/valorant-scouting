#!/usr/bin/env python3
"""Add round economy, loadouts, weapon-attributed kills and named locations to scouting.db.

Run after ingest.py. Only rounds ingest.py accepted are read, so every table here shares the
same denominator. All output is derived from licensed GRID data: keep the database local.

Definitions
  t          seconds after the buy phase ended (round-ended-freezetime)
  zone       nearest valorant-api callout to the player, for example "A Main"
  weapon     the source's own weaponKills / damageDealtSources entry, never inferred
  has_op     the player held an Operator when the buy phase ended
  full_kit   the player holds a Vandal, Phantom, Operator or Odin and a heavy or regen shield
  armed      the player holds any primary weapon, or a paid sidearm and a shield
  banks      JSON list of each player's credits when the buy phase ended
  low_rate   VCT Americas 2025 series, sampled at 1 Hz (positions can be up to 1 s old)
"""
import argparse
import json
import os
import sqlite3
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime
from pathlib import Path

from ingest import ROOT, jsonlines, radar, rows, short

CALLOUT_URL = 'https://valorant-api.com/v1/maps?language=en-US'
PRIMARY = {'stinger', 'spectre', 'bucky', 'judge', 'bulldog', 'guardian', 'phantom', 'vandal',
           'marshal', 'outlaw', 'operator', 'ares', 'odin'}
# A full kit is one of these plus a heavy or regen shield (about 3,900 credits with a Vandal or Phantom).
TOP_GUNS = {'phantom', 'vandal', 'operator', 'odin'}
SIDEARM = {'classic': 0, 'shorty': 300, 'frenzy': 450, 'ghost': 500, 'bandit': 600, 'sheriff': 800}
SHIELD = {'lightshield': 400, 'regenshield': 650, 'heavyshield': 1000}
WANTED = ('round-started-freezetime', 'round-ended-freezetime', 'game-started-round', 'team-won-round',
          'player-killed-player', 'player-selfkilled-player', 'player-teamkilled-player',
          'player-damaged-player', 'player-used-ability', 'player-completed-plantBomb',
          'team-completed-plantBomb', 'grid-started-feed')

SCHEMA = '''
DROP TABLE IF EXISTS team_rounds; DROP TABLE IF EXISTS loadouts; DROP TABLE IF EXISTS kills;
DROP TABLE IF EXISTS op_hits; DROP TABLE IF EXISTS plants;
DROP TABLE IF EXISTS series_info; DROP TABLE IF EXISTS spawns;
CREATE TABLE series_info(series TEXT PRIMARY KEY, event TEXT, date TEXT, low_rate INTEGER);
CREATE TABLE spawns(map TEXT PRIMARY KEY, ax REAL, ay REAL, dx REAL, dy REAL);
CREATE TABLE team_rounds(series TEXT, game TEXT, round INTEGER, team TEXT, won INTEGER, start_money INTEGER,
  end_money INTEGER, loadout INTEGER, util_uses INTEGER, util_pre_plant INTEGER,
  full_kits INTEGER, armed INTEGER, banks TEXT, PRIMARY KEY(series,game,round,team));
CREATE TABLE loadouts(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT,
  primary_weapon TEXT, sidearm TEXT, shield TEXT, has_op INTEGER, carried_op INTEGER, died INTEGER,
  PRIMARY KEY(series,game,round,team,player));
CREATE TABLE kills(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, weapon TEXT, t REAL,
  x REAL, y REAL, zone TEXT, victim_team TEXT, victim TEXT, victim_agent TEXT, victim_had_op INTEGER,
  vx REAL, vy REAL, victim_zone TEXT);
CREATE TABLE op_hits(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, t REAL,
  x REAL, y REAL, zone TEXT);
CREATE TABLE plants(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, t REAL, site TEXT);
'''
INDEXES = '''
CREATE INDEX IF NOT EXISTS rounds_team_map ON rounds(team, map);
CREATE INDEX kills_round ON kills(series,game,round); CREATE INDEX op_hits_round ON op_hits(series,game,round,team);
CREATE INDEX plants_round ON plants(series,game,round);
'''


def load_callouts(cache):
    """Callouts per map from valorant-api, cached next to the database."""
    if not cache.is_file():
        request = urllib.request.Request(CALLOUT_URL, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(request, timeout=30) as response:
            cache.write_bytes(response.read())
    out = {}
    for m in json.loads(cache.read_text(encoding='utf-8'))['data']:
        points = [(c['superRegionName'], c['regionName'], c['location']['x'], c['location']['y'])
                  for c in m.get('callouts') or []]
        if points:
            out[m['displayName'].lower()] = points
    return out


def nearest(points, position):
    if not points or not position:
        return None
    return min(points, key=lambda p: (p[2] - position['x']) ** 2 + (p[3] - position['y']) ** 2)


def zone_name(points, position):
    p = nearest(points, position)
    return f'{p[0]} {p[1]}' if p else None


def plant_site(points, position):
    p = nearest([p for p in points or [] if p[1] == 'Site'], position)
    return p[0] if p else None


def seconds(stamp):
    return datetime.fromisoformat(stamp.replace('Z', '+00:00')).timestamp()


def position_of(entity):
    return ((entity.get('state') or {}).get('game') or {}).get('position')


def item_ids(player):
    return [i['id'] for i in (player.get('inventory') or {}).get('items') or []]


def shield_of(player, ids):
    """The shield item. VCT Americas 2025 feeds never list one, so fall back to armor points there."""
    armor = player.get('currentArmor') or 0
    return next((i for i in ids if i in SHIELD), None) or ('heavyshield' if armor >= 40 else 'lightshield' if armor else None)


def full_kit(ids, shield):
    return shield in ('heavyshield', 'regenshield') and not TOP_GUNS.isdisjoint(ids)


def is_armed(ids, shield):
    return not PRIMARY.isdisjoint(ids) or bool(shield and any(SIDEARM.get(i) for i in ids))


def extract_details(envelopes, series, maps, roster, eligible, callouts):
    """maps: {(session, game): map}; roster: {(session, game, player): row}; eligible: {(game, round)}."""
    out = {k: [] for k in ('team_rounds', 'loadouts', 'kills', 'op_hits', 'plants')}
    session, cur, freeze = 0, None, {}
    for envelope in envelopes:
        for e in envelope['events']:
            typ = e.get('type')
            if typ not in WANTED:
                continue
            if typ == 'grid-started-feed':
                session, cur = session + 1, None
                continue
            session = session or 1
            actor, target = e.get('actor') or {}, e.get('target') or {}
            if typ == 'game-started-round':
                gid, number = actor.get('id'), (target.get('state') or {}).get('sequenceNumber')
                name = maps.get((session, gid))
                cur = None
                if name and (short(gid), number) in eligible:
                    cur = {'key': (series, short(gid), number), 'game': gid, 'map': name, 'live': None, 'teams': {},
                           'players': {}, 'kills': [], 'op_hits': [], 'plants': [], 'team_plant': None, 'uses': [], 'dead': set()}
                    freeze = {}
                continue
            if cur is None:
                continue
            if typ in ('round-started-freezetime', 'round-ended-freezetime'):
                game = next((g for g in (e.get('seriesState') or {}).get('games') or [] if g.get('id') == cur['game']), None)
                if not game:
                    continue
                for team in game.get('teams') or []:
                    if typ == 'round-started-freezetime':
                        freeze[team['id']] = team.get('money')
                        for p in team.get('players') or []:
                            freeze[('op', p['id'])] = 'operator' in item_ids(p)
                        continue
                    cur['live'] = seconds(envelope['occurredAt'])
                    cur['teams'][team['id']] = [freeze.get(team['id']), team.get('money'), team.get('loadoutValue')]
                    for p in team.get('players') or []:
                        who = roster.get((session, cur['game'], p['id']))
                        # Rosters also list bench players and coaches, who have no agent.
                        if not who or not who['character_name']:
                            continue
                        ids = item_ids(p)
                        shield = shield_of(p, ids)
                        cur['players'][p['id']] = {
                            'team': team['id'], 'name': who['player_name'], 'agent': who['character_name'],
                            'primary': next((i for i in ids if i in PRIMARY), None),
                            'sidearm': next((i for i in ids if i in SIDEARM), None),
                            'shield': shield, 'full_kit': full_kit(ids, shield), 'armed': is_armed(ids, shield),
                            'money': p.get('money') or 0,
                            'has_op': 'operator' in ids, 'carried_op': bool(freeze.get(('op', p['id']))),
                        }
                continue
            if cur['live'] is None:
                continue
            t = round(seconds(envelope['occurredAt']) - cur['live'], 1)
            who = cur['players'].get(actor.get('id'))
            points = callouts.get(cur['map'])
            if typ == 'team-won-round':
                finish(cur, actor.get('id'), out)
                cur = None
            elif typ == 'player-used-ability' and who:
                cur['uses'].append((who['team'], t))
            elif typ == 'player-completed-plantBomb' and who:
                cur['plants'].append((*cur['key'], who['team'], who['name'], t, plant_site(points, position_of(actor))))
            elif typ == 'team-completed-plantBomb':
                cur['team_plant'] = (*cur['key'], actor.get('id'), None, t, None)
            elif typ in ('player-selfkilled-player', 'player-teamkilled-player'):
                cur['dead'].add(target.get('id'))
            elif typ == 'player-damaged-player' and who:
                sources = ((actor.get('stateDelta') or {}).get('round') or {}).get('damageDealtSources') or []
                xy = radar(cur['map'], position_of(actor))
                if xy and any((s.get('source') or {}).get('name') == 'operator' for s in sources):
                    cur['op_hits'].append((*cur['key'], who['team'], who['name'], who['agent'], t, *xy,
                                           zone_name(points, position_of(actor))))
            elif typ == 'player-killed-player':
                victim = cur['players'].get(target.get('id'))
                cur['dead'].add(target.get('id'))
                if not who or not victim:
                    continue
                weapons = ((actor.get('stateDelta') or {}).get('round') or {}).get('weaponKills') or {}
                a, v = position_of(actor), position_of(target)
                cur['kills'].append((*cur['key'], who['team'], who['name'], who['agent'],
                                     next(iter(weapons)) if len(weapons) == 1 else None, t,
                                     *(radar(cur['map'], a) or (None, None)), zone_name(points, a),
                                     victim['team'], victim['name'], victim['agent'], int(victim['has_op']),
                                     *(radar(cur['map'], v) or (None, None)), zone_name(points, v)))
    return out


def finish(cur, winner, out):
    # Some plants are recorded for the team only: the round had a plant, but its site is unknown.
    if cur['team_plant'] and not cur['plants']:
        cur['plants'].append(cur['team_plant'])
    plant_t = min((p[5] for p in cur['plants']), default=None)
    for team, (start, end, loadout) in cur['teams'].items():
        uses = [t for who, t in cur['uses'] if who == team]
        before = [t for t in uses if t >= 0 and (plant_t is None or t < plant_t)]
        five = [p for p in cur['players'].values() if p['team'] == team]
        # The buy type is judged over the whole team, so it stays unknown when a player is missing.
        buy = (sum(p['full_kit'] for p in five), sum(p['armed'] for p in five),
               json.dumps([p['money'] for p in five])) if len(five) == 5 else (None, None, None)
        out['team_rounds'].append((*cur['key'], team, int(team == winner), start, end, loadout, len(uses), len(before), *buy))
    for pid, p in cur['players'].items():
        out['loadouts'].append((*cur['key'], p['team'], p['name'], p['agent'], p['primary'], p['sidearm'], p['shield'],
                                int(p['has_op']), int(p['carried_op']), int(pid in cur['dead'])))
    for table in ('kills', 'op_hits', 'plants'):
        out[table].extend(cur[table])


def work(task):
    path, series, maps, roster, eligible, callouts = task
    return extract_details(jsonlines(path, WANTED), series, maps, roster, eligible, callouts)


def is_low_rate(event):
    return event.startswith('VCT Americas') and '2025' in event


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--data-dir', type=Path, default=Path(os.environ.get('STL_DATA_DIR', Path.home() / 'PycharmProjects/stl-hackathon-2026-grid-starter')))
    parser.add_argument('--db', type=Path, default=Path(os.environ.get('SCOUTING_DB_PATH', ROOT / 'data/scouting.db')))
    args = parser.parse_args()
    callouts = load_callouts(args.db.parent / 'callouts.json')
    maps, rosters, eligible, tasks = {}, {}, {}, []
    for r in rows(args.data_dir / 'meta/games.csv'):
        if r['title'] == 'val' and r['session_valid'] == 'True' and r['finished'] == 'True':
            maps.setdefault(r['series_id'], {})[(int(r['session']), r['game_id'])] = r['map'].lower()
    for r in rows(args.data_dir / 'meta/rosters.csv'):
        if r['title'] == 'val':
            rosters.setdefault(r['series_id'], {})[(int(r['session']), r['game_id'], r['player_id'])] = {
                'player_name': r['player_name'], 'character_name': r['character_name']}
    db = sqlite3.connect(args.db)
    for series, game, number in db.execute('SELECT DISTINCT series, game, round FROM rounds'):
        eligible.setdefault(series, set()).add((game, number))
    db.executescript(SCHEMA)
    for name, points in callouts.items():
        spawn = {p[0]: radar(name, {'x': p[2], 'y': p[3]}) for p in points if p[1] == 'Spawn'}
        a, d = spawn.get('Attacker Side'), spawn.get('Defender Side')
        if a and d:
            db.execute('INSERT INTO spawns VALUES (?,?,?,?,?)', (name, *a, *d))
    for r in rows(args.data_dir / 'val/series.csv'):
        sid = r['series_id']
        if sid in eligible:
            db.execute('INSERT INTO series_info VALUES (?,?,?,?)', (sid, r['event'], r['scheduled_start'][:10], int(is_low_rate(r['event']))))
            tasks.append((args.data_dir / r['file'], sid, maps[sid], rosters[sid], eligible[sid], callouts))
    with ProcessPoolExecutor() as pool:
        for part in pool.map(work, tasks, chunksize=4):
            for table, values in part.items():
                if values:
                    db.executemany(f'INSERT OR REPLACE INTO {table} VALUES ({",".join("?" * len(values[0]))})', values)
    # Name the location of every cast ingest.py stored. Callouts are compared in radar space.
    radar_callouts = {name: [(p[0], p[1], *xy) for p in pts if (xy := radar(name, {'x': p[2], 'y': p[3]}))]
                      for name, pts in callouts.items()}
    if 'zone' not in {c[1] for c in db.execute('PRAGMA table_info(casts)')}:
        db.execute('ALTER TABLE casts ADD COLUMN zone TEXT')
    casts = db.execute('''SELECT c.rowid, c.x, c.y, r.map FROM casts c
        JOIN rounds r ON r.series=c.series AND r.game=c.game AND r.round=c.round AND r.team=c.team''').fetchall()
    db.executemany('UPDATE casts SET zone=? WHERE rowid=?',
                   ((zone_name(radar_callouts.get(name), {'x': x, 'y': y}), rowid) for rowid, x, y, name in casts))
    db.executescript(INDEXES)
    db.commit()
    db.execute('VACUUM')
    for table in ('team_rounds', 'loadouts', 'kills', 'op_hits', 'plants', 'casts'):
        print(table, db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0])
    db.close()


if __name__ == '__main__':
    main()
