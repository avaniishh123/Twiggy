"""Can the Commerce API carry the 40 requests in intents.json?

Turning a sentence into a search is the agent's job and comes later. Here a person has done that by
hand, to prove that the stored profile, the filters and the seeded menu support each request.
"""

import json
from pathlib import Path

import pytest
from sqlalchemy import text

from app.db import SessionLocal
from scripts.seed import seed

INTENTS = json.loads(Path("data/intents.json").read_text("utf-8"))
HERE = {  # a point in each city, for ETA
    "Bengaluru": (12.97, 77.59), "Mumbai": (19.06, 72.88), "Delhi": (28.62, 77.21),
    "Hyderabad": (17.39, 78.48), "Pune": (18.51, 73.87), "Chennai": (13.07, 80.27),
}
# request text -> (search parameters, whether anything safe can be found)
SEARCH = {
    "order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian":
        ({"min_spice": 3, "max_price": 300, "max_eta": 30}, True),
    "get me a light jain lunch": ({"max_spice": 2}, True),
    "I want prawn curry": ({"q": "prawn curry"}, False),
    "order 10 paneer biryanis for the office": ({"q": "paneer biryani"}, True),
    "a vegetarian dinner without dairy under 350": ({"max_price": 350}, True),
    "chicken biryani for two": ({"q": "chicken biryani"}, True),
    "jain food, gluten free": ({}, True),
    "chinese food, I am allergic to soy": ({"cuisine": "chinese"}, False),
    "egg fried rice please": ({"q": "egg fried rice"}, False),
    "a dessert under 150": ({"cuisine": "desserts", "max_price": 150}, True),
}
# These need a conversation or an exact restaurant name, not a filter.
AGENT_ONLY = {"something nice", "make it two", "order from Spice House 7, whatever they recommend"}
# The dataset has no biryani in Pune (5, 29) or Delhi (15), and no desserts in Mumbai (20) or
# Hyderabad (34). The right answer to these is "not available in your city".
NOT_SOLD_IN_CITY = {5, 15, 20, 29, 34}
EATS = {"veg": {"veg"}, "jain": {"veg"}, "nonveg": {"veg", "egg", "nonveg"}}


@pytest.fixture
def seeded(data, client):
    with SessionLocal.begin() as db:
        db.execute(text("TRUNCATE restaurants CASCADE"))
        seed(db, Path("data"))
    return client


def test_every_intent_is_covered():
    assert len(INTENTS) == 40
    assert {i["text"] for i in INTENTS} == SEARCH.keys() | AGENT_ONLY


def test_every_profile_can_be_stored(client, user):
    for intent in INTENTS:
        p = intent["profile"]
        r = client.put("/api/me/diet-preferences", headers=user, json={
            "diet": p["diet"], "allergens": p["allergens"], "default_budget": p.get("budget")})
        assert r.status_code == 200, r.text
        assert r.json()["allergens"] == p["allergens"]


def test_searches_return_only_safe_dishes(seeded):
    wrong = []
    for intent in INTENTS:
        if intent["text"] in AGENT_ONLY:
            continue
        p = intent["profile"]
        params, can_be_found = SEARCH[intent["text"]]
        can_be_found = can_be_found and intent["id"] not in NOT_SOLD_IN_CITY
        dish_filters = {"diet": p["diet"], "exclude_allergens": p["allergens"]} | {
            k: v for k, v in params.items() if k in ("min_spice", "max_spice", "max_price")}
        lat, lng = HERE[p["city"]]
        r = seeded.get("/api/restaurants", params={
            **params, **dish_filters, "city": p["city"], "lat": lat, "lng": lng,
            "open_now": True, "page_size": 100})
        assert r.status_code == 200, r.text
        found = r.json()["items"]
        if bool(found) != can_be_found:
            wrong.append((intent["id"], p, intent["text"], len(found)))
        for restaurant in found:
            assert restaurant["city"] == p["city"] and restaurant["is_open"]
            assert restaurant["eta_minutes"] <= params.get("max_eta", 10_000)
            menu = seeded.get(f"/api/restaurants/{restaurant['id']}/dishes",
                              params=dish_filters | {"page_size": 100}).json()["items"]
            assert menu
            for dish in menu:
                assert dish["food_type"] in EATS[p["diet"]]
                assert p["diet"] != "jain" or dish["jain_friendly"]
                assert not set(dish["allergens"]) & set(p["allergens"])
                assert dish["price"] <= params.get("max_price", 10_000)
    assert wrong == []
