"""The V3 people switch (people_model, decision M28): the Terraform wiring
matches what the code reads. No Terraform runs here: this reads the .tf text,
so a Lambda left out of the switch fails in CI rather than in the sandbox.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TF = ROOT / "infra" / "terraform"
WORKFLOW = (ROOT / ".github" / "workflows" / "deploy-lambda.yml").read_text()

# Lambda -> (its Terraform file, the code it runs)
GROUP = {
    "reference-api": ("reference_api.tf", "reference-api"),
    "campaigns-api": ("campaigns_api.tf", "campaigns-api"),
    "tracking": ("legacy_lambdas.tf", "tracking"),
    "tracking-worker": ("tracking_queue.tf", "tracking"),
    "insights-api": ("insights_api.tf", "insights-api"),
    "insights-builder": ("insights_builder.tf", "insights-api"),
    "insights-summarise": ("insights_summaries.tf", "insights-api"),
}
# Terraform file -> the archive that ships the code (tracking ships through the workflow)
ARCHIVES = ("reference_api.tf", "campaigns_api.tf", "tracking_queue.tf", "insights_api.tf")
# Terraform file -> where its V3 grant is
GRANTS = ("campaigns_api.tf", "tracking_landing_page.tf", "tracking_queue.tf", "insights_api.tf")


def tf(name):
    return (TF / name).read_text()


def test_the_switch_adds_the_v3_environment_only_when_on():
    tables = tf("v3_tables.tf")
    block = tables[tables.index("people_v3_env = "):].split("} : {}")[0]
    assert 'var.people_model == "v3" ? {' in block
    assert re.search(r'PEOPLE_MODEL\s*=\s*"v3"', block) and re.search(r"V3_TABLE_PREFIX\s*=", block)


def test_every_lambda_of_the_group_gets_the_switch_and_reads_it():
    for fn, (name, code) in GROUP.items():
        assert "local.people_v3_env" in tf(name), fn
        assert "PEOPLE_MODEL" in (ROOT / "backend" / code / "lambda_function.py").read_text(), fn


def test_every_archive_ships_the_people_module():
    for name in ARCHIVES:
        text = tf(name)
        assert 'filename = "v3_people.py"' in text and 'filename = "vshield_data.py"' in text, name
    assert "backend/shared/v3_people.py" in WORKFLOW and "backend/shared/vshield_data.py" in WORKFLOW


def test_the_v3_table_has_the_directory_index():
    tables = tf("v3_tables.tf")
    block = tables[tables.index('"master-user-database" = {'):tables.index('"userlists-data"')]
    assert re.search(r'name\s*=\s*"directory-index"', block)
    assert re.search(r'hash\s*=\s*"directory"', block) and re.search(r'range\s*=\s*"nameKey"', block)


def test_the_switch_needs_the_tables_and_defaults_to_off():
    assert re.search(r'var\.people_model != "v3" \|\| var\.v3_tables', tf("reference_api.tf"))
    variables = tf("variables.tf")
    block = variables[variables.index('variable "people_model"'):]
    block = block[:block.index("\n}\n")]
    assert 'default     = ""' in block and 'contains(["", "v3"], var.people_model)' in block
    assert re.search(r'^people_model\s*=\s*"(v3|)"', (TF / "environments" / "free.tfvars").read_text(), re.M)


def test_v3_grants_exist_only_with_the_tables():
    for name in GRANTS:
        text = tf(name)
        assert 's if var.v3_tables]' in text and 'lookup(local.v3_table_arns, "master-user-database", "")' in text, name
        assert "var.v3_tables ? [" not in text, name
