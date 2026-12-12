"""Training rows on the V3 tables (shared/v3_training.py) and the copy that
fills them (migration/copy_convert.py). Pure: no AWS."""
import pytest

from migration import copy_convert as cc
from shared import v3_training as vt

ROWS = {
    "training-paths": [
        {"TrainingPathID": "TP-001", "TrainingPathName": "Basics", "status": "Pending",
         "Thumbnail(CoverImage)": "cover-1", "TrainingVideoAttached": ["TV-001"], "CreatedOn": "02/01/2026 10:00 AM",
         "ModifiedAt": "2026-02-03T10:00:00+00:00", "statusChangedAt": "2026-02-03T10:00:00Z", "isShared": True},
        {"TrainingPathID": "TP-002", "TrainingPathName": "Old", "status": "Published", "deletedAt": "2026-10-01T00:00:00Z"},
        {"TrainingPathID": "TP-003", "TrainingPathName": "Nope", "status": "Rejected", "updatedAt": "2026-03-01T00:00:00Z"},
        {"TrainingPathID": "TP-004", "TrainingPathName": "No status"},
    ],
    "training-videos": [{"TrainingVideoID": "TV-001", "TrainingVideoName": "Intro", "TrainingVideoKey": "k",
                         "Duration(min)": 4}],
    "training-quizzes": [{"TrainingQuizID": "TQ-001", "TrainingQuizName": "Q", "Questions": [{"q": "?", "a": 1}]}],
    "training-certificates": [{"TrainingCertificateID": "TC-001", "TrainingCertificateName": "Cert",
                               "Certificate(html)": "<div>Well done</div>"},
                              {"TrainingCertificateID": "TC-002", "TrainingCertificateName": "Image",
                               "CertificateImageKey": "uploads/x", "Certificate(html)": "  "}],
    "training-packages": [{"PackageID": "SP-00001", "PackageName": "Pkg", "ContentStatus": "READY"}],
}
CASES = [(t, r) for t, rows in ROWS.items() for r in rows]


@pytest.mark.parametrize("table,row", CASES)
def test_the_copy_and_the_lambdas_map_a_row_the_same_way(table, row):
    """copy_convert.py runs alone in CloudShell, so it keeps its own copy of
    the mapping; this fails when the two drift apart."""
    assert cc.training_v3(table, row) == vt.to_v3(table, row)
    assert cc.TRAINING_SPECIALS == vt.SPECIALS and cc.APPROVAL_TO_STATUS == vt.APPROVAL_TO_STATUS
    assert cc.NEVER_STORED == vt.NEVER_STORED
    assert {t: v[:3] for t, v in cc.TRAINING.items()} == {t: v[:3] for t, v in vt.KINDS.items()}
    assert {t: v[3] for t, v in cc.TRAINING.items()} == {t: v[4] for t, v in vt.KINDS.items()}


@pytest.mark.parametrize("table,row", CASES)
def test_the_way_back_gives_todays_row(table, row):
    item, html = vt.to_v3(table, row)
    want = {k: v for k, v in row.items() if k not in vt.NEVER_STORED}
    html_col = vt.KINDS[table][2]
    if html_col and html is None:
        want.pop(html_col, None)  # a blank certificate page is not kept
    assert vt.to_legacy(table, item, html) == want


def test_approval_is_kept_and_v3_status_follows_it():
    got = {r["TrainingPathID"]: vt.to_v3("training-paths", r)[0] for r in ROWS["training-paths"]}
    assert got["TP-001"]["approvalStatus"] == "Pending" and got["TP-001"]["status"] == "PENDING_APPROVAL"
    assert got["TP-002"]["status"] == "DELETED" and got["TP-002"]["approvalStatus"] == "Published"
    assert got["TP-003"]["status"] == "REJECTED"
    assert got["TP-004"]["status"] == "PUBLISHED" and "approvalStatus" not in got["TP-004"]


def test_v3_names():
    item, _ = vt.to_v3("training-paths", ROWS["training-paths"][0])
    assert item["trainingPathId"] == "TP-001" and item["coverImageId"] == "cover-1"
    assert item["trainingVideoAttached"] == ["TV-001"] and item["modifiedAt"] == "2026-02-03T10:00:00+00:00"
    assert "isShared" not in item and "TrainingPathID" not in item
    assert item["legacyColumns"]["coverImageId"] == "Thumbnail(CoverImage)"
    assert vt.update_names(["status", "TrainingPathName"]) == {"status": "approvalStatus",
                                                               "TrainingPathName": "trainingPathName"}


def test_the_copy_keeps_todays_columns_over_its_bookkeeping():
    outs = cc.training_outs("training-paths")
    item = outs(ROWS["training-paths"][2], "2026-12-01T00:00:00.000Z")[0].item
    assert item["updatedAt"] == "2026-03-01T00:00:00Z" and item["approvalStatus"] == "Rejected"
    assert item["status"] == "REJECTED" and item["schemaVersion"] == cc.SCHEMA_VERSION
    first = outs(ROWS["training-paths"][0], "2026-12-01T00:00:00.000Z")[0].item
    assert first["modifiedAt"] == "2026-02-03T10:00:00+00:00" and first["createdOn"] == "02/01/2026 10:00 AM"
    assert first["createdAt"] == "2026-01-02T10:00:00.000Z"  # V3's own, from CreatedOn
    assert vt.to_legacy("training-paths", first) == {k: v for k, v in ROWS["training-paths"][0].items()
                                                     if k != "isShared"}
