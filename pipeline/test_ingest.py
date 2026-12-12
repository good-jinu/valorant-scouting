import unittest

from ingest import extract, radar


class IngestTest(unittest.TestCase):
    def setUp(self):
        self.games = {(1, 'g'): {'team1_id': 'a', 'team2_id': 'b', 'map': 'Split'}}
        self.roster = {(1, 'g', 'p'): {'team_id': 'a', 'player_name': 'player', 'character_name': 'cypher'}}
        self.supplement = {'cast': {'game_id': 'g', 'player_id': 'p', 'quality': 'ok', 'interpolated': {'position': {'x': 0, 'y': 0}}}}
        self.start = {'type': 'game-started-round', 'actor': {'id': 'g'}, 'target': {'state': {'sequenceNumber': 1, 'teams': [{'id': 'a', 'side': 'defender'}, {'id': 'b', 'side': 'attacker'}]}}}
        self.cast = {'id': 'cast', 'type': 'player-used-ability', 'actor': {'id': 'p', 'state': {'teamId': 'a', 'side': 'defender'}}, 'target': {'id': 'trapwire'}}
        self.win = {'type': 'team-won-round', 'actor': {'id': 'a'}}

    def run_events(self, events):
        return extract([{'events': events}], 's', self.games, self.roster, self.supplement)

    def test_completed_and_all_ability_names(self):
        rounds, casts = self.run_events([self.start, self.cast, self.win])
        self.assertEqual(len(rounds), 2)
        self.assertEqual(rounds[0][4:], ('split', 'defender'))
        self.assertEqual(casts[0][4:7], ('player', 'cypher', 'trapwire'))
        self.assertEqual(casts[0][7:], radar('split', {'x': 0, 'y': 0}))

    def test_incomplete_and_reversed_rounds_are_excluded(self):
        self.assertEqual(self.run_events([self.start, self.cast]), ([], []))
        self.assertEqual(self.run_events([self.start, self.cast, self.win, {'type': 'team-!won-round'}]), ([], []))

    def test_duplicate_round_discards_game(self):
        self.assertEqual(self.run_events([self.start, self.win, self.start, self.win]), ([], []))

    def test_out_of_bounds_and_bad_quality(self):
        self.assertIsNone(radar('split', {'x': 999999, 'y': 0}))
        self.supplement['cast']['quality'] = 'gap_exceeded'
        self.assertEqual(self.run_events([self.start, self.cast, self.win])[1], [])


if __name__ == '__main__':
    unittest.main()