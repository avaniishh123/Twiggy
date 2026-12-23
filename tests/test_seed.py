import json
from pathlib import Path

import pytest
from sqlalchemy import func, select, text

from app.db import SessionLocal
from app.models import Dish, OpeningHours, Restaurant
from scripts.seed import SeedError, load, seed

DATA = Path("data")


@pytest.fixture(autouse=True)
def empty(data):
    with SessionLocal.begin() as db:
        db.execute(text("TRUNCATE restaurants CASCADE"))


def run(folder=DATA):
    with SessionLocal.begin() as db:
        return seed(db, folder)


def count(model):
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(model))


def test_seed_twice_gives_the_same_rows_and_repairs_edits():
    expected = {"restaurants": 120, "dishes": 3000, "opening_hours": 840}
    assert run() == expected
    with SessionLocal.begin() as db:
        db.get(Dish, "D0001").price = 1
    assert run() == expected
    with SessionLocal() as db:
        d = db.get(Dish, "D0001")
        assert (d.name, d.price, d.category) == ("Mysore Masala Dosa", 343, "Tiffin")
        closed = select(func.count()).where(~Restaurant.accepting_orders)
        assert db.scalar(closed) == 9


@pytest.mark.parametrize("change", [
    {"price": -5}, {"allergens": ["fish"]}, {"restaurant_id": "R999"}, {"id": "D0002"},
    {"name": "Mystery Stew"}, {"surprise": 1},
])
def test_one_bad_row_saves_nothing(tmp_path, change):
    dishes = json.loads((DATA / "dishes.json").read_text("utf-8"))
    dishes[0] |= change
    (tmp_path / "dishes.json").write_text(json.dumps(dishes))
    (tmp_path / "restaurants.json").write_bytes((DATA / "restaurants.json").read_bytes())
    with pytest.raises(SeedError):
        run(tmp_path)
    assert count(Dish) == count(Restaurant) == count(OpeningHours) == 0


def test_extra_rows_in_the_database_fail_the_count_check():
    with SessionLocal.begin() as db:
        db.add(Restaurant(id="X", name="Stray", city="Pune", lat=18, lng=73, cuisine="Test",
                          price_band=1, rating=4))
    with pytest.raises(SeedError, match="Wrong row counts"):
        run()
    assert count(Dish) == 0


def test_csv_and_json_hold_the_same_data():
    assert load(DATA, (120, 3000), "csv") == load(DATA, (120, 3000), "json")


def test_csv_is_used_when_there_is_no_json(tmp_path):
    for name in ("restaurants.csv", "dishes.csv"):
        (tmp_path / name).write_bytes((DATA / name).read_bytes())
    assert run(tmp_path)["dishes"] == 3000
    with pytest.raises(SeedError, match="does not exist"):
        run(tmp_path / "nowhere")
