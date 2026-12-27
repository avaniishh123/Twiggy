"""Load the dataset into Postgres. Safe to run again: python -m scripts.seed

Reads restaurants and dishes from JSON or CSV. Both give the same rows. Use --format to choose.

1. Validate every row in memory. One bad row stops the run before the database is touched.
2. Insert or update by dataset id, all in one transaction.
3. Count rows inside that transaction. A wrong count rolls everything back.
"""

import argparse
import csv
import re
import sys
from collections import Counter
from datetime import time
from decimal import Decimal
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.cities import CITY_CENTRES
from app.config import get_settings
from app.db import SessionLocal
from app.models import Diet, DietPreference, Dish, FoodType, OpeningHours, Restaurant, User
from app.schemas import Allergen
from app.security import hash_password

# Public on purpose: these are the test logins in the README. They exist only with DEMO_ACCOUNTS=true.
DEMO_PASSWORD = "twiggy-demo"
DEMO_ACCOUNTS = [
    ("veg@twiggy.demo", "Demo Veg", "Hyderabad", Diet.VEG, ["peanut"], 500),
    ("jain@twiggy.demo", "Demo Jain", "Mumbai", Diet.JAIN, [], 600),
    ("nonveg@twiggy.demo", "Demo Nonveg", "Bengaluru", Diet.NONVEG, [], 3000),
]

# The dataset has no category column, but menus need one. Its 3,000 dishes are 45 base dishes plus
# a size such as "(Large)", so each base dish is given a category by hand.
CATEGORIES = {
    "Rice & Biryani": [
        "Paneer Biryani", "Egg Biryani", "Veg Dum Biryani", "Mutton Biryani",
        "Hyderabadi Chicken Biryani", "Schezwan Fried Rice", "Egg Fried Rice", "Jeera Rice",
        "Lemon Rice", "Millet Khichdi",
    ],
    "Mains": [
        "Veg Manchurian", "Kung Pao Chicken", "Chilli Paneer", "Veg Hakka Noodles",
        "Chole Bhature", "Dal Makhani", "Aloo Paratha", "Rogan Josh", "Butter Chicken",
        "Paneer Butter Masala", "Kadai Paneer", "Veg Thali (Coastal)", "Fish Fry", "Crab Masala",
        "Prawn Curry", "Chettinad Chicken",
    ],
    "Tiffin": ["Mysore Masala Dosa", "Masala Dosa", "Rava Upma", "Idli Sambar", "Medu Vada"],
    "Salads & Bowls": [
        "Sprouts Chaat", "Paneer Tikka Salad", "Grilled Chicken Bowl", "Quinoa Salad",
    ],
    "Street Food": [
        "Pav Bhaji", "Vada Pav", "Pani Puri", "Dabeli", "Bhel Puri", "Chicken Kathi Roll",
    ],
    "Desserts": [
        "Rasmalai", "Fruit Custard", "Peanut Chikki", "Gulab Jamun", "Chocolate Brownie",
    ],
}
CATEGORY_OF = {dish: category for category, dishes in CATEGORIES.items() for dish in dishes}
SIZE = re.compile(r" \((Regular|Large|Special|Combo)\)$")
HOURS = re.compile(r"^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$")
RatingIn = Annotated[Decimal, Field(ge=0, le=5, decimal_places=1)]


class Row(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a new column should be noticed, not dropped


class RestaurantRow(Row):
    id: str = Field(pattern=r"^R\d{3}$")
    name: str = Field(min_length=1, max_length=200)
    city: str = Field(min_length=1, max_length=60)
    cuisine: str = Field(min_length=1, max_length=60)
    description: str
    lat: float = Field(ge=6, le=38)  # inside India
    lng: float = Field(ge=68, le=98)
    rating: RatingIn
    open_hours: str = Field(pattern=HOURS)
    is_open: bool
    price_band: int = Field(ge=1, le=4)


class DishRow(Row):
    id: str = Field(pattern=r"^D\d{4}$")
    restaurant_id: str
    name: str = Field(min_length=1, max_length=200)
    veg_type: FoodType
    jain_friendly: bool
    spice_level: int = Field(ge=0, le=5)  # the README says 1 to 5, but 430 dishes have 0
    allergens: list[Allergen] | None  # must be present; null means not known
    price: Decimal = Field(gt=0, decimal_places=2)
    prep_minutes: int = Field(ge=1, le=180)
    rating: RatingIn


class SeedError(Exception):
    pass


def category_of(name: str) -> str | None:
    return CATEGORY_OF.get(SIZE.sub("", name))


def read_rows(folder: Path, name: str, row_type: type[Row], file_format: str) -> list:
    """`auto` takes the JSON file when it is there and the CSV file when it is not."""
    path = folder / f"{name}.{'json' if file_format == 'auto' else file_format}"
    if file_format == "auto" and not path.exists():
        path = folder / f"{name}.csv"
    rows = TypeAdapter(list[row_type])
    try:
        if path.suffix == ".json":
            return rows.validate_json(path.read_bytes())
        with open(path, encoding="utf-8-sig", newline="") as f:
            raw = list(csv.DictReader(f))
        for row in raw:
            if "allergens" in row:  # "gluten;tree_nut" in the CSV, a list in the JSON
                row["allergens"] = [a for a in row["allergens"].split(";") if a]
        return rows.validate_python(raw)
    except FileNotFoundError as e:
        raise SeedError(f"{path} does not exist") from e
    except ValidationError as e:
        raise SeedError(f"Bad rows in {path}:\n{e}") from e


def load(
    folder: Path, expect: tuple[int, int], file_format: str = "auto"
) -> tuple[list[RestaurantRow], list[DishRow]]:
    restaurants = read_rows(folder, "restaurants", RestaurantRow, file_format)
    dishes = read_rows(folder, "dishes", DishRow, file_format)

    problems = []
    if (len(restaurants), len(dishes)) != expect:
        problems.append(f"files have {len(restaurants)} restaurants and {len(dishes)} dishes")
    for rows in (restaurants, dishes):
        problems += [f"duplicate id {i}" for i, n in Counter(r.id for r in rows).items() if n > 1]
    known = {r.id for r in restaurants}
    for d in dishes:
        if d.restaurant_id not in known:
            problems.append(f"{d.id} points at missing restaurant {d.restaurant_id}")
        if category_of(d.name) is None:
            problems.append(f"{d.id} '{d.name}' has no category, add it to CATEGORIES")
        if d.jain_friendly and d.veg_type != FoodType.VEG:
            problems.append(f"{d.id} is marked Jain-friendly but is not veg")
    if problems:
        raise SeedError("Dataset problems:\n" + "\n".join(problems[:20]))
    return restaurants, dishes


def _upsert(db: Session, model, rows: list[dict]) -> None:
    for start in range(0, len(rows), 1000):  # Postgres allows 65,535 parameters per statement
        stmt = insert(model).values(rows[start:start + 1000])
        changes = {c: stmt.excluded[c] for c in rows[0] if c != "id"}
        db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_=changes))


def seed(
    db: Session, folder: Path, expect: tuple[int, int] = (120, 3000), file_format: str = "auto"
) -> dict[str, int]:
    """Runs inside the caller's transaction."""
    restaurants, dishes = load(folder, expect, file_format)
    _upsert(db, Restaurant, [
        r.model_dump(exclude={"open_hours", "is_open"}) | {"accepting_orders": r.is_open}
        for r in restaurants
    ])
    _upsert(db, Dish, [
        d.model_dump(exclude={"veg_type"})
        | {"food_type": d.veg_type, "category": category_of(d.name)}
        for d in dishes
    ])
    # The dataset gives one window for every day, so replace all seven.
    db.execute(delete(OpeningHours).where(
        OpeningHours.restaurant_id.in_([r.id for r in restaurants])))
    windows = []
    for r in restaurants:
        opens, closes = map(time.fromisoformat, r.open_hours.split("-"))
        windows += [
            {"restaurant_id": r.id, "day_of_week": day, "opens_at": opens, "closes_at": closes}
            for day in range(7)
        ]
    db.execute(insert(OpeningHours), windows)

    counts = {
        m.__tablename__: db.scalar(select(func.count()).select_from(m))
        for m in (Restaurant, Dish, OpeningHours)
    }
    wanted = {"restaurants": expect[0], "dishes": expect[1], "opening_hours": expect[0] * 7}
    if counts != wanted:
        raise SeedError(f"Wrong row counts, nothing was saved. Expected {wanted}, found {counts}")
    return counts


def seed_demo_accounts(db: Session) -> None:
    """Every start puts the profiles back, because anyone can sign in and change them."""
    for email, name, city, diet, allergens, budget in DEMO_ACCOUNTS:
        user = db.scalar(select(User).where(User.email == email))
        if not user:
            user = User(email=email, password_hash=hash_password(DEMO_PASSWORD))
            db.add(user)
        user.name, user.city, user.address = name, city, f"12 Demo Street, {city}"
        user.lat, user.lng = CITY_CENTRES[city]
        prefs = user.diet_preference or DietPreference()
        prefs.diet, prefs.allergens, prefs.default_budget = diet, allergens, budget
        user.diet_preference = prefs


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed the Twiggy database")
    parser.add_argument("--data", type=Path, default=Path("data"))
    parser.add_argument("--format", choices=["auto", "json", "csv"], default="auto")
    args = parser.parse_args()
    try:
        with SessionLocal.begin() as db:
            counts = seed(db, args.data, file_format=args.format)
            if get_settings().demo_accounts:
                seed_demo_accounts(db)
    except SeedError as e:
        print(f"SEED FAILED: {e}", file=sys.stderr)
        return 1
    print("Seed OK:", ", ".join(f"{table}={n}" for table, n in counts.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
