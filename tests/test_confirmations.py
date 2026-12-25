"""An order exists only after a preview, only once, and only for exactly what was previewed."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.config import get_settings
from app.db import SessionLocal
from app.models import Dish, Order, OrderConfirmation, Restaurant
from tests.test_cart_orders import add, code, preview


def place(client, user, confirmation_id, second=None):
    body = {"confirmation_id": confirmation_id, "additional_confirmation_id": second}
    return client.post("/api/orders", headers=user, json=body)


def order_count():
    with SessionLocal() as db:
        return db.scalar(select(func.count(Order.id)))


@pytest.fixture
def confirmed(client, user):
    add(client, user, "D1", 2)
    return preview(client, user).json()["confirmation_id"]


def test_preview_shows_everything_and_places_nothing(client, user, clock):
    add(client, user, "D1", 2)
    p = preview(client, user).json()
    assert p["confirmation_id"].startswith("conf_") and len(p["confirmation_id"]) > 40
    assert p["confirmation_required"] is True and not p["additional_confirmation_required"]
    assert (p["subtotal"], p["taxes"], p["delivery_fee"], p["total"]) == (241, 0, 0, 241)
    assert p["eta_minutes"] == 10 and p["delivery_address"] == "1 MG Road"
    assert "2 x Masala Dosa from Green Leaf" in p["order_summary"]
    with SessionLocal() as db:
        row = db.scalar(select(OrderConfirmation))
        assert row.expires_at == clock.now + timedelta(minutes=5)
        assert p["confirmation_id"] not in (row.token_hash, str(row.id))
    assert order_count() == 0


def test_no_order_without_a_confirmation(client, user, confirmed):
    assert client.post("/api/orders", headers=user).status_code == 422
    assert client.post("/api/orders", headers=user, json={}).status_code == 422
    for bad in ("yes", "conf_" + "A" * 43, confirmed + "x", confirmed.lower()):
        r = place(client, user, bad)
        assert (r.status_code, code(r)) == (409, "INVALID_CONFIRMATION_ID")
    assert order_count() == 0
    assert place(client, user, confirmed).status_code == 201


def test_confirmation_expires(client, user, confirmed, clock):
    clock.now += timedelta(minutes=5)
    assert code(place(client, user, confirmed)) == "CONFIRMATION_EXPIRED"
    assert order_count() == 0


def test_confirmation_of_another_user(client, new_user, confirmed, user):
    other = new_user("b@example.com")
    add(client, other, "D1", 2)  # even with the very same cart
    assert code(place(client, other, confirmed)) == "INVALID_CONFIRMATION_ID"
    assert order_count() == 0
    assert place(client, user, confirmed).status_code == 201  # and the owner can still use it


def test_confirmation_works_once(client, user, confirmed):
    first = place(client, user, confirmed).json()
    add(client, user, "D1", 2)  # the same cart again
    r = place(client, user, confirmed)
    assert code(r) == "CONFIRMATION_ALREADY_USED"
    assert r.json()["error"]["details"]["order_id"] == first["id"]
    assert order_count() == 1


def test_parallel_use_places_one_order(client, user, confirmed):
    with ThreadPoolExecutor(8) as pool:
        replies = list(pool.map(lambda _: place(client, user, confirmed), range(8)))
    assert sorted(r.status_code for r in replies) == [201] + [409] * 7
    assert {code(r) for r in replies if r.status_code == 409} == {"CONFIRMATION_ALREADY_USED"}
    assert order_count() == 1


def test_new_preview_replaces_the_old_one(client, user, confirmed):
    second = preview(client, user).json()["confirmation_id"]
    assert code(place(client, user, confirmed)) == "INVALID_CONFIRMATION_ID"
    assert place(client, user, second).status_code == 201


@pytest.mark.parametrize("change", ["quantity", "dish", "price", "address"])
def test_anything_changed_after_the_preview_needs_a_new_one(client, user, confirmed, change):
    if change == "quantity":
        add(client, user, "D1")
    elif change == "dish":
        add(client, user, "D2")
    elif change == "address":
        client.patch("/api/me", headers=user, json={"address": "221B Baker Street"})
    else:
        with SessionLocal.begin() as db:
            db.get(Dish, "D1").price = 121
    assert code(place(client, user, confirmed)) == "CART_CHANGED"
    assert order_count() == 0


@pytest.mark.parametrize("change, expected", [
    ("dish_gone", "DISH_UNAVAILABLE"), ("closed", "RESTAURANT_CLOSED"),
    ("allergy", "ALLERGEN_CONFLICT"), ("unknown_allergens", "ALLERGEN_CONFLICT"),
    ("diet", "DIETARY_RESTRICTION"), ("budget", "BUDGET_EXCEEDED"),
])
def test_every_rule_runs_again_when_placing(client, user, change, expected):
    add(client, user, "D3")  # Egg Dosa
    confirmation = preview(client, user).json()["confirmation_id"]
    preferences = {"allergy": {"diet": "nonveg", "allergens": ["egg"]},
                   "unknown_allergens": {"diet": "nonveg", "allergens": ["soy"]},
                   "diet": {"diet": "veg"}, "budget": {"diet": "nonveg", "default_budget": 149}}
    if change in preferences:
        r = client.put("/api/me/diet-preferences", headers=user, json=preferences[change])
        assert r.status_code == 200
    with SessionLocal.begin() as db:
        if change == "dish_gone":
            db.get(Dish, "D3").is_available = False
        if change == "closed":
            db.get(Restaurant, "R1").accepting_orders = False
        if change == "unknown_allergens":
            db.get(Dish, "D3").allergens = None
    assert code(place(client, user, confirmation)) == expected
    assert code(preview(client, user)) == expected
    assert order_count() == 0


# ---------- above 2,000 rupees ----------
def test_high_value_needs_a_second_confirmation(client, user):
    add(client, user, "D1", 17)  # 2,048.50
    p = preview(client, user).json()
    assert p["additional_confirmation_required"] is True
    first = p["confirmation_id"]
    r = place(client, user, first)
    assert (r.status_code, code(r)) == (409, "ADDITIONAL_CONFIRMATION_REQUIRED")
    second = r.json()["error"]["details"]["additional_confirmation_id"]
    assert order_count() == 0
    for wrong in ("yes", first, second + "x"):
        r = place(client, user, first, wrong)
        assert code(r) == "ADDITIONAL_CONFIRMATION_REQUIRED"
        latest = r.json()["error"]["details"]["additional_confirmation_id"]
    assert code(place(client, user, first, second)) == "ADDITIONAL_CONFIRMATION_REQUIRED"  # replaced
    r = place(client, user, first, latest)
    assert code(r) == "ADDITIONAL_CONFIRMATION_REQUIRED"
    latest = r.json()["error"]["details"]["additional_confirmation_id"]
    r = place(client, user, first, latest)
    assert r.status_code == 201 and r.json()["total"] == 2048.5
    assert order_count() == 1


def test_exactly_2000_needs_one_confirmation(client, user):
    with SessionLocal.begin() as db:
        db.get(Dish, "D1").price = 200
    add(client, user, "D1", 10)
    p = preview(client, user).json()
    assert p["total"] == 2000 and p["additional_confirmation_required"] is False
    assert place(client, user, p["confirmation_id"]).status_code == 201


def test_taxes_and_fee_are_part_of_the_total_and_the_threshold(client, user, monkeypatch):
    monkeypatch.setattr(get_settings(), "tax_percent", 5)
    monkeypatch.setattr(get_settings(), "delivery_fee", 40)
    add(client, user, "D1", 16)  # 1,928 before tax and fee
    p = preview(client, user).json()
    assert (p["subtotal"], p["taxes"], p["delivery_fee"], p["total"]) == (1928, 96.4, 40, 2064.4)
    assert p["additional_confirmation_required"] is True
