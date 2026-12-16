"""reference-api: My Training and the Training report (moto's in-memory
DynamoDB; nothing leaves the process)."""
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws

MODULE_PATH = Path(__file__).resolve().parents[1] / "reference-api" / "lambda_function.py"
REGION = "ap-south-1"
ANA = "ana@x.example"
QUIZ = {
    "TrainingQuizID": "TQ-1", "TrainingQuizName": "Q", "TrainingCompletionThreshold": 80,
    "QuizData": {f"Question0{i}": {"question": f"q{i}", "optionA": "a", "optionB": "b", "Answer": "optionB"} for i in range(1, 6)},
}


@pytest.fixture(scope="module")
def mod():
    os.environ.setdefault("TABLE_PREFIX", "t")
    os.environ.setdefault("AWS_DEFAULT_REGION", REGION)
    spec = importlib.util.spec_from_file_location("reference_api_my_training", MODULE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make(db, name, keys, indexes=()):
    attrs = {k for k, _ in keys} | {k for _, ks in indexes for k, _ in ks}
    spec = dict(
        TableName=name,
        KeySchema=[{"AttributeName": k, "KeyType": t} for k, t in keys],
        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in sorted(attrs)],
        BillingMode="PAY_PER_REQUEST",
    )
    if indexes:
        spec["GlobalSecondaryIndexes"] = [
            {"IndexName": n, "KeySchema": [{"AttributeName": k, "KeyType": t} for k, t in ks],
             "Projection": {"ProjectionType": "ALL"}} for n, ks in indexes]
    return db.create_table(**spec)


@pytest.fixture
def env(mod, monkeypatch):
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(name, "testing")
    monkeypatch.delenv("AWS_PROFILE", raising=False)
    with mock_aws():
        db = boto3.resource("dynamodb", region_name=REGION)
        p = mod.TABLE_PREFIX
        t = SimpleNamespace(
            assignments=make(db, f"{p}-training-assignments", [("owner", "HASH"), ("assignmentId", "RANGE")],
                             [("path-assignedAt-index", [("TrainingPathID", "HASH"), ("assignedAt", "RANGE")])]),
            paths=make(db, f"{p}-training-paths", [("TrainingPathID", "HASH")]),
            quizzes=make(db, f"{p}-training-quizzes", [("TrainingQuizID", "HASH")]),
            campaigns=make(db, f"{p}-campaigns", [("campaignId", "HASH")]),
            users=make(db, f"{p}-users", [("UserID", "HASH")], [("email-index", [("UserEMailID", "HASH")])]),
            events=make(db, f"{p}-events", [("campaignId", "HASH"), ("eventId", "RANGE")]),
        )
        t.paths.put_item(Item={"TrainingPathID": "TP-1", "TrainingPathName": "Basics", "TrainingVideoAttached": ["TV-1", "TV-2"],
                               "TrainingQuizAttached": ["TQ-1"], "TrainingCertificateAttached": ["TC-1"]})
        t.quizzes.put_item(Item=QUIZ)
        t.users.put_item(Item={"UserID": "U1", "UserEMailID": ANA, "UserName": "Ana Lopez", "Department": "AIDA", "Country": "Spain"})
        t.campaigns.put_item(Item={"campaignId": "CMP-1", "campaignTitle": "Payroll update"})
        monkeypatch.setattr(mod, "dynamodb", db)
        monkeypatch.setattr(mod, "_people_cache", {"at": 0.0, "people": None})
        monkeypatch.setattr(mod, "_users_cache", {"at": 0.0, "rows": None})
        yield t


def call(mod, route, body=None, query=None):
    event = {"routeKey": route, "queryStringParameters": query, "body": json.dumps(body) if body is not None else None}
    resp = mod.lambda_handler(event, SimpleNamespace(aws_request_id="test"))
    return resp["statusCode"], json.loads(resp["body"])


def answers(right):
    return {f"Question0{i}": ("optionB" if i <= right else "optionA") for i in range(1, 6)}


def watch_all(mod, who=ANA):
    for video in ("TV-1", "TV-2"):
        call(mod, "POST /my-training/progress", {"viewer": who, "TrainingPathID": "TP-1", "videoId": video})


def take_quiz(mod, right, who=ANA):
    """Answer every question through /check, then submit."""
    for qid, option in answers(right).items():
        status, _ = call(mod, "POST /my-training/check", {"viewer": who, "TrainingPathID": "TP-1", "questionId": qid, "option": option})
        assert status == 200
    return call(mod, "POST /my-training/quiz", {"viewer": who, "TrainingPathID": "TP-1"})


def test_enrol_watch_fail_then_pass(mod, env):
    status, body = call(mod, "POST /my-training/enrol", {"viewer": "Ana@X.example", "TrainingPathID": "TP-1"})
    assert status == 201
    row = body["data"]
    assert (row["owner"], row["source"], row["status"], row["department"]) == (ANA, "VOLUNTARY", "ASSIGNED", "AIDA")
    assert row["TrainingPathName"] == "Basics" and row["TrainingQuizID"] == "TQ-1"
    # enrolling again returns the same, open assignment
    assert call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})[1]["data"]["assignmentId"] == row["assignmentId"]

    assert call(mod, "POST /my-training/progress", {"viewer": ANA, "TrainingPathID": "TP-1", "videoId": "TV-9"})[0] == 400
    for _ in range(2):
        status, body = call(mod, "POST /my-training/progress", {"viewer": ANA, "TrainingPathID": "TP-1", "videoId": "TV-1"})
    assert status == 200 and body["data"]["status"] == "IN_PROGRESS" and body["data"]["videosWatched"] == ["TV-1"]

    # the quiz opens only once every video is watched
    status, body = call(mod, "POST /my-training/check", {"viewer": ANA, "TrainingPathID": "TP-1", "questionId": "Question01", "option": "optionB"})
    assert status == 409 and "every video" in body["error"]["message"]
    assert call(mod, "POST /my-training/quiz", {"viewer": ANA, "TrainingPathID": "TP-1"})[0] == 409
    watch_all(mod)

    # a fail is not completed: the training stays open to try again
    status, body = take_quiz(mod, 3)
    assert status == 200
    result = body["result"]
    assert {k: result[k] for k in ("score", "correct", "total", "passMark", "passed", "alreadyPassed")} == {
        "score": 60, "correct": 3, "total": 5, "passMark": 80, "passed": False, "alreadyPassed": False}
    assert result["answers"]["Question05"] == {"option": "optionA", "correct": False, "correctOption": "optionB"}
    data = body["data"]
    assert data["status"] == "IN_PROGRESS" and data["quizPassed"] is False and data["quizScore"] == 60
    assert "completedAt" not in data and "certificateId" not in data and "attemptAnswers" not in data

    status, body = take_quiz(mod, 4)
    assert body["result"]["passed"] is True and body["data"]["quizScore"] == 80 and body["data"]["status"] == "COMPLETED"
    assert body["data"]["attemptCount"] == 2 and body["data"]["certificateId"] == "TC-1" and "completedAt" in body["data"]

    # a later, worse attempt does not undo the pass
    body = take_quiz(mod, 0)[1]
    assert body["result"]["alreadyPassed"] is True and body["data"]["quizScore"] == 80 and body["data"]["quizPassed"] is True

    status, body = call(mod, "GET /my-training", query={"viewer": ANA})
    assert status == 200 and len(body["data"]) == 1
    assert env.events.scan()["Count"] == 0  # voluntary training is not a campaign's


def test_the_first_answer_to_a_question_is_kept(mod, env):
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})
    watch_all(mod)
    first = {"viewer": ANA, "TrainingPathID": "TP-1", "questionId": "Question01", "option": "optionA"}
    status, body = call(mod, "POST /my-training/check", first)
    assert status == 200 and body["data"] == {"questionId": "Question01", "option": "optionA", "correct": False, "correctOption": "optionB"}
    # trying the right option afterwards does not change the kept answer
    body = call(mod, "POST /my-training/check", {**first, "option": "optionB"})[1]
    assert body["data"]["option"] == "optionA" and body["data"]["correct"] is False
    # answers sent with the submission are ignored: only checked ones count
    body = call(mod, "POST /my-training/quiz", {"viewer": ANA, "TrainingPathID": "TP-1", "answers": answers(5)})[1]
    assert body["result"]["correct"] == 0
    assert call(mod, "POST /my-training/check", {**first, "questionId": "Question99"})[0] == 400
    assert call(mod, "POST /my-training/check", {**first, "option": "optionZ"})[0] == 400


def test_learners_never_get_the_answers(mod, env):
    plain = call(mod, "GET /training/quizzes", query=None)[1]["data"][0]["QuizData"]
    assert all("Answer" not in q for q in plain.values())
    assert all("Answer" not in q for q in call(mod, "GET /training/quizzes", query={"role": "Regular User"})[1]["data"][0]["QuizData"].values())
    editor = call(mod, "GET /training/quizzes", query={"role": "Admin"})[1]["data"][0]["QuizData"]
    assert all(q["Answer"] == "optionB" for q in editor.values())


def test_campaign_training_records_trained_and_evaluated_once_on_a_pass(mod, env):
    env.assignments.put_item(Item={"owner": ANA, "assignmentId": "A#2026-11-01T09:00:00Z#TP-1", "TrainingPathID": "TP-1",
                                   "source": "ASSIGNED", "campaignId": "CMP-1", "recipientId": "R-1",
                                   "assignedAt": "2026-11-01T09:00:00Z", "status": "ASSIGNED"})
    watch_all(mod)
    take_quiz(mod, 2)  # a fail scores nothing
    assert env.events.scan()["Count"] == 0
    take_quiz(mod, 5)
    take_quiz(mod, 5)
    kinds = sorted(e["eventType"] for e in env.events.scan()["Items"])
    assert kinds == ["EVALUATED", "TRAINED"]
    row = call(mod, "GET /my-training", query={"viewer": ANA})[1]["data"][0]
    assert row["campaignTitle"] == "Payroll update"


def test_what_is_refused(mod, env):
    assert call(mod, "GET /my-training", query={})[0] == 400
    assert call(mod, "POST /my-training/enrol", {"TrainingPathID": "TP-1"})[0] == 400
    assert call(mod, "POST /my-training/enrol", {"viewer": ANA})[0] == 400
    assert call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-9"})[0] == 404
    assert call(mod, "POST /my-training/quiz", {"viewer": ANA, "TrainingPathID": "TP-1"})[0] == 404  # not enrolled


def test_a_paths_assignments_list_its_learners_with_names(mod, env):
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})
    call(mod, "POST /my-training/enrol", {"viewer": "ben@x.example", "TrainingPathID": "TP-1"})
    status, body = call(mod, "GET /training/assignments", query={"path": "TP-1", "role": "Campaign Manager"})
    assert status == 200 and {r["owner"] for r in body["data"]} == {ANA, "ben@x.example"}
    assert {r["UserName"] for r in body["data"]} == {"Ana Lopez", ""}


def test_assignments_are_for_the_roles_that_manage_training_and_one_path_at_a_time(mod, env):
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})
    for role in ("Admin", "Campaign Creator", "Campaign Manager"):
        assert call(mod, "GET /training/assignments", query={"path": "TP-1", "role": role})[0] == 200, role
    for role in ("Regular User", "GMT", "Gamification Engine Manager", "admin", ""):
        status, body = call(mod, "GET /training/assignments", query={"path": "TP-1", "role": role})
        assert status == 403 and ANA not in json.dumps(body), role
    assert call(mod, "GET /training/assignments", query={"path": "TP-1"})[0] == 403  # no role at all
    # everyone's in one answer is gone, even for an allowed role: that is GET /training/report
    status, body = call(mod, "GET /training/assignments", query={"role": "Admin"})
    assert status == 400 and ANA not in json.dumps(body)


def test_score_quiz(mod):
    assert mod.score_quiz(QUIZ, answers(5)) == (100, 5, 5)
    assert mod.score_quiz(QUIZ, None) == (0, 0, 5)
    assert mod.score_quiz({"QuizData": {}}, {}) == (0, 0, 0)


# --- package paths (a SCORM / HTML5 package in place of videos and a quiz) ---

@pytest.fixture
def zip_path(mod, env, monkeypatch):
    db = mod.dynamodb
    packages = make(db, f"{mod.TABLE_PREFIX}-training-packages", [("PackageID", "HASH")])
    packages.put_item(Item={"PackageID": "SP-1", "PackageName": "Spot the phish", "ContentStatus": "READY",
                            "PackageKey": f"uploads/training-packages/{'e' * 32}/c.zip",
                            "ContentPrefix": f"training-content/{'e' * 32}/", "LaunchURL": f"/scorm/{'e' * 32}/index.html"})
    env.paths.put_item(Item={"TrainingPathID": "TP-Z", "TrainingPathName": "Phish course", "isZipPath": True,
                             "attachedZipID": "SP-1", "TrainingVideoAttached": [], "TrainingQuizAttached": [],
                             "TrainingCertificateAttached": ["TC-1"]})
    monkeypatch.setattr(mod, "UPLOAD_BUCKET", None)
    return env


def report(mod, **fields):
    return call(mod, "POST /my-training/package", {"viewer": ANA, "TrainingPathID": "TP-Z", **fields})


def test_a_package_path_saves_progress_then_its_result(mod, zip_path):
    status, body = call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-Z"})
    assert status == 201
    row = body["data"]
    assert row["isZipPath"] is True and row["package"]["PackageName"] == "Spot the phish"
    assert row["package"]["LaunchURL"].startswith("/scorm/") and "PackageKey" not in row["package"]

    # progress only: kept for resuming, the training stays open
    status, body = report(mod, status="incomplete", location="slide-3", suspendData='{"q":2}', sessionSeconds=60)
    assert status == 200
    row = body["data"]
    assert (row["status"], row["packageLocation"], row["packageSuspendData"]) == ("IN_PROGRESS", "slide-3", '{"q":2}')
    assert body["result"]["passed"] is None and "quizPassed" not in row

    # a failed sitting: the result is kept, the training stays open
    row = report(mod, status="failed", completed=True, passed=False, score=33, finished=True, sessionSeconds=90)[1]["data"]
    assert (row["status"], row["quizPassed"], row["quizScore"], row["attemptCount"], row["packageSeconds"]) == (
        "IN_PROGRESS", False, 33, 1, 90)

    # a pass completes it, with its certificate
    status, body = report(mod, status="passed", completed=True, passed=True, score=100, finished=True, sessionSeconds=30)
    row = body["data"]
    assert (row["status"], row["quizPassed"], row["quizScore"], row["certificateId"]) == ("COMPLETED", True, 100, "TC-1")
    assert row["packageSeconds"] == 120 and row["attemptCount"] == 2

    # a later sitting can't undo the pass
    row = report(mod, status="failed", completed=True, passed=False, score=0, finished=True)[1]["data"]
    assert (row["status"], row["quizPassed"], row["quizScore"]) == ("COMPLETED", True, 100)
    assert row["packageScore"] == 0  # what the course said last


def test_completion_only_courses_complete_the_training(mod, zip_path):
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-Z"})
    row = report(mod, status="completed", completed=True, finished=True)[1]["data"]
    assert row["status"] == "COMPLETED" and row["quizPassed"] is True and "quizScore" not in row


def test_a_campaign_assigned_package_pass_records_the_training_events(mod, zip_path):
    zip_path.assignments.put_item(Item={
        "owner": ANA, "assignmentId": "A#2026-11-01T00:00:00Z#TP-Z", "TrainingPathID": "TP-Z", "source": "ASSIGNED",
        "campaignId": "CMP-1", "recipientId": "R-1", "assignedAt": "2026-11-01T00:00:00Z", "status": "ASSIGNED"})
    report(mod, status="passed", completed=True, passed=True, score=90, finished=True)
    report(mod, status="passed", completed=True, passed=True, score=90, finished=True)  # once each
    events = zip_path.events.scan()["Items"]
    assert sorted(e["eventType"] for e in events) == ["EVALUATED", "TRAINED"]
    assert all(e["eventSource"] == "TRAINING" for e in events)


@pytest.mark.parametrize("fields, says", [
    ({"status": "done"}, "status"),
    ({"score": 101}, "score"),
    ({"score": True}, "score"),
    ({"passed": "yes"}, "passed"),
    ({"completed": 1}, "completed"),
    ({"suspendData": "x" * 64001}, "suspendData"),
    ({"location": 5}, "location"),
    ({"sessionSeconds": -1}, "sessionSeconds"),
])
def test_package_reports_are_checked(mod, zip_path, fields, says):
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-Z"})
    status, body = report(mod, **fields)
    assert status == 400 and says in body["error"]["message"]


def test_only_package_paths_take_package_reports(mod, zip_path):
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})
    status, _ = call(mod, "POST /my-training/package", {"viewer": ANA, "TrainingPathID": "TP-1", "status": "passed"})
    assert status == 409
    assert report(mod, status="passed")[0] == 404  # TP-Z not enrolled
    # a videos-and-quiz path's rows carry no package fields
    row = call(mod, "GET /my-training", query={"viewer": ANA})[1]["data"][0]
    assert "isZipPath" not in row and "package" not in row


# --- GET /training/report: worked out here, a page at a time ---------------------

def report_rows():
    def a(owner, status, at, **kw):
        return {"owner": owner, "assignmentId": f"A#{at}", "TrainingPathID": "TP-1", "status": status, "assignedAt": at, **kw}
    return [
        a("ana.lopez@x.example", "COMPLETED", "2026-11-03T09:00:00Z", quizPassed=True, completedAt="2026-11-05T10:00:00Z", department="Sales", attemptCount=2),
        a("ben.kim@x.example", "COMPLETED", "2026-11-02T09:00:00Z", quizPassed=False, quizScore=62.7, department="Sales"),
        a("cara.das@x.example", "IN_PROGRESS", "2026-11-04T09:00:00Z", department="Legal"),
        a("dev.rao@x.example", "IN_PROGRESS", "2026-11-01T09:00:00Z", quizPassed=False, quizScore=40, department="Legal"),
        a("eve.tan@x.example", "ASSIGNED", "2026-10-30T09:00:00Z"),
    ]


def test_report_records_read_as_the_report_reads_them(mod):
    people = {"ana.lopez@x.example": ("Ana Lopez", "Sales")}
    recs = {r["email"]: r for r in (mod.report_record(a, people) for a in report_rows())}
    assert recs["ana.lopez@x.example"] == {"fullName": "Ana Lopez", "email": "ana.lopez@x.example", "department": "Sales",
                                           "startDate": "03-Nov-2026", "completionDate": "05-Nov-2026",
                                           "completionPercentage": 100, "status": "Completed", "enrollments": 2}
    assert recs["ben.kim@x.example"]["status"] == "Overdue" and recs["ben.kim@x.example"]["completionPercentage"] == 62
    assert recs["ben.kim@x.example"]["fullName"] == "Ben Kim"  # from the address when not in the users table
    assert recs["cara.das@x.example"]["completionPercentage"] == 50
    dev = recs["dev.rao@x.example"]  # open again after a failed quiz: in progress, its score as progress
    assert dev["status"] == "In Progress" and dev["completionPercentage"] == 40
    eve = recs["eve.tan@x.example"]
    assert eve["status"] == "Not Started" and eve["department"] == "—" and eve["enrollments"] == 1


def test_the_report_counts_everyone_and_pages_what_the_filters_leave(mod):
    rows = sorted(report_rows(), key=lambda r: r["assignedAt"], reverse=True)
    records = [mod.report_record(a, {}) for a in rows]
    r = mod.training_report(records, page=0, size=2)
    assert r["stats"] == {"total": 5, "completed": 1, "ongoing": 2, "notStarted": 1, "overdue": 1}
    assert [d["name"] for d in r["departmentStats"]] == ["Legal", "Sales"]  # "—" left out
    assert r["departmentStats"][1]["completionRate"] == 50 and r["departments"] == ["Legal", "Sales"]
    assert r["total"] == 5 and r["pages"] == 3 and [x["email"] for x in r["records"]] == ["cara.das@x.example", "ana.lopez@x.example"]
    assert mod.training_report(records, dept="sales", size=10)["total"] == 2  # department, ignoring case
    assert mod.training_report(records, status="In Progress", size=10)["total"] == 2
    assert mod.training_report(records, q="RAO", size=10)["records"][0]["email"] == "dev.rao@x.example"
    assert mod.training_report(records, page=99, size=2)["page"] == 2
    assert mod.training_report(records, size=99999)["size"] == mod.REPORT_PAGE_MAX


def test_report_route(mod, monkeypatch):
    monkeypatch.setattr(mod, "report_records", lambda: [mod.report_record(a, {}) for a in report_rows()])
    call = lambda **qs: mod.lambda_handler({"routeKey": "GET /training/report", "queryStringParameters": qs}, SimpleNamespace(aws_request_id="t"))  # noqa: E731
    res = call(role="Admin", size="2", status="Completed")
    body = json.loads(res["body"])["data"]
    assert res["statusCode"] == 200 and body["total"] == 1 and body["stats"]["total"] == 5
    assert call(role="Admin", page="x")["statusCode"] == 400


def test_report_is_for_the_roles_that_manage_training(mod, monkeypatch):
    monkeypatch.setattr(mod, "report_records", lambda: [mod.report_record(a, {}) for a in report_rows()])
    call = lambda **qs: mod.lambda_handler({"routeKey": "GET /training/report", "queryStringParameters": qs}, SimpleNamespace(aws_request_id="t"))  # noqa: E731
    for role in ("Admin", "Campaign Creator", "Campaign Manager"):
        assert call(role=role, size="2")["statusCode"] == 200, role
    for role in ("Regular User", "GMT", "Gamification Engine Manager", "admin", ""):
        res = call(role=role, size="2")
        assert res["statusCode"] == 403, role
        assert "dev.rao" not in res["body"]  # nobody's record leaves with the refusal
    assert call(size="2")["statusCode"] == 403  # no role at all
    assert mod.lambda_handler({"routeKey": "GET /training/report"}, SimpleNamespace(aws_request_id="t"))["statusCode"] == 403


# --- a course's completion points (CompletionPoints) and no due date ---------------

def ledger(db, name):
    return make(db, name, [("owner", "HASH"), ("entryId", "RANGE")])


def test_a_course_started_yourself_has_no_due_date(mod, env):
    status, body = call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})
    assert status == 201 and "dueAt" not in body["data"]
    assert "dueAt" not in env.assignments.get_item(Key={"owner": ANA, "assignmentId": body["data"]["assignmentId"]})["Item"]


def test_passing_a_course_adds_its_points_once(mod, env):
    led = ledger(mod.dynamodb, f"{mod.TABLE_PREFIX}-points-ledger")
    env.paths.update_item(Key={"TrainingPathID": "TP-1"}, UpdateExpression="SET CompletionPoints = :p",
                          ExpressionAttributeValues={":p": 40})
    call(mod, "POST /my-training/enrol", {"viewer": ANA, "TrainingPathID": "TP-1"})
    assert call(mod, "GET /my-training", query={"viewer": ANA})[1]["data"][0]["coursePoints"] == 40
    watch_all(mod)
    take_quiz(mod, 3)  # a fail scores nothing
    assert "Item" not in led.get_item(Key={"owner": ANA, "entryId": "TOTAL"})
    take_quiz(mod, 5)
    take_quiz(mod, 5)  # passing again does not count twice
    entry = led.get_item(Key={"owner": ANA, "entryId": "E#COURSE#TP-1#Course"})["Item"]
    assert (entry["rule"], entry["delta"], entry["campaignName"]) == ("Course", 40, "Basics")
    total = led.get_item(Key={"owner": ANA, "entryId": "TOTAL"})["Item"]
    assert (total["points"], total["entries"], total["board"]) == (40, 1, "GLOBAL")


def test_course_points_only_for_a_course_you_started(mod, env):
    led = ledger(mod.dynamodb, f"{mod.TABLE_PREFIX}-points-ledger")
    path = {"TrainingPathID": "TP-1", "TrainingPathName": "Basics", "CompletionPoints": 50}
    row = {"owner": ANA, "TrainingPathID": "TP-1", "status": "COMPLETED", "quizPassed": True, "assignmentId": "A#1"}
    # campaign-assigned training scores through its TRAINED / EVALUATED events
    assert mod.award_course_points({**row, "source": "ASSIGNED"}, path, "2026-12-15T00:00:00Z") == 0
    assert mod.award_course_points({**row, "source": "VOLUNTARY", "quizPassed": False}, path, "2026-12-15T00:00:00Z") == 0
    assert mod.award_course_points({**row, "source": "VOLUNTARY"}, {**path, "CompletionPoints": 0}, "2026-12-15T00:00:00Z") == 0
    assert "Item" not in led.get_item(Key={"owner": ANA, "entryId": "TOTAL"})


def test_course_points_are_kept_to_0_to_100(mod):
    assert [mod.course_points({"CompletionPoints": v}) for v in (30, "70", 250, -5, "x", None)] == [30, 70, 100, 0, 0, 0]
    assert mod.course_points({}) == 0 and mod.course_points(None) == 0


def test_course_points_on_the_v3_ledger(mod, env, monkeypatch):
    monkeypatch.setenv("PROGRESS_MODEL", "v3")
    monkeypatch.setenv("V3_TABLE_PREFIX", "t-v3")
    led = mod.dynamodb.create_table(
        TableName="t-v3-points-ledger",
        KeySchema=[{"AttributeName": "userEmail", "KeyType": "HASH"}, {"AttributeName": "entryId", "KeyType": "RANGE"}],
        AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ("userEmail", "entryId")],
        BillingMode="PAY_PER_REQUEST",
    )
    row = {"owner": ANA, "TrainingPathID": "TP-1", "status": "COMPLETED", "quizPassed": True,
           "assignmentId": "A#1", "source": "VOLUNTARY"}
    path = {"TrainingPathName": "Basics", "CompletionPoints": 25}
    assert mod.award_course_points(row, path, "2026-12-15T00:00:00Z") == 25
    assert mod.award_course_points(row, path, "2026-12-15T00:00:00Z") == 0
    entry = led.get_item(Key={"userEmail": ANA, "entryId": "E#COURSE#TP-1#Course"})["Item"]
    assert entry["delta"] == 25 and entry["version"] == 1 and "owner" not in entry
    total = led.get_item(Key={"userEmail": ANA, "entryId": "TOTAL"})["Item"]
    assert (total["points"], total["entries"], total["version"]) == (25, 1, 1)
