"""The V3 training switch (training_model, decisions M26 and M27): the
Terraform wiring matches what the code reads, and insights-api's path names
come out the same from either table.

The wiring tests read the .tf text (no Terraform runs here), so a Lambda left
out of the switch, or a renamed variable, fails in CI rather than in the sandbox.
"""
import importlib.util
import re
from pathlib import Path

import boto3
import pytest
from moto import mock_aws

from shared import v3_training as vt

ROOT = Path(__file__).resolve().parents[2]
TF = ROOT / "infra" / "terraform"

# Lambda -> its Terraform file, and the code it runs
GROUP = {
    "reference-api": ("reference_api.tf", "reference-api"),
    "package-extract": ("package_extract.tf", "package-extract"),
    "insights-api": ("insights_api.tf", "insights-api"),
    "insights-builder": ("insights_builder.tf", "insights-api"),
    "insights-summarise": ("insights_summaries.tf", "insights-api"),
}
# Terraform file -> the archive that ships the code, and what it must hold
ARCHIVES = {
    "reference_api.tf": ("v3_train.py", "v3_training.py", "vshield_data.py"),
    "package_extract.tf": ("v3_training.py", "vshield_data.py"),
    "insights_api.tf": ("v3_training.py", "vshield_data.py"),
}


def tf(name):
    return (TF / name).read_text()


def test_the_switch_adds_the_v3_environment_only_when_on():
    tables = tf("v3_tables.tf")
    block = tables[tables.index("training_v3_env = "):].split("} : {}")[0]
    assert 'var.training_model == "v3" ? {' in block
    assert re.search(r'TRAINING_MODEL\s*=\s*"v3"', block) and re.search(r"V3_TABLE_PREFIX\s*=", block)


def test_every_lambda_of_the_group_gets_the_switch_and_reads_it():
    for fn, (name, code) in GROUP.items():
        assert "local.training_v3_env" in tf(name), fn
        assert "TRAINING_MODEL" in (ROOT / "backend" / code / "lambda_function.py").read_text(), fn


def test_every_archive_ships_the_modules_its_v3_code_imports():
    for name, modules in ARCHIVES.items():
        text = tf(name)
        for module in modules:
            assert f'filename = "{module}"' in text, (name, module)


def test_the_switch_needs_the_tables_and_defaults_to_off():
    assert re.search(r'var\.training_model != "v3" \|\| var\.v3_tables', tf("reference_api.tf"))
    variables = tf("variables.tf")
    block = variables[variables.index('variable "training_model"'):]
    block = block[:block.index("\n}\n")]
    assert 'default     = ""' in block and 'contains(["", "v3"], var.training_model)' in block
    free = (TF / "environments" / "free.tfvars").read_text()
    assert re.search(r'^training_model\s*=\s*"(v3|)"', free, re.M)


def test_v3_grants_exist_only_with_the_tables():
    for name, table in (("package_extract.tf", "training-packages"), ("insights_api.tf", "training-paths")):
        text = tf(name)
        assert "s if var.v3_tables]" in text and f'lookup(local.v3_table_arns, "{table}", "")' in text, name
        assert "var.v3_tables ? [" not in text, name


def test_reference_api_may_keep_certificate_pages():
    assert "/certificate-media/*" in tf("reference_api.tf")


# --- insights-api: the path names Insights shows --------------------------------

PATHS = [{"TrainingPathID": "TP-1", "TrainingPathName": "Basics", "status": "Published"},
         {"TrainingPathID": "TP-2", "TrainingPathName": "", "status": "Pending"},
         {"TrainingPathID": "TP-3", "TrainingPathName": "Old", "deletedAt": "2026-10-01T00:00:00Z"}]


@pytest.fixture
def insights(monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    monkeypatch.setenv("TABLE_PREFIX", "t")
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-south-1")
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="ap-south-1")
        for name, key in (("t-training-paths", "TrainingPathID"), ("t-v3-training-paths", "trainingPathId")):
            db.create_table(TableName=name, KeySchema=[{"AttributeName": key, "KeyType": "HASH"}],
                            AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                            BillingMode="PAY_PER_REQUEST")
        for row in PATHS:
            db.Table("t-training-paths").put_item(Item=row)
            db.Table("t-v3-training-paths").put_item(Item=vt.to_v3("training-paths", row)[0])
        spec = importlib.util.spec_from_file_location("insights_api_v3", ROOT / "backend" / "insights-api" / "lambda_function.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        mod.dynamodb = db
        mod.paths_table = db.Table("t-training-paths")
        yield mod


def test_insights_reads_the_same_paths_from_either_table(insights, monkeypatch):
    monkeypatch.delenv("TRAINING_MODEL", raising=False)
    today = sorted(insights.training_paths(), key=lambda p: p["TrainingPathID"])
    monkeypatch.setenv("TRAINING_MODEL", "v3")
    v3 = sorted(insights.training_paths(), key=lambda p: p["TrainingPathID"])
    assert v3 == today and [p["TrainingPathID"] for p in today] == ["TP-1", "TP-2", "TP-3"]
