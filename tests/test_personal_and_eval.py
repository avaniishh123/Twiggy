from datetime import timedelta

import pytest
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import Dish, Restaurant, User
from tests.test_cart_orders import add, code

EXAMPLE = {"diet": "veg", "allergens": ["peanuts"], "city": "Hyderabad", "budget": 500}


@pytest.fixture
def make(client):
    def new(**profile):
        r = client.post("/api/eval/token", json={"diet": "nonveg", "city": "Bengaluru"} | profile)
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['token']}"}
    return new


def search(client, user, **params):
    r = client.get("/api/me/restaurants", headers=user, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def dish_ids(client, user, **params):
    return {d["id"] for r in search(client, user, **params)["items"] for d in r["dishes"]}


# ---------- evaluation token ----------
def test_token_has_exactly_the_agreed_shape(client):
    r = client.post("/api/eval/token", json=EXAMPLE)
    assert r.status_code == 200 and list(r.json()) == ["token"]
    me = client.get("/api/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).json()
    assert me["diet_preference"] == {"diet": "veg", "allergens": ["peanut"], "default_budget": 500}
    assert me["city"] == "Hyderabad" and me["address"]


def test_every_token_is_a_new_user(client, make):
    a, b = make(), make()
    add(client, a, "D1")
    assert client.get("/api/cart", headers=b).json()["items"] == []
    with SessionLocal() as db:
        assert len(db.scalars(select(User)).all()) == 2


@pytest.mark.parametrize("change", [
    {"diet": "vegan"}, {"diet": None}, {"allergens": ["fish"]}, {"allergens": "peanut"},
    {"city": "Paris"}, {"city": ""}, {"budget": 0}, {"budget": -5}, {"budget": "lots"},
    {"budget": 100_001}, {"allergies": ["peanut"]},
])
def test_bad_profiles_are_refused(client, change):
    r = client.post("/api/eval/token", json=EXAMPLE | change)
    assert (r.status_code, code(r)) == (422, "VALIDATION_ERROR")


def test_can_be_turned_off(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "eval_token_enabled", False)
    assert code(client.post("/api/eval/token", json=EXAMPLE)) == "EVAL_DISABLED"


# ---------- search ----------
def test_needs_a_signed_in_user(client):
    assert client.get("/api/me/restaurants").status_code == 401
    assert client.get("/api/me/restaurants/R1/menu").status_code == 401


def test_profile_always_applies(client, make):
    assert dish_ids(client, make()) == {"D1", "D2", "D3"}  # D4 is unavailable, R2 is closed
    assert dish_ids(client, make(diet="veg")) == {"D1", "D2"}
    assert dish_ids(client, make(diet="veg", allergens=["peanut"])) == {"D1"}
    assert dish_ids(client, make(diet="jain")) == {"D2"}
    assert dish_ids(client, make(diet="jain", allergens=["peanut"])) == set()
    assert dish_ids(client, make(diet="eggetarian")) == {"D1", "D2", "D3"}
    assert dish_ids(client, make(budget=100)) == {"D2"}


def test_a_request_can_narrow_the_diet_but_not_widen_it(client, make):
    assert dish_ids(client, make(), diet="jain") == {"D2"}
    assert dish_ids(client, make(diet="veg"), diet="nonveg") == {"D1", "D2"}
    assert dish_ids(client, make(diet="jain"), diet="veg") == {"D2"}


def test_filters(client, make, clock):
    user = make(budget=100)
    assert dish_ids(client, user, max_budget=125) == {"D1", "D2"}
    assert dish_ids(client, user, max_budget=500, spice="medium") == {"D1"}
    assert dish_ids(client, user, max_budget=500, q="egg") == {"D3"}
    assert dish_ids(client, user, cuisine="south") == {"D2"}
    assert search(client, user, min_rating=4.6)["total"] == 0
    assert dish_ids(client, user, max_budget=500, location="Andheri, Bombay") == {"D6"}
    assert dish_ids(client, user, max_budget=500, spice="spicy") == set()
    clock.now += timedelta(hours=7)
    assert dish_ids(client, user, max_budget=500, spice="spicy") == {"D5"}


def test_time_limit_applies_to_each_dish(client, make):
    # R1 is under a kilometre from the city centre: D1 takes 10 minutes to cook, D2 and D3 take 15.
    result = search(client, make(), max_eta=14)
    found = result["items"][0]["dishes"]
    assert [d["id"] for d in found] == ["D1"] and found[0]["eta_minutes"] <= 14
    assert result["applied"]["eta_measured_from"] == "city_centre"


def test_location_errors(client, make, user):
    r = client.get("/api/me/restaurants", headers=make(), params={"location": "Paris"})
    assert (r.status_code, code(r)) == (422, "UNSUPPORTED_LOCATION")
    r = client.get("/api/me/restaurants", headers=user)  # signed up without a city
    assert (r.status_code, code(r)) == (422, "LOCATION_REQUIRED")


# ---------- menu ----------
def test_menu_hides_what_the_user_cannot_eat(client, make):
    menu = client.get("/api/me/restaurants/R1/menu", headers=make(diet="veg", allergens=["peanut"]))
    assert [d["id"] for d in menu.json()["items"]] == ["D1"]
    assert menu.json()["hidden_dishes"] == 2 and menu.json()["is_open"] is True
    r = client.get("/api/me/restaurants/R9/menu", headers=make())
    assert (r.status_code, code(r)) == (404, "RESTAURANT_NOT_FOUND")


def test_unknown_allergens_are_hidden_from_people_with_allergies(client, make):
    with SessionLocal.begin() as db:
        db.get(Dish, "D1").allergens = None
    assert dish_ids(client, make(diet="veg", allergens=["soy"])) == {"D2"}
    assert dish_ids(client, make(diet="veg")) == {"D1", "D2"}


def test_a_switched_off_restaurant_is_not_found(client, make):
    with SessionLocal.begin() as db:
        db.get(Restaurant, "R1").accepting_orders = False
    assert search(client, make())["total"] == 0
