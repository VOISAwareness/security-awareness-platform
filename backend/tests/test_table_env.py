"""One environment variable per table (docs/database-v3-migration.md, G2).

The Lambdas that used to build every table name from TABLE_PREFIX now read
<NAME>_TABLE for each table and fall back to <TABLE_PREFIX>-<name>. These tests
check the helper behaves the same in every one of them, that no table name is
still built from the prefix outside it, and that Terraform gives each function
a variable for every table its code names (infra/terraform/table_env.tf).

The helper is compiled on its own from each source file, so no Lambda is
imported (no boto3 clients, no AWS) -- CI has no AWS credentials or region.
"""
import ast
import os
import re
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
TF = REPO / "infra" / "terraform"

# Lambda source folder -> its key in table_env.tf's tables_used, and the
# Terraform files whose function runs that source.
FUNCTIONS = {
    "campaigns-api": ("campaigns-api", ["campaigns_api.tf"]),
    "insights-api": ("insights", ["insights_api.tf", "insights_builder.tf", "insights_summaries.tf"]),
    "package-extract": ("package-extract", ["package_extract.tf"]),
    "points-engine": ("points-engine", ["points_engine.tf"]),
    "recipient-ingest": ("recipient-ingest", ["recipient_ingest.tf"]),
    "reference-api": ("reference-api", ["reference_api.tf"]),
    "report-pull": ("report-pull", ["report_pull.tf"]),
}


def source(folder):
    return (REPO / "backend" / folder / "lambda_function.py").read_text()


def helper(folder, prefix, environ):
    """table_name() from the folder's source, run against `environ`."""
    tree = ast.parse(source(folder))
    fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "table_name")
    module = ast.Module(body=[fn], type_ignores=[])
    fake_os = type("FakeOs", (), {"environ": environ})
    namespace = {"os": fake_os, "TABLE_PREFIX": prefix}
    exec(compile(module, f"{folder}/table_name", "exec"), namespace)
    return namespace["table_name"]


def tf_tables_used():
    text = (TF / "table_env.tf").read_text()
    block = text[text.index("tables_used = {"):text.index("# function -> {")]
    used = {}
    for key, body in re.findall(r'"([a-z-]+)"\s*=\s*\[(.*?)\]', block, re.S):
        used[key] = set(re.findall(r'"([a-z-]+)"', body))
    return used


def tf_table_names():
    text = (TF / "table_env.tf").read_text()
    block = text[text.index("table_names = {"):text.index("tables_used = {")]
    return set(re.findall(r'^\s*"([a-z-]+)"\s*=\s*aws_dynamodb_table\.', block, re.M))


def names_in_code(folder):
    """The tables the code names: every table_name("x") / table("x"), and, for
    reference-api, whose routes map to tables by name, every known table name
    that appears as a string."""
    code = source(folder)
    names = set(re.findall(r'table(?:_name)?\("([a-z-]+)"\)', code))
    if folder == "reference-api":
        names |= {t for t in tf_table_names() if f'"{t}"' in code}
    # insights-api reads SUMMARIES_TABLE for this one, set in insights_*.tf.
    names.discard("insights-summaries")
    return names


@pytest.mark.parametrize("folder", FUNCTIONS)
def test_own_variable_wins(folder):
    table_name = helper(folder, "p", {"LANDING_PAGES_TABLE": "vf-dev-landing-page-catalogue"})
    assert table_name("landing-pages") == "vf-dev-landing-page-catalogue"


@pytest.mark.parametrize("folder", FUNCTIONS)
def test_falls_back_to_the_prefix(folder):
    table_name = helper(folder, "security-awareness-poc", {})
    assert table_name("training-assignments") == "security-awareness-poc-training-assignments"


@pytest.mark.parametrize("folder", FUNCTIONS)
def test_neither_set_is_a_clear_error(folder):
    table_name = helper(folder, "", {})
    with pytest.raises(KeyError, match="SCENARIO_DRAFTS_TABLE or TABLE_PREFIX"):
        table_name("scenario-drafts")


@pytest.mark.parametrize("folder", FUNCTIONS)
def test_no_table_name_built_from_the_prefix_outside_the_helper(folder):
    code = source(folder)
    built = re.findall(r'f"\{TABLE_PREFIX\}-[^"]*"', code)
    assert built == ['f"{TABLE_PREFIX}-{name}"'], built


def test_the_helper_is_the_same_everywhere():
    bodies = set()
    for folder in FUNCTIONS:
        tree = ast.parse(source(folder))
        fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "table_name")
        bodies.add(ast.dump(fn))
    assert len(bodies) == 1


@pytest.mark.parametrize("folder", FUNCTIONS)
def test_terraform_sets_a_variable_for_every_table_the_code_names(folder):
    key, _files = FUNCTIONS[folder]
    used = tf_tables_used()[key]
    missing = names_in_code(folder) - used
    assert not missing, f"{folder}: add {sorted(missing)} to tables_used[\"{key}\"] in table_env.tf"


def test_every_listed_table_exists():
    known = tf_table_names()
    for key, used in tf_tables_used().items():
        assert used <= known, f"{key}: unknown tables {sorted(used - known)}"


@pytest.mark.parametrize("folder", FUNCTIONS)
def test_each_function_gets_its_table_variables(folder):
    key, files = FUNCTIONS[folder]
    for name in files:
        text = (TF / name).read_text()
        assert f'variables = merge(local.table_env["{key}"], {{' in text, name


def test_insights_summaries_keeps_its_own_variable():
    # insights-api reads SUMMARIES_TABLE first (set by insights_*.tf).
    assert 'os.environ.get("SUMMARIES_TABLE") or table_name("insights-summaries")' in source("insights-api")


def test_environment_is_untouched_by_these_tests():
    assert "LANDING_PAGES_TABLE" not in os.environ
