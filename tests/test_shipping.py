import unittest

from services.shipping import select_any_pairings


class ShippingPairingTests(unittest.TestCase):
    def test_pairs_are_disjoint_and_include_only_moderators(self):
        moderators = [1, 2, 3, 4, 5, 6]
        pairs = select_any_pairings(moderators, set(), max_pairs=3)
        self.assertEqual(len(pairs), 3)
        used_users = [user_id for pair in pairs for user_id in pair]
        self.assertEqual(len(used_users), len(set(used_users)))
        self.assertTrue(set(used_users).issubset(moderators))

    def test_does_not_repeat_existing_pairs_when_alternatives_exist(self):
        pairs = select_any_pairings([1, 2, 3, 4], {(1, 2), (3, 4)}, max_pairs=2)
        self.assertEqual(len(pairs), 2)
        self.assertNotIn(tuple(sorted(pairs[0])), {(1, 2), (3, 4)})
        self.assertNotIn(tuple(sorted(pairs[1])), {(1, 2), (3, 4)})

    def test_handles_too_few_moderators(self):
        self.assertEqual(select_any_pairings([1], set()), [])


if __name__ == "__main__":
    unittest.main()
