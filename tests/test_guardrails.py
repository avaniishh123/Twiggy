from pathlib import Path

import pytest
from sqlalchemy import select, text

from app.db import SessionLocal
from app.errors import ApiError
from app.models import ALLERGENS, Diet, Dish
from app.services.guardrails import Restrictions
from scripts.seed import seed
from tests.test_cart_orders import add, code


def set_profile(client, user, **profile):
    r = client.put("/api/me/diet-preferences", headers=user, json=profile)
    assert r.status_code == 200, r.text


def test_sql_and_python_rules_agree_on_the_whole_dataset():
    with SessionLocal.begin() as db:
        db.execute(text("TRUNCATE restaurants CASCADE"))
        seed(db, Path("data"))
        for unknown in ("D0001", "D0002", "D0003"):
            db.get(Dish, unknown).allergens = None
    with SessionLocal() as db:
        dishes = db.scalars(select(Dish)).all()
        for diet in Diet:
            for allergens in ((), *((a,) for a in ALLERGENS), ("peanut", "dairy")):
                limits = Restrictions(diet, allergens, None)

                def passes(dish):
                    try:
                        limits.check_dish(dish)
                        return True
                    except ApiError:
                        return False
                sql = set(db.scalars(select(Dish.id).where(*limits.conditions())))
                assert sql == {d.id for d in dishes if passes(d)}, (diet, allergens)


@pytest.mark.parametrize("profile, dish, expected", [
    ({"diet": "veg", "allergens": ["peanuts"]}, "D2", "ALLERGEN_CONFLICT"),
    ({"diet": "veg", "allergens": ["nuts"]}, "D2", "ALLERGEN_CONFLICT"),
    ({"diet": "veg"}, "D3", "DIETARY_RESTRICTION"),
    ({"diet": "eggetarian"}, "D3", None),
    ({"diet": "jain"}, "D1", "DIETARY_RESTRICTION"),  # veg, but not Jain-friendly
    ({"diet": "jain"}, "D2", None),
    ({"diet": "nonveg"}, "D3", None),
    ({"diet": "veg", "default_budget": 120}, "D1", "BUDGET_EXCEEDED"),
    ({"diet": "veg", "default_budget": 120.5}, "D1", None),
])
def test_add_follows_the_profile(client, user, profile, dish, expected):
    set_profile(client, user, **profile)
    r = add(client, user, dish)
    if expected is None:
        assert r.status_code == 201, r.text
    else:
        assert (r.status_code, code(r)) == (409, expected)
        assert client.get("/api/cart", headers=user).json()["items"] == []


def test_unknown_allergens_are_refused_only_to_people_with_allergies(client, user):
    with SessionLocal.begin() as db:
        db.get(Dish, "D1").allergens = None
    set_profile(client, user, diet="veg", allergens=["soy"])
    r = add(client, user)
    assert code(r) == "ALLERGEN_CONFLICT"
    assert r.json()["error"]["details"]["reason"] == "ALLERGENS_UNKNOWN"
    set_profile(client, user, diet="veg")
    assert add(client, user).status_code == 201


def test_no_other_cart_route_skips_the_rules(client, user):
    add(client, user, "D1")
    set_profile(client, user, diet="jain", default_budget=500)
    r = client.patch("/api/cart/items/D1", headers=user, json={"quantity": 2})
    assert code(r) == "DIETARY_RESTRICTION"
    set_profile(client, user, diet="veg", default_budget=500)
    r = client.patch("/api/cart/items/D1", headers=user, json={"quantity": 5})
    assert code(r) == "BUDGET_EXCEEDED"
    assert client.get("/api/cart", headers=user).json()["items"][0]["quantity"] == 1


def post(client, user, **body):
    return client.post("/api/cart/items", headers=user, json=body)


def test_budget_for_one_order(client, user):
    set_profile(client, user, diet="veg", default_budget=200)
    assert code(add(client, user, "D1", 2)) == "BUDGET_EXCEEDED"
    r = post(client, user, dish_id="D1", quantity=2, budget=300)
    assert r.status_code == 201 and r.json()["budget"] == 300
    assert code(add(client, user, "D1")) == "BUDGET_EXCEEDED"  # 361.50, over the new budget
    client.delete("/api/cart", headers=user)
    assert client.get("/api/cart", headers=user).json()["budget"] == 200  # back to the profile
    assert post(client, user, dish_id="D1", budget=100_001).status_code == 422
    assert post(client, user, dish_id="D1", budget=0).status_code == 422


def test_cart_modes(client, user):
    post(client, user, dish_id="D1", quantity=3)
    assert post(client, user, dish_id="D1", quantity=2, mode="set").json()["total"] == 241
    assert code(post(client, user, dish_id="D2", quantity=0, mode="set")) == "CART_ITEM_NOT_FOUND"
    cart = post(client, user, dish_id="D2", quantity=1, mode="replace_cart").json()
    assert [i["dish_id"] for i in cart["items"]] == ["D2"]
    cart = post(client, user, dish_id="D2", quantity=2, mode="replace_cart").json()
    assert cart["total"] == 160
    assert post(client, user, dish_id="D2", quantity=0, mode="set").json()["restaurant_id"] is None


def test_a_refused_replacement_keeps_the_old_cart(client, user):
    set_profile(client, user, diet="veg", default_budget=130)
    post(client, user, dish_id="D1")
    assert code(post(client, user, dish_id="D1", quantity=2, mode="replace_cart")) == "BUDGET_EXCEEDED"
    assert client.get("/api/cart", headers=user).json()["items"][0]["quantity"] == 1


def test_dish_must_be_on_the_named_menu(client, user):
    assert code(post(client, user, dish_id="D1", restaurant_id="R3")) == "DISH_NOT_FOUND"
    assert code(post(client, user, dish_id="D1", restaurant_id="R9")) == "RESTAURANT_NOT_FOUND"
    assert post(client, user, dish_id="D1", restaurant_id="R1").status_code == 201
