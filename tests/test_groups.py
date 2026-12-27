"""Friends fill one list, the host orders it, and no rule gets weaker on the way."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest

from app.db import SessionLocal
from app.models import Dish
from tests.test_cart_orders import add, code, preview


def diet(client, user, diet="nonveg", allergens=(), budget=None):
    r = client.put("/api/me/diet-preferences", headers=user,
                   json={"diet": diet, "allergens": list(allergens), "default_budget": budget})
    assert r.status_code == 200, r.text


@pytest.fixture
def friend(new_user):
    return new_user("friend@example.com", address=None)


@pytest.fixture
def group(client, user):
    add(client, user, "D1", 1)
    r = client.post("/api/groups", headers=user, json={"restaurant_id": "R1"})
    assert r.status_code == 201, r.text
    return f"/api/groups/{r.json()['code']}"


def pick(client, user, group, dish, n=1):
    return client.put(f"{group}/dishes/{dish}", headers=user, json={"quantity": n})


def close(client, user, group, total):
    return client.post(f"{group}/close", headers=user, json={"total": total})


def test_friends_pick_and_the_host_orders_everything(client, user, friend, group):
    pick(client, friend, group, "D1", 2)
    seen = pick(client, friend, group, "D3", 1).json()
    assert [(p["is_host"], p["is_you"], p["subtotal"]) for p in seen["people"]] == [
        (True, False, 120.5), (False, True, 391.0)]
    assert seen["total"] == 511.5 and not seen["is_host"]

    closed = close(client, user, group, 511.5).json()
    assert closed["status"] == "CLOSED" and closed["order_status"] is None
    cart = client.get("/api/cart", headers=user).json()
    assert {i["dish_id"]: i["quantity"] for i in cart["items"]} == {"D1": 3, "D3": 1}
    assert client.get("/api/cart", headers=friend).json()["items"] == []
    assert client.get("/api/orders", headers=user).json()["total"] == 0  # closing orders nothing

    client.post("/api/orders", headers=user,
                json={"confirmation_id": preview(client, user).json()["confirmation_id"]})
    after = client.get(group, headers=friend).json()
    assert after["order_status"] == "PLACED"
    assert "MG Road" not in str(after)
    assert code(client.post(f"{group}/reopen", headers=user)) == "GROUP_CLOSED"


def test_a_dish_must_suit_the_friend_and_the_host(client, user, friend, group):
    diet(client, friend, allergens=["egg"])
    assert code(pick(client, friend, group, "D3")) == "ALLERGEN_CONFLICT"
    diet(client, friend)
    diet(client, user, "veg", ["peanut"])
    refused = [pick(client, friend, group, d) for d in ("D3", "D2")]
    assert [code(r) for r in refused] == ["NOT_FOR_THIS_GROUP"] * 2
    assert "peanut" not in refused[1].json()["error"]["message"].lower().replace("peanut chutney idli", "")
    menu = client.get(f"{group}/menu", headers=friend).json()
    assert [d["id"] for d in menu["items"]] == ["D1"] and menu["hidden_dishes"] == 2


def test_rules_that_changed_later_still_stop_the_order(client, user, friend, group):
    pick(client, friend, group, "D3")
    diet(client, user, "veg")
    before = client.get("/api/cart", headers=user).json()["items"]
    assert code(close(client, user, group, 270.5)) == "DIETARY_RESTRICTION"
    assert client.get("/api/cart", headers=user).json()["items"] == before  # nothing half done
    assert client.get(group, headers=user).json()["status"] == "OPEN"


def test_the_host_agrees_to_the_exact_total(client, user, friend, group):
    diet(client, user, budget=200)
    pick(client, friend, group, "D3")
    assert code(close(client, user, group, 120.5)) == "GROUP_CHANGED"
    assert close(client, user, group, 270.5).status_code == 200  # above the budget, but agreed to
    assert preview(client, user).status_code == 200
    # That budget was for this cart only, and does not allow more.
    assert code(add(client, user, "D1", 1)) == "BUDGET_EXCEEDED"


def test_above_the_limit_the_second_yes_is_still_needed(client, user, friend, group):
    pick(client, friend, group, "D3", 14)
    close(client, user, group, 2220.5)
    seen = preview(client, user).json()
    assert seen["additional_confirmation_required"]
    placed = client.post("/api/orders", headers=user, json={"confirmation_id": seen["confirmation_id"]})
    assert code(placed) == "ADDITIONAL_CONFIRMATION_REQUIRED"


def test_only_the_host_can_remove_close_and_reopen(client, user, friend, group):
    theirs = pick(client, friend, group, "D3").json()["people"][1]["picks"][0]["id"]
    mine = client.get(group, headers=user).json()["people"][0]["picks"][0]["id"]
    assert code(client.delete(f"{group}/picks/{mine}", headers=friend)) == "NOT_THE_HOST"
    assert code(close(client, friend, group, 270.5)) == "NOT_THE_HOST"
    assert client.delete(f"{group}/picks/{theirs}", headers=user).json()["total"] == 120.5
    close(client, user, group, 120.5)
    assert code(pick(client, friend, group, "D3")) == "GROUP_CLOSED"
    assert code(client.post(f"{group}/reopen", headers=friend)) == "NOT_THE_HOST"
    assert client.post(f"{group}/reopen", headers=user).json()["status"] == "OPEN"
    assert pick(client, friend, group, "D3").status_code == 200


def test_limits(client, clock, user, friend, group):
    assert client.get(group).status_code == 401
    assert code(client.get("/api/groups/made-up", headers=user)) == "GROUP_ORDER_NOT_FOUND"
    assert code(pick(client, friend, group, "D6")) == "DISH_NOT_FOUND"  # another restaurant
    assert code(pick(client, friend, group, "D4")) == "DISH_UNAVAILABLE"
    assert code(pick(client, friend, group, "D1", 20)) == "QUANTITY_LIMIT"  # the host has one
    assert pick(client, friend, group, "D1", 0).json()["total"] == 120.5
    again = client.post("/api/groups", headers=user, json={"restaurant_id": "R1"}).json()
    assert group.endswith(again["code"])  # a second press keeps the list
    clock.now += timedelta(hours=13)
    assert client.get(group, headers=user).json()["status"] == "EXPIRED"
    assert code(pick(client, friend, group, "D1")) == "GROUP_CLOSED"


def test_a_closed_restaurant_or_missing_dish_keeps_the_group_open(client, clock, user, group):
    clock.now += timedelta(hours=11)  # 23:00
    assert code(close(client, user, group, 120.5)) == "RESTAURANT_CLOSED"
    clock.now -= timedelta(hours=11)
    with SessionLocal.begin() as db:
        db.get(Dish, "D1").is_available = False
    assert code(close(client, user, group, 120.5)) == "DISH_UNAVAILABLE"
    assert client.get(group, headers=user).json()["status"] == "OPEN"


def test_friends_who_pick_at_the_same_moment_do_not_lose_a_dish(client, new_user, group):
    friends = [new_user(f"f{i}@example.com", address=None) for i in range(6)]
    with ThreadPoolExecutor(6) as pool:
        done = list(pool.map(lambda f: pick(client, f, group, "D3", 4), friends))
    assert sorted(r.status_code for r in done) == [200] * 5 + [409]  # 24 would be above 20
    assert client.get(group, headers=friends[0]).json()["total"] == 120.5 + 5 * 4 * 150
