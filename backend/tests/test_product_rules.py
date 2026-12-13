# Product availability rules. Pure Python:  python -m unittest tests.test_product_rules -v
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from product_rules import AVAILABILITY_VALUES, normalize_availability as norm  # noqa: E402


class AvailabilityTests(unittest.TestCase):
    def test_stored_values_stay_as_they_are(self):
        for v in AVAILABILITY_VALUES:
            self.assertEqual(norm(v), v)

    def test_friendly_text_from_a_csv(self):
        self.assertEqual(norm("Available"), "available")
        self.assertEqual(norm("  AVAILABLE  "), "available")
        self.assertEqual(norm("Available on order"), "on_order")
        self.assertEqual(norm("available-on-order"), "on_order")
        self.assertEqual(norm("On Order"), "on_order")
        self.assertEqual(norm("Not available"), "not_available")
        self.assertEqual(norm("Out of stock"), "not_available")
        self.assertEqual(norm("unavailable"), "not_available")

    def test_empty_means_available(self):
        for v in (None, "", "   "):
            self.assertEqual(norm(v), "available")

    def test_unknown_text_is_left_for_the_model_to_refuse(self):
        self.assertEqual(norm("maybe tomorrow"), "maybe tomorrow")
        self.assertNotIn(norm("maybe tomorrow"), AVAILABILITY_VALUES)
        self.assertEqual(norm(5), 5)


if __name__ == "__main__":
    unittest.main()
