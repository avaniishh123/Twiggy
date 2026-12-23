"""Tests run on a real, separate Postgres database with a tiny hand-made menu."""

import os
from datetime import datetime, time
from decimal import Decimal
from zoneinfo import ZoneInfo

from dotenv import dotenv_values

TEST_URL = os.environ.get("TEST_DATABASE_URL") or dotenv_values(".env").get("TEST_DATABASE_URL")
if not TEST_URL or not TEST_URL.endswith("_test"):
    raise RuntimeError("Set TEST_DATABASE_URL to a database whose name ends in _test")
# Must be set before the app is imported. The tests empty this database.
os.environ.update(
    DATABASE_URL=TEST_URL, JWT_SECRET="test-secret-" + "x" * 32, SIMULATOR_ENABLED="false",
    SIMULATOR_STEP_SECONDS="30", SIMULATOR_MANUAL_ADVANCE="true",
    AVG_SPEED_KMPH="20", ROAD_FACTOR="1.3",
)

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import SessionLocal, engine  # noqa: E402
from app.deps import get_now  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base, Dish, FoodType, OpeningHours, Restaurant  # noqa: E402

IST = ZoneInfo("Asia/Kolkata")
# 2026-12-21 is a Monday.
MONDAY_NOON = datetime(2026, 12, 21, 12, 0, tzinfo=IST)


class Clock:
    now = MONDAY_NOON


@pytest.fixture(scope="session", autouse=True)
def schema():
    command.upgrade(Config("alembic.ini"), "head")


def _dish(id, restaurant, name, price, food="veg", jain=False, spice=1, allergens=(), prep=15,
          category="Mains", **extra):
    return Dish(
        id=id, restaurant_id=restaurant, name=name, price=Decimal(price), food_type=FoodType(food),
        jain_friendly=jain, spice_level=spice, allergens=list(allergens), prep_minutes=prep,
        category=category, **extra,
    )


@pytest.fixture(autouse=True)
def data(schema):
    """R1 opens 10:00-22:00 daily. R2 opens 18:00-02:00, Monday only. R3 is in another city."""
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with engine.begin() as c:
        c.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    with SessionLocal.begin() as db:
        db.add_all([
            Restaurant(id="R1", name="Green Leaf", city="Bengaluru", lat=12.97, lng=77.59,
                       cuisine="South Indian", price_band=2, rating=Decimal("4.5")),
            Restaurant(id="R2", name="Night Grill", city="Bengaluru", lat=13.07, lng=77.59,
                       cuisine="Mughlai", price_band=3, rating=Decimal("3.9")),
            Restaurant(id="R3", name="100% Pasta", city="Mumbai", lat=19.07, lng=72.87,
                       cuisine="Italian", price_band=1, rating=Decimal("4.0")),
        ])
        db.flush()
        for rid, days, opens, closes in (
            ("R1", range(7), time(10), time(22)), ("R2", [0], time(18), time(2)),
            ("R3", range(7), time(10), time(22)),
        ):
            db.add_all(OpeningHours(restaurant_id=rid, day_of_week=d, opens_at=opens,
                                    closes_at=closes) for d in days)
        db.add_all([
            _dish("D1", "R1", "Masala Dosa", "120.50", spice=2, prep=10),
            _dish("D2", "R1", "Peanut Chutney Idli", "80", jain=True, allergens=["peanut"]),
            _dish("D3", "R1", "Egg Dosa", "150", food="egg", allergens=["egg"]),
            _dish("D4", "R1", "Mango Lassi", "90", allergens=["dairy"], category="Drinks",
                  is_available=False),
            _dish("D5", "R2", "Chicken Tikka", "320", food="nonveg", spice=4, prep=25),
            _dish("D6", "R3", "Penne", "250", allergens=["gluten"]),
        ])


@pytest.fixture
def clock():
    Clock.now = MONDAY_NOON
    app.dependency_overrides[get_now] = lambda: Clock.now
    yield Clock
    app.dependency_overrides.clear()


@pytest.fixture
def client(clock):
    with TestClient(app) as c:
        yield c


@pytest.fixture
def new_user(client):
    def make(email="a@example.com", address="1 MG Road"):
        r = client.post("/api/auth/signup",
                        json={"email": email, "password": "correct horse", "name": "Asha"})
        assert r.status_code == 201, r.text
        headers = {"Authorization": f"Bearer {r.json()['access_token']}"}
        if address:
            client.patch("/api/me", headers=headers,
                         json={"address": address, "lat": 12.97, "lng": 77.59})
        return headers
    return make


@pytest.fixture
def user(new_user):
    return new_user()
