"""infra/cloudformation/test_users.py: the six test people the sign-in picker can list."""
import importlib.util
import re
from pathlib import Path

from shared import v3_people

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("test_users", ROOT / "infra" / "cloudformation" / "test_users.py")
test_users = importlib.util.module_from_spec(spec)
spec.loader.exec_module(test_users)


def test_one_person_per_sign_in_role_spelled_as_the_screen_sends_it():
    screen = (ROOT / "frontend" / "VShield" / "src" / "Pages" / "LandingPage" / "LandingPage.jsx").read_text()
    block = screen[screen.index("const roles = ["):]
    roles = re.findall(r'"([^"]+)"', block[:block.index("];")])
    assert sorted(p["role"] for p in test_users.test_people()) == sorted(roles)


def test_the_rows_are_what_the_v3_directory_reads():
    for p in test_users.test_people():
        assert p == {**p, **v3_people.directory_attrs(p["userName"], p["userEmail"], p["department"])}
        assert p["userEmail"].endswith("@example.com")  # a domain that receives no mail
        assert p["active"] is True and p["testUser"] is True
        assert set(v3_people.TO_LEGACY) - {"hookRate", "reportRate"} <= set(p)
    assert test_users.TABLE == v3_people.TABLE


def test_a_dry_run_writes_nothing(capsys):
    assert test_users.main([]) == 0
    assert "Dry run" in capsys.readouterr().out


def test_write_adds_the_five_and_removes_the_retired_test_person(monkeypatch):
    import boto3
    from moto import mock_aws

    for name, value in (("AWS_ACCESS_KEY_ID", "testing"), ("AWS_SECRET_ACCESS_KEY", "testing"),
                        ("AWS_DEFAULT_REGION", "eu-central-1")):
        monkeypatch.setenv(name, value)
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name="eu-central-1")
        table = db.create_table(TableName="master-user-database",
                                KeySchema=[{"AttributeName": "userEmail", "KeyType": "HASH"}],
                                AttributeDefinitions=[{"AttributeName": "userEmail", "AttributeType": "S"}],
                                BillingMode="PAY_PER_REQUEST")
        # the Gamification Engine Manager test person an earlier run added
        table.put_item(Item={"userEmail": "test.gamification.manager@example.com", "testUser": True,
                             "role": "Gamification Engine Manager"})
        assert test_users.main(["--write"]) == 0
        emails = sorted(i["userEmail"] for i in table.scan()["Items"])
        assert emails == sorted(p["userEmail"] for p in test_users.test_people())
        assert len(emails) == 5
        assert test_users.main(["--delete"]) == 0
        assert table.scan()["Count"] == 0
