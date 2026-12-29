import unittest

from details import extract_details, full_kit, is_armed, is_low_rate, plant_site, shield_of, zone_name

POINTS = [('A', 'Site', 0, 0), ('A', 'Main', 100, 0), ('B', 'Site', 1000, 0)]


def event(typ, stamp, actor=None, target=None, **extra):
    return {'occurredAt': f'2026-01-01T00:00:{stamp:06.3f}Z',
            'events': [{'type': typ, 'actor': actor or {}, 'target': target or {}, **extra}]}


def player(pid, *items):
    return {'id': pid, 'inventory': {'items': [{'id': i} for i in items]}}


def state(money, *op_items):
    return {'games': [{'id': 'g-1', 'teams': [
        {'id': 'a', 'money': money, 'loadoutValue': 22000, 'players': [player('p', *op_items)]},
        {'id': 'b', 'money': money, 'loadoutValue': 20000, 'players': [player('q', 'vandal', 'lightshield')]}]}]}


def at(x, **round_state):
    return {'state': {'game': {'position': {'x': x, 'y': 0}}}, 'stateDelta': {'round': round_state}}


class DetailsTest(unittest.TestCase):
    def run_events(self, *events, eligible=(('g', 1),)):
        roster = {(1, 'g-1', p): {'player_name': p.upper(), 'character_name': 'jett'} for p in 'pq'}
        return extract_details(events, 's', {(1, 'g-1'): 'split'}, roster, set(eligible), {'split': POINTS})

    def opening(self):
        return [event('game-started-round', 0, {'id': 'g-1'}, {'state': {'sequenceNumber': 1}}),
                event('round-started-freezetime', 0, seriesState=state(20000)),
                event('round-ended-freezetime', 10, seriesState=state(1000, 'operator', 'ghost', 'heavyshield'))]

    def test_operator_kill_is_attributed_by_the_source(self):
        out = self.run_events(
            *self.opening(),
            event('player-damaged-player', 25, {'id': 'p', **at(90, damageDealtSources=[{'source': {'name': 'operator'}}])}, {'id': 'q'}),
            event('player-killed-player', 25, {'id': 'p', **at(90, weaponKills={'operator': 1})}, {'id': 'q', **at(990)}),
            event('team-won-round', 30, {'id': 'a'}))
        kill = out['kills'][0]
        self.assertEqual(kill[3:8], ('a', 'P', 'jett', 'operator', 15.0))
        self.assertEqual((kill[10], kill[17]), ('A Main', 'B Site'))
        self.assertEqual(out['op_hits'][0][6], 15.0)
        loadouts = {r[4]: r for r in out['loadouts']}
        self.assertEqual(loadouts['P'][9:], (1, 0, 0))
        self.assertEqual(loadouts['Q'][9:], (0, 0, 1))
        self.assertEqual(out['team_rounds'][0][:7], ('s', 'g', 1, 'a', 1, 20000, 1000))

    def test_kill_without_a_weapon_stays_unattributed(self):
        out = self.run_events(*self.opening(),
                              event('player-killed-player', 25, {'id': 'p', **at(0)}, {'id': 'q', **at(0)}),
                              event('team-won-round', 30, {'id': 'a'}))
        self.assertIsNone(out['kills'][0][6])

    def test_team_only_plant_is_kept_without_a_site(self):
        plant = event('team-completed-plantBomb', 40, {'id': 'a'})
        by_player = event('player-completed-plantBomb', 40, {'id': 'p', **at(90)})
        end = event('team-won-round', 50, {'id': 'a'})
        self.assertEqual(self.run_events(*self.opening(), plant, end)['plants'], [('s', 'g', 1, 'a', None, 30.0, None)])
        self.assertEqual(self.run_events(*self.opening(), plant, by_player, end)['plants'], [('s', 'g', 1, 'a', 'P', 30.0, 'A')])

    def test_roster_entries_without_an_agent_are_not_players(self):
        roster = {(1, 'g-1', 'p'): {'player_name': 'P', 'character_name': 'jett'},
                  (1, 'g-1', 'q'): {'player_name': 'Coach', 'character_name': ''}}
        out = extract_details([*self.opening(), event('team-won-round', 50, {'id': 'a'})], 's', {(1, 'g-1'): 'split'},
                              roster, {('g', 1)}, {'split': POINTS})
        self.assertEqual([r[4] for r in out['loadouts']], ['P'])

    def test_unfinished_and_ineligible_rounds_are_dropped(self):
        self.assertFalse(any(self.run_events(*self.opening()).values()))
        self.assertFalse(any(self.run_events(*self.opening(), event('team-won-round', 30, {'id': 'a'}), eligible=()).values()))

    def test_shield_falls_back_to_armor_points(self):
        shields = [shield_of({'currentArmor': a}, ids) for a, ids in ((50, []), (25, []), (0, []), (25, ['regenshield']))]
        self.assertEqual(shields, ['heavyshield', 'lightshield', None, 'regenshield'])

    def test_buy_state_needs_all_five_players(self):
        five = [{**player(f'p{i}', 'vandal', 'heavyshield' if i < 4 else 'lightshield'), 'money': i * 100} for i in range(5)]
        full = {'games': [{'id': 'g-1', 'teams': [{'id': 'a', 'money': 1000, 'loadoutValue': 22000, 'players': five}]}]}
        roster = {(1, 'g-1', p['id']): {'player_name': p['id'], 'character_name': 'jett'} for p in five}
        run = lambda known: extract_details(
            [self.opening()[0], event('round-ended-freezetime', 10, seriesState=full), event('team-won-round', 30, {'id': 'a'})],
            's', {(1, 'g-1'): 'split'}, known, {('g', 1)}, {'split': POINTS})['team_rounds'][0][-3:]
        self.assertEqual(run(roster), (4, 5, '[0, 100, 200, 300, 400]'))
        self.assertEqual(run(dict(list(roster.items())[:4])), (None, None, None))

    def test_full_kit_and_armed(self):
        self.assertTrue(full_kit(['classic', 'operator'], 'regenshield'))
        self.assertFalse(full_kit(['vandal'], 'lightshield'))
        self.assertFalse(full_kit(['guardian'], 'heavyshield'))
        self.assertEqual([is_armed(*a) for a in ((['stinger'], None), (['sheriff'], 'lightshield'), (['sheriff'], None), (['classic'], 'heavyshield'))],
                         [True, True, False, False])

    def test_zones_and_low_rate(self):
        self.assertEqual(zone_name(POINTS, {'x': 80, 'y': 0}), 'A Main')
        self.assertEqual(plant_site(POINTS, {'x': 80, 'y': 0}), 'A')
        self.assertIsNone(zone_name(None, {'x': 0, 'y': 0}))
        self.assertTrue(is_low_rate('VCT Americas - Stage 1 2025'))
        self.assertFalse(is_low_rate('Game Changers NA - Split 1 2025'))


if __name__ == '__main__':
    unittest.main()
