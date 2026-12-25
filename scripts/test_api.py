"""The real Commerce API on the test database, for the MCP server's tests.

    python -m scripts.test_api PORT

It empties TEST_DATABASE_URL, loads the full dataset and opens every restaurant around the clock
(except the 9 that the dataset switches off), so the tests pass at any time of day.
"""

import os
import sys

from dotenv import dotenv_values

url = os.environ.get("TEST_DATABASE_URL") or dotenv_values(".env").get("TEST_DATABASE_URL")
if not url or not url.endswith("_test"):
    sys.exit("Set TEST_DATABASE_URL to a database whose name ends in _test")
os.environ.update(
    DATABASE_URL=url, JWT_SECRET="test-secret-" + "x" * 32, SIMULATOR_ENABLED="false",
    SIMULATOR_MANUAL_ADVANCE="true", EVAL_TOKEN_ENABLED="true", TAX_PERCENT="0", DELIVERY_FEE="0",
    HIGH_VALUE_THRESHOLD="2000", CONFIRMATION_TTL_SECONDS="300", CANCEL_CUTOFF_STATUS="ACCEPTED",
)

from pathlib import Path  # noqa: E402

import uvicorn  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402
from scripts.seed import seed  # noqa: E402

if __name__ == "__main__":
    command.upgrade(Config("alembic.ini"), "head")
    with SessionLocal.begin() as db:
        tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
        db.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        seed(db, Path("data"))
        # A window that closes when it opens lasts 24 hours.
        db.execute(text("UPDATE opening_hours SET opens_at = '00:00', closes_at = '00:00'"))
    uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), log_level="warning")
