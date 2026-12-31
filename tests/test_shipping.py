import unittest

from services.shipping import select_pairings


class ShippingPairingTests(unittest.TestCase):
    def test_initiator_is_always_in_first_pair_and_pairs_are_disjoint(self):
        eligible = {1: "male", 2: "female", 3: "male", 4: "female", 5: "male", 6: "female"}
        pairs = select_pairings(1, eligible, {}, set(), max_pairs=3)
        self.assertEqual(len(pairs), 3)
        self.assertIn(1, pairs[0])
        used_users = [user_id for pair in pairs for user_id in pair]
        self.assertEqual(len(used_users), len(set(used_users)))
        self.assertTrue(all(eligible[a] != eligible[b] for a, b in pairs))

    def test_does_not_repeat_previously_used_initiator_pair(self):
        eligible = {1: "male", 2: "female", 3: "female"}
        pairs = select_pairings(1, eligible, {}, {(1, 2)}, max_pairs=2)
        self.assertEqual(len(pairs), 1)
        self.assertEqual(set(pairs[0]), {1, 3})

    def test_unknown_gender_cannot_be_paired(self):
        eligible = {1: "unknown", 2: "female", 3: "male"}
        self.assertEqual(select_pairings(1, eligible, {}, set()), [])

    def test_same_gender_pair_is_never_selected(self):
        eligible = {1: "male", 2: "male", 3: "female", 4: "female"}
        pairs = select_pairings(1, eligible, {}, set(), max_pairs=3)
        self.assertTrue(all(eligible[a] != eligible[b] for a, b in pairs))


if __name__ == "__main__":
    unittest.main()
