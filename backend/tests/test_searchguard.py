# Search protection logic tests. Pure Python:  python -m unittest tests.test_searchguard -v
import hashlib
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import searchguard as sg  # noqa: E402

SECRET = "test-secret-for-search-guard"
NOW = 1_800_000_000.0


class LeadingZeroBitsTests(unittest.TestCase):
    def test_counts_bits(self):
        self.assertEqual(sg.leading_zero_bits(b"\x00\x00\xff"), 16)
        self.assertEqual(sg.leading_zero_bits(b"\x00\x0f"), 12)
        self.assertEqual(sg.leading_zero_bits(b"\x80"), 0)
        self.assertEqual(sg.leading_zero_bits(b"\x01"), 7)
        self.assertEqual(sg.leading_zero_bits(b"\x00\x00"), 16)


class ChallengeTests(unittest.TestCase):
    def test_a_correct_answer_is_accepted(self):
        ch = sg.make_challenge(SECRET, 12, NOW)
        answer = sg.solve(ch)
        self.assertEqual(sg.check_solution(SECRET, ch, answer, NOW + 1), "")
        # the answer really has the zero bits (checked independently of the module under test)
        digest = hashlib.sha256(f"{ch['nonce']}:{answer}".encode()).digest()
        self.assertTrue(int.from_bytes(digest, "big") >> (256 - 12) == 0)

    def test_wrong_answers_and_tampering_are_refused(self):
        ch = sg.make_challenge(SECRET, 16, NOW)
        wrong = next(str(n) for n in range(100000) if sg.leading_zero_bits(hashlib.sha256(f"{ch['nonce']}:{n}".encode()).digest()) < 16)
        self.assertEqual(sg.check_solution(SECRET, ch, wrong, NOW), "wrong")
        easier = {**ch, "bits": 8}                                   # asking for an easier puzzle breaks the signature
        self.assertEqual(sg.check_solution(SECRET, easier, sg.solve(easier), NOW), "forged")
        self.assertEqual(sg.check_solution("another-secret", ch, sg.solve(ch), NOW), "forged")
        self.assertEqual(sg.check_solution(SECRET, {**ch, "nonce": "0" * 24}, "1", NOW), "forged")

    def test_expired_and_malformed(self):
        ch = sg.make_challenge(SECRET, 8, NOW)
        self.assertEqual(sg.check_solution(SECRET, ch, sg.solve(ch), NOW + sg.CHALLENGE_TTL_SECONDS + 5), "expired")
        for bad_ch, bad_ans in ((None, "1"), ({}, "1"), (ch, None), (ch, "abc"), (ch, "1" * 13), ({**ch, "bits": "x"}, "1"), ({**ch, "bits": 2}, "1")):
            self.assertEqual(sg.check_solution(SECRET, bad_ch, bad_ans, NOW), "malformed", (bad_ch, bad_ans))

    def test_difficulty_is_limited_to_a_sane_range(self):
        self.assertEqual(sg.make_challenge(SECRET, 1, NOW)["bits"], sg.MIN_BITS)
        self.assertEqual(sg.make_challenge(SECRET, 99, NOW)["bits"], sg.MAX_BITS)

    def test_each_challenge_can_be_used_once(self):
        used = sg.UsedChallenges()
        self.assertTrue(used.take("n1", 100, NOW))
        self.assertFalse(used.take("n1", 100, NOW))
        self.assertTrue(used.take("n2", 100, NOW))

    def test_used_list_cleans_itself(self):
        used = sg.UsedChallenges(limit=3)
        for i in range(4): used.take(f"old{i}", 10, NOW)           # all expired by NOW
        self.assertTrue(used.take("fresh", NOW + 50, NOW))
        self.assertLessEqual(len(used._seen), 2)


class PassTests(unittest.TestCase):
    def test_pass_works_until_it_expires(self):
        token = sg.make_pass(SECRET, 30, NOW)
        self.assertTrue(sg.check_pass(SECRET, token, NOW + 29 * 60))
        self.assertFalse(sg.check_pass(SECRET, token, NOW + 31 * 60))

    def test_forged_or_odd_passes_are_refused(self):
        token = sg.make_pass(SECRET, 30, NOW)
        exp, rand, sig = token.split(".")
        for bad in (None, "", "a.b", f"{int(exp) + 99999}.{rand}.{sig}", f"{exp}.{rand}.{'0' * 40}", f"x.{rand}.{sig}", token + "x" * 200, 5):
            self.assertFalse(sg.check_pass(SECRET, bad, NOW), bad)
        self.assertFalse(sg.check_pass("another-secret", token, NOW))


if __name__ == "__main__":
    unittest.main()
