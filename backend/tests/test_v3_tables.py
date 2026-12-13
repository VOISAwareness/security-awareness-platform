"""The V3 tables in Terraform (infra/terraform/v3_tables.tf) match the code.

Every table the copy script writes and the data-access module reads must be
defined, with the key the code uses and the indexes it queries; the tables
must be off by default (so today's plan is unchanged) and named
<name_prefix>-v3-<table>, inside the Terraform role's table permissions.

The Terraform file is read as text (CI has no Terraform or AWS).
"""
import re
from pathlib import Path

import pytest

from migration import copy_convert as cc
from shared import vshield_data as vd

TF = Path(__file__).resolve().parents[2] / "infra" / "terraform"
SOURCE = (TF / "v3_tables.tf").read_text()


def specs():
    """table name -> the text of its entry in local.v3_table_specs."""
    start = SOURCE.index("v3_table_specs = {")
    body, depth, out, current = SOURCE[start:].splitlines()[1:], 1, {}, None
    for line in body:
        if depth == 1:
            m = re.match(r'\s*"([a-z0-9-]+)"\s*=\s*\{', line)
            if m:
                current = m.group(1)
                out[current] = ""
        if current:
            out[current] += line + "\n"
        depth += line.count("{") - line.count("}")
        if depth == 0:
            return out
        if depth == 1:
            current = None
    raise AssertionError("v3_table_specs is not closed")


SPECS = specs()
SHARED_INDEXES = {  # local name -> index name
    m.group(1): m.group(2)
    for m in re.finditer(r'(v3_[a-z_]+)\s*=\s*\{\s*name\s*=\s*"([A-Za-z-]+)"', SOURCE)
}


def indexes(table):
    text = SPECS[table]
    named = set(re.findall(r'name\s*=\s*"([A-Za-z-]+)"', text))
    return named | {SHARED_INDEXES[n] for n in re.findall(r"local\.(v3_[a-z_]+)", text)}


def keys(table):
    text = SPECS[table].split("gsis")[0]  # the table's own keys, not its indexes
    hash_ = re.search(r'\bhash\s*=\s*"([A-Za-z]+)"', text).group(1)
    range_ = re.search(r'\brange\s*=\s*"([A-Za-z]+)"', text)
    return (hash_, range_.group(1)) if range_ else (hash_,)


def copy_targets():
    """(table, key) for every table copy_convert writes."""
    text = Path(cc.__file__).read_text()
    out = {(t, tuple(re.findall(r'"([A-Za-z]+)"', k))) for t, k in re.findall(r'Out\("([a-z-]+)", \(([^)]*)\)', text)}
    out |= {(cc.SCENARIOS.target, (cc.SCENARIOS.new_key,)), (cc.LANDING_PAGES.target, (cc.LANDING_PAGES.new_key,))}
    out |= {(t, (new_key,)) for t, (_, new_key, *_) in cc.TRAINING.items()}
    out |= {("training-assignments", ("userEmail", "assignmentId")), ("points-ledger", ("userEmail", "entryId")),
            ("gamification-rules", ("scopeId",)), ("settings", ("settingId",))}
    return out


def test_twenty_seven_tables():
    assert len(SPECS) == 27  # the 26 of M19, and scenario-drafts (M39)


def test_only_the_autosave_table_has_fixed_capacity():
    """scenario-drafts keeps today's small provisioned capacity; every other
    V3 table is on demand (M39)."""
    fixed = {t for t, text in SPECS.items() if re.search(r"\bcapacity\s*=", text)}
    assert fixed == {"scenario-drafts"}
    assert re.search(r"\bcapacity\s*=\s*5\b", SPECS["scenario-drafts"])
    assert 'billing_mode   = each.value.capacity == null ? "PAY_PER_REQUEST" : "PROVISIONED"' in SOURCE


@pytest.mark.parametrize("table,key", sorted(copy_targets()))
def test_every_table_the_copy_writes_is_defined_with_its_key(table, key):
    assert table in SPECS
    assert keys(table) == key


@pytest.mark.parametrize("entity", [vd.SCENARIOS, vd.LANDING_PAGES, vd.ANNOUNCEMENT_TEMPLATES])
def test_draft_tables_have_the_module_s_indexes(entity):
    assert keys(entity.table) == (entity.key,)
    assert {vd.STATUS_INDEX, vd.DRAFTS_INDEX} <= indexes(entity.table)


def test_training_content_lists_published_rows_by_index():
    for table in cc.TRAINING:
        assert vd.STATUS_INDEX in indexes(table)


def test_audit_log_matches_the_audit_row():
    assert vd.AUDIT_TABLE in SPECS
    row = vd.audit_row("publish", "a@example.com", "scenarios", "SC00001", "2026-01-02T03:04:05.000Z")
    assert all(k in row for k in keys(vd.AUDIT_TABLE))


@pytest.mark.parametrize("table", ["campaign-outcome", "announcement-outcome"])
def test_outcome_tables(table):
    assert {"trackingToken-index", "recipientEmail-sentAt-index", "sesMessageId-index"} <= indexes(table)
    assert re.search(r"\bstream\s*=\s*true", SPECS[table]) and re.search(r"\bttl\s*=\s*true", SPECS[table])


def test_campaigns_and_rollouts_keep_the_scheduler_index():
    for table in ("campaigns", "announcement-rollout"):
        assert {"status-startAt-index", vd.DRAFTS_INDEX} <= indexes(table)


def test_leaderboard_index_is_kept():
    assert "board-points-index" in indexes("points-ledger")


def test_off_by_default_and_named_inside_the_project_prefix():
    variables = (TF / "variables.tf").read_text()
    block = variables[variables.index('variable "v3_tables"'):]
    assert re.search(r"default\s*=\s*false", block[:block.index("}\n")])
    assert "if var.v3_tables" in SOURCE
    assert 'name           = "${var.name_prefix}-v3-${each.key}"' in SOURCE


def test_protected_like_today_s_tables():
    assert "deletion_protection_enabled = var.table_deletion_protection" in SOURCE
    assert "enabled = var.table_backups" in SOURCE
    # on demand, but for the autosave table's fixed capacity (M39)
    assert 'billing_mode   = each.value.capacity == null ? "PAY_PER_REQUEST" : "PROVISIONED"' in SOURCE
