from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest

from app.db import SessionLocal
from app.models import Dish, OrderStatus, Restaurant
from app.services.orders import NEXT_STEP, TRANSITIONS
from app.services.simulator import advance_due_orders


def code(r):
    return r.json()["error"]["code"]


def add(client, user, dish="D1", quantity=1):
    return client.post("/api/cart/items", headers=user,
                       json={"dish_id": dish, "quantity": quantity})


@pytest.fixture
def order(client, user):
    add(client, user, "D1", 2)
    r = client.post("/api/orders", headers=user)
    assert r.status_code == 201, r.text
    return r.json()


# ---------- cart ----------
def test_cart_flow(client, user):
    assert client.get("/api/cart", headers=user).json()["items"] == []
    add(client, user, "D1", 2)
    cart = add(client, user, "D1").json()
    assert cart["items"][0]["quantity"] == 3 and cart["total"] == 361.5
    assert add(client, user, "D2").json()["total"] == 441.5
    r = client.patch("/api/cart/items/D1", headers=user, json={"quantity": 1})
    assert r.json()["total"] == 200.5
    assert client.delete("/api/cart/items/D1", headers=user).json()["total"] == 80
    assert client.delete("/api/cart/items/D2", headers=user).json()["restaurant_id"] is None
    assert client.delete("/api/cart/items/D2", headers=user).status_code == 404


def test_one_restaurant_per_cart(client, user):
    add(client, user, "D1")
    r = add(client, user, "D5")
    assert (r.status_code, code(r)) == (409, "DIFFERENT_RESTAURANT")
    client.delete("/api/cart", headers=user)
    assert add(client, user, "D5").json()["restaurant_id"] == "R2"


def test_cart_rejects(client, user):
    assert code(add(client, user, "D4")) == "DISH_UNAVAILABLE"
    assert add(client, user, "nope").status_code == 404
    assert add(client, user, "D1", 0).status_code == 422
    add(client, user, "D1", 20)
    assert code(add(client, user, "D1")) == "QUANTITY_LIMIT"


def test_parallel_adds_are_not_lost(client, user):
    with ThreadPoolExecutor(8) as pool:
        assert {r.status_code for r in pool.map(lambda _: add(client, user), range(8))} == {201}
    assert client.get("/api/cart", headers=user).json()["items"][0]["quantity"] == 8


# ---------- placing ----------
def test_order_from_cart(client, user, order):
    assert order["status"] == "PLACED" and order["total"] == 241
    assert order["eta_minutes"] == 10
    assert [h["to_status"] for h in order["history"]] == ["PLACED"]
    assert client.get("/api/cart", headers=user).json()["items"] == []
    assert client.get("/api/orders", headers=user).json()["total"] == 1


def test_old_order_keeps_its_price(client, user, order):
    with SessionLocal.begin() as db:
        db.get(Dish, "D1").price = 999
    r = client.get(f"/api/orders/{order['id']}", headers=user).json()
    assert r["items"][0]["unit_price"] == 120.5 and r["total"] == 241


def test_closed_restaurant_is_refused_and_cart_is_kept(client, user, clock):
    add(client, user, "D5")  # Night Grill opens at 18:00, it is noon
    r = client.post("/api/orders", headers=user)
    assert (r.status_code, code(r)) == (409, "RESTAURANT_CLOSED")
    assert r.json()["error"]["details"]["timezone"] == "Asia/Kolkata"
    assert client.get("/api/orders", headers=user).json()["total"] == 0
    assert len(client.get("/api/cart", headers=user).json()["items"]) == 1
    clock.now += timedelta(hours=6)
    assert client.post("/api/orders", headers=user).status_code == 201


def test_not_accepting_orders_beats_opening_hours(client, user):
    add(client, user)  # Green Leaf is inside its hours
    with SessionLocal.begin() as db:
        db.get(Restaurant, "R1").accepting_orders = False
    r = client.post("/api/orders", headers=user)
    assert (r.status_code, code(r)) == (409, "RESTAURANT_CLOSED")
    assert r.json()["error"]["details"]["reason"] == "NOT_ACCEPTING_ORDERS"
    assert client.get("/api/restaurants/R1").json()["is_open"] is False


def test_order_rejects(client, user, new_user):
    assert code(client.post("/api/orders", headers=user)) == "CART_EMPTY"
    homeless = new_user("b@example.com", address=None)
    add(client, homeless)
    assert code(client.post("/api/orders", headers=homeless)) == "ADDRESS_REQUIRED"
    add(client, user)
    with SessionLocal.begin() as db:
        db.get(Dish, "D1").is_available = False
    assert code(client.post("/api/orders", headers=user)) == "DISH_UNAVAILABLE"


def test_double_click_makes_one_order(client, user):
    add(client, user)
    with ThreadPoolExecutor(5) as pool:
        codes = list(pool.map(lambda _: client.post("/api/orders", headers=user).status_code,
                              range(5)))
    assert sorted(codes) == [201, 409, 409, 409, 409]


def test_users_cannot_touch_each_others_orders(client, new_user, order):
    other = new_user("b@example.com")
    url = f"/api/orders/{order['id']}"
    assert client.get(url, headers=other).status_code == 404
    assert client.post(f"{url}/cancel", headers=other).status_code == 404
    assert client.post(f"{url}/advance", headers=other).status_code == 404
    assert client.get("/api/orders", headers=other).json()["total"] == 0


# ---------- lifecycle ----------
def test_every_simulator_step_is_a_legal_transition():
    assert all(new in TRANSITIONS[old] for old, new in NEXT_STEP.items())
    assert set(TRANSITIONS) == set(OrderStatus)


def test_manual_advance_to_delivered(client, user, order):
    url = f"/api/orders/{order['id']}/advance"
    seen = [client.post(url, headers=user).json()["status"] for _ in range(4)]
    assert seen == ["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    assert client.post(url, headers=user).status_code == 409


def test_cancel_until_cooking_starts(client, user, order):
    url = f"/api/orders/{order['id']}"
    client.post(f"{url}/advance", headers=user)
    assert client.post(f"{url}/cancel", headers=user).json()["status"] == "CANCELLED"
    assert code(client.post(f"{url}/advance", headers=user)) == "INVALID_TRANSITION"
    add(client, user)
    second = f"/api/orders/{client.post('/api/orders', headers=user).json()['id']}"
    client.post(f"{second}/advance", headers=user)
    client.post(f"{second}/advance", headers=user)
    r = client.post(f"{second}/cancel", headers=user)
    assert (r.status_code, code(r)) == (409, "INVALID_TRANSITION")


def test_timer_moves_only_due_orders_one_step(client, user, order, clock):
    assert advance_due_orders(clock.now + timedelta(seconds=29)) == 0
    assert advance_due_orders(clock.now + timedelta(seconds=30)) == 1
    assert advance_due_orders(clock.now + timedelta(seconds=59)) == 0
    for step in (60, 90, 120):
        assert advance_due_orders(clock.now + timedelta(seconds=step)) == 1
    assert advance_due_orders(clock.now + timedelta(days=1)) == 0
    r = client.get(f"/api/orders/{order['id']}", headers=user).json()
    assert r["status"] == "DELIVERED" and len(r["history"]) == 5
    assert {h["changed_by"] for h in r["history"][1:]} == {"simulator"}
