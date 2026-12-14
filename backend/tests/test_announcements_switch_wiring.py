"""The Terraform wiring of the V3 announcements switch (announcements_model,
decision M24) matches what the code reads, for every Lambda of the group.

No Terraform runs here: this reads the .tf text, so a Lambda left out of the
switch, or a renamed variable, fails in CI rather than in the sandbox.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TF = ROOT / "infra" / "terraform"
WORKFLOW = (ROOT / ".github" / "workflows" / "deploy-lambda.yml").read_text()

# Lambda -> (its Terraform file, its code); tracking's code is shipped by the workflow
GROUP = {
    "reference-api": "reference_api.tf",
    "campaign-scheduler": "campaign_scheduler.tf",
    "announcement-sender": "announcement_sender.tf",
    "announcement-feedback": "announcement_feedback.tf",
    "points-engine": "points_engine.tf",
    "tracking": "legacy_lambdas.tf",
}
SHARED = ("v3_rollouts.py", "v3_announcements.py", "vshield_data.py")


def tf(name):
    return (TF / name).read_text()


def test_the_switch_adds_the_v3_environment_only_when_on():
    tables = tf("v3_tables.tf")
    block = tables[tables.index("announcements_v3_env = "):].split("} : {}")[0]
    assert 'var.announcements_model == "v3" ? {' in block
    assert re.search(r'ANNOUNCEMENTS_MODEL\s*=\s*"v3"', block) and re.search(r"V3_TABLE_PREFIX\s*=", block)


def test_every_lambda_of_the_group_gets_the_switch_and_reads_it():
    for fn, name in GROUP.items():
        assert "local.announcements_v3_env" in tf(name), fn
        code = (ROOT / "backend" / fn / "lambda_function.py").read_text()
        assert "ANNOUNCEMENTS_MODEL" in code, fn


def test_every_lambda_of_the_group_ships_the_shared_modules():
    for fn, name in GROUP.items():
        if fn == "tracking":
            for module in SHARED:
                assert f"backend/shared/{module}" in WORKFLOW, module
            continue
        text = tf(name)
        for module in SHARED[1:] if fn == "reference-api" else SHARED:
            assert f'filename = "{module}"' in text, (fn, module)


def test_reference_api_ships_its_own_store():
    assert 'filename = "v3_announce.py"' in tf("reference_api.tf")


def test_the_switch_needs_the_tables_and_defaults_to_off():
    assert re.search(r'var\.announcements_model != "v3" \|\| var\.v3_tables', tf("reference_api.tf"))
    variables = tf("variables.tf")
    block = variables[variables.index('variable "announcements_model"'):]
    block = block[:block.index("\n}\n")]
    assert 'default     = ""' in block and 'contains(["", "v3"], var.announcements_model)' in block


def test_the_sandbox_stays_on_today_s_tables_until_the_flip():
    free = (TF / "environments" / "free.tfvars").read_text()
    assert re.search(r'^announcements_model\s*=\s*"(v3|)"', free, re.M)


def test_v3_grants_exist_only_with_the_tables():
    for name in ("announcement_sender.tf", "campaign_scheduler.tf", "announcement_feedback.tf", "points_engine.tf",
                 "tracking_landing_page.tf"):
        text = tf(name)
        assert "s if var.v3_tables]" in text and "lookup(local.v3_table_arns" in text, name
        assert "var.v3_tables ? [" not in text, name  # refused by Terraform for object lists of different shapes
