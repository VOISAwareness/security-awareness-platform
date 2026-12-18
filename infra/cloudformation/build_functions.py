#!/usr/bin/env python3
"""Builds each function's package for CloudFormation: build/<function>/ holds
its lambda_function.py and the shared modules it imports from next to itself.

The CloudFormation form of Terraform's archive_file blocks (one per Lambda)
and of the shared files deploy-lambda.yml adds to the five functions first
made by hand. functions.yaml points each function's CodeUri at its folder;
`aws cloudformation package` (deploy.sh) zips and uploads them.

    python3 infra/cloudformation/build_functions.py        # build every package
    python3 infra/cloudformation/build_functions.py --list # print the manifest

backend/tests/test_cloudformation.py checks the manifest against Terraform's
and imports every built package as Lambda would.
"""
import argparse
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE.parent.parent / "backend"
BUILD = HERE / "build"

# function -> (the folder its lambda_function.py comes from, the extra files,
# backend-relative). Keep in step with the Terraform archives while both exist.
PACKAGES = {
    "reference-api": ("reference-api", [
        "reference-api/v3_content.py", "reference-api/v3_announce.py", "reference-api/v3_train.py",
        "shared/vshield_data.py", "shared/v3_announcements.py", "shared/v3_training.py", "shared/v3_progress.py",
        "shared/v3_people.py", "shared/v3_lists_store.py", "shared/v3_lists.py", "shared/v3_campaigns.py",
        "shared/v3_outcomes.py",
    ]),
    "campaigns-api": ("campaigns-api", [
        "shared/v3_people.py", "shared/vshield_data.py", "shared/v3_campaigns.py", "shared/v3_outcomes.py",
        "shared/v3_progress.py",
    ]),
    # insights-builder and insights-summarise run this same package
    "insights-api": ("insights-api", [
        "shared/v3_training.py", "shared/v3_people.py", "shared/v3_progress.py", "shared/vshield_data.py",
        "shared/v3_campaigns.py", "shared/v3_outcomes.py",
    ]),
    "points-engine": ("points-engine", [
        "shared/v3_rollouts.py", "shared/v3_announcements.py", "shared/vshield_data.py", "shared/v3_progress.py",
        "shared/v3_campaigns.py", "shared/v3_outcomes.py",
    ]),
    "campaign-scheduler": ("campaign-scheduler", [
        "shared/v3_rollouts.py", "shared/v3_announcements.py", "shared/vshield_data.py", "shared/v3_campaigns.py",
    ]),
    "report-pull": ("report-pull", [
        "shared/v3_outcomes.py", "shared/v3_campaigns.py", "shared/vshield_data.py",
    ]),
    # send-worker is email-sender's code with another handler; v3_lists is
    # added here (Terraform's archive leaves it out) because V3 only sets
    # LISTS_MODEL on every function
    "send-worker": ("email-sender", [
        "shared/v3_campaigns.py", "shared/v3_outcomes.py", "shared/vshield_data.py", "shared/v3_lists.py",
    ]),
    # tracking-worker is tracking's code with another handler
    "tracking-worker": ("tracking", [
        "shared/v3_people.py", "shared/vshield_data.py", "shared/v3_outcomes.py", "shared/v3_campaigns.py",
        "shared/v3_progress.py",
    ]),
    "recipient-ingest": ("recipient-ingest", [
        "shared/v3_lists_store.py", "shared/v3_lists.py", "shared/vshield_data.py",
    ]),
    "package-extract": ("package-extract", [
        "shared/v3_training.py", "shared/vshield_data.py",
    ]),
    "announcement-sender": ("announcement-sender", [
        "shared/v3_rollouts.py", "shared/v3_announcements.py", "shared/vshield_data.py",
    ]),
    "announcement-feedback": ("announcement-feedback", [
        "shared/v3_rollouts.py", "shared/v3_announcements.py", "shared/vshield_data.py",
    ]),
    # the five first made by hand (deploy-lambda.yml's zip steps)
    "approval": ("approval", [
        "shared/v3_lists.py", "shared/vshield_data.py", "shared/v3_campaigns.py", "shared/v3_progress.py",
    ]),
    "campaign-reader": ("campaign-reader", [
        "shared/v3_campaigns.py", "shared/vshield_data.py",
    ]),
    "email-sender": ("email-sender", [
        "shared/v3_lists.py", "shared/vshield_data.py", "shared/v3_campaigns.py", "shared/v3_outcomes.py",
    ]),
    "report-event": ("report-event", [
        "shared/v3_outcomes.py", "shared/v3_campaigns.py", "shared/vshield_data.py",
    ]),
    "tracking": ("tracking", [
        "shared/v3_rollouts.py", "shared/v3_announcements.py", "shared/vshield_data.py", "shared/v3_people.py",
        "shared/v3_progress.py", "shared/v3_outcomes.py", "shared/v3_campaigns.py",
    ]),
}


def files_of(function):
    folder, extra = PACKAGES[function]
    return [f"{folder}/lambda_function.py", *extra]


def build(out=BUILD):
    """Every package into out/<function>/, flat, as Lambda sees it."""
    if out.exists():
        shutil.rmtree(out)
    for function in PACKAGES:
        target = out / function
        target.mkdir(parents=True)
        for rel in files_of(function):
            shutil.copy2(BACKEND / rel, target / Path(rel).name)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--list", action="store_true", help="print each package's files and stop")
    args = parser.parse_args()
    if args.list:
        for function in PACKAGES:
            print(f"{function}: {' '.join(files_of(function))}")
        return
    out = build()
    print(f"built {len(PACKAGES)} packages in {out}")


if __name__ == "__main__":
    main()
