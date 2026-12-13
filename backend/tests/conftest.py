"""Shared test setup.

Several test files set table names with os.environ.setdefault (a Lambda reads
them at import), and nothing took them away again: a later file then found,
say, RECIPIENTS_TABLE=proj-recipients and looked for a table that isn't
there (points-engine prefers <NAME>_TABLE over TABLE_PREFIX). Each test file
now gets the environment back as it found it.
"""
import os

import pytest


@pytest.fixture(autouse=True, scope="module")
def _restore_environment():
    saved = dict(os.environ)
    yield
    os.environ.clear()
    os.environ.update(saved)
