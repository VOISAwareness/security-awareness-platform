"""The Terraform wiring of reference-api's V3 mode matches what the code reads.

No Terraform runs here: this reads the .tf text, so a renamed variable on one
side without the other fails in CI, not in the sandbox.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TF = ROOT / "infra" / "terraform"
REFERENCE_API = (TF / "reference_api.tf").read_text()
VARIABLES = (TF / "variables.tf").read_text()
V3_CONTENT = (ROOT / "backend" / "reference-api" / "v3_content.py").read_text()
LAMBDA = (ROOT / "backend" / "reference-api" / "lambda_function.py").read_text()
DATA = (ROOT / "backend" / "shared" / "vshield_data.py").read_text()


def v3_block():
    """The map reference-api adds to its environment only in V3 mode."""
    return REFERENCE_API[REFERENCE_API.index('var.content_model == "v3" ? {'):].split("} : {}")[0]


def test_the_v3_environment_is_added_only_when_the_switch_is_on():
    assert 'var.content_model == "v3" ? {' in REFERENCE_API and "} : {}" in REFERENCE_API


def test_the_variables_terraform_sets_are_the_ones_the_code_reads():
    block = v3_block()
    for name in ("CONTENT_MODEL", "V3_TABLE_PREFIX", "ALLOW_REQUEST_IDENTITY"):
        assert re.search(rf"\b{name}\b\s*=", block), name
    assert "CONTENT_MODEL" in LAMBDA and "V3_TABLE_PREFIX" in DATA and "ALLOW_REQUEST_IDENTITY" in DATA
    assert '"v3"' in LAMBDA


def test_v3_mode_cannot_be_planned_without_the_tables():
    assert re.search(r'var\.content_model != "v3" \|\| var\.v3_tables', REFERENCE_API)


def test_both_switches_default_to_off_and_only_known_values_are_accepted():
    content = VARIABLES[VARIABLES.index('variable "content_model"'):VARIABLES.index('variable "allow_request_identity"')]
    assert 'default     = ""' in content and 'contains(["", "v3"], var.content_model)' in content
    identity = VARIABLES[VARIABLES.index('variable "allow_request_identity"'):]
    assert "default     = false" in identity


def test_the_sandbox_flips_content_and_request_identity_together():
    """Content is on V3 in the sandbox (the flip PR), and with it the picked
    profile as the caller, since the sandbox has no sign-in yet. Either one
    without the other would break the V3 screens or open them to anyone."""
    free = (TF / "environments" / "free.tfvars").read_text()
    content = re.search(r'^content_model\s*=\s*"(v3|)"', free, re.M).group(1)
    identity = re.search(r"^allow_request_identity\s*=\s*(true|false)", free, re.M).group(1)
    assert (content, identity) in (("v3", "true"), ("", "false"))


def test_the_vodafone_account_never_takes_the_caller_from_the_request():
    prod = (TF / "environments" / "prod.tfvars").read_text()
    assert not re.search(r"^allow_request_identity\s*=\s*true", prod, re.M)


def test_the_role_can_use_the_v3_tables_and_the_content_folders():
    # DynamoDB: any table of the name prefix, which includes <prefix>-v3-*; S3: the two content folders
    assert 'table/${var.name_prefix}-*"' in REFERENCE_API
    assert "scenario-media/*" in REFERENCE_API and "landing-page-media/*" in REFERENCE_API
