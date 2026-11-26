# Unit tests for PIN-territory routing (pure logic: no server, database or network needed).
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from territory import (clean_pin, find_conflicts, is_valid_pin, match_distributor,  # noqa: E402
                       normalize_whatsapp, parse_prefixes)


def test_pin_validation():
    assert is_valid_pin("823001")
    assert not is_valid_pin("023001")      # cannot start with 0
    assert not is_valid_pin("82300")       # too short
    assert not is_valid_pin("8230011")     # too long
    assert clean_pin("823 001") == "823001"


def test_parse_prefixes_accepts_text_and_dedupes():
    assert parse_prefixes("823, 824  823\n800001") == ["823", "824", "800001"]
    assert parse_prefixes(["823", "824"]) == ["823", "824"]
    assert parse_prefixes("") == []
    assert parse_prefixes(None) == []


@pytest.mark.parametrize("bad", ["8", "0823", "8230011", "abc", "82a"])
def test_parse_prefixes_rejects_bad_values(bad):
    with pytest.raises(ValueError):
        parse_prefixes(bad)


def test_longest_prefix_wins():
    rules = [("82", "A"), ("823", "B"), ("823001", "C")]
    assert match_distributor("823001", rules) == "C"   # exact PIN carve-out
    assert match_distributor("823002", rules) == "B"
    assert match_distributor("821000", rules) == "A"
    assert match_distributor("800001", rules) is None  # nobody covers it -> unassigned


def test_no_rules_means_unassigned():
    assert match_distributor("823001", []) is None


def test_conflicts_only_for_exact_same_prefix_of_another_owner():
    rules = [("823", "A"), ("824", "B")]
    assert find_conflicts(["823", "825"], rules, own_id="B") == {"823": "A"}
    assert find_conflicts(["824"], rules, own_id="B") == {}          # own prefix is fine
    assert find_conflicts(["823001"], rules, own_id="B") == {}       # carve-out inside 823 is allowed


@pytest.mark.parametrize("raw,expected", [
    ("9109236117", "919109236117"),
    ("09109236117", "919109236117"),
    ("+91 91092 36117", "919109236117"),
    ("00919109236117", "919109236117"),
    ("919109236117", "919109236117"),
])
def test_whatsapp_numbers_get_country_code(raw, expected):
    assert normalize_whatsapp(raw) == expected


@pytest.mark.parametrize("raw", ["", "12345", "5109236117", "abc"])
def test_whatsapp_rejects_bad_numbers(raw):
    with pytest.raises(ValueError):
        normalize_whatsapp(raw)
