from datetime import timedelta

import pytest

HERE = {"lat": 12.97, "lng": 77.59}


def search(client, **params):
    r = client.get("/api/restaurants", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def ids(client, **params):
    return [i["id"] for i in search(client, **params)["items"]]


@pytest.mark.parametrize("params, expected", [
    ({}, ["R1", "R3", "R2"]),  # rating, best first
    ({"city": "bengaluru"}, ["R1", "R2"]),
    ({"cuisine": "Italian"}, ["R3"]),
    ({"cuisine": ["italian", "mughlai"]}, ["R3", "R2"]),
    ({"cuisine": "south indian"}, ["R1"]),
    ({"min_rating": 4.0}, ["R1", "R3"]),
    ({"diet": "veg"}, ["R1", "R3"]),
    ({"diet": "jain"}, ["R1"]),
    ({"diet": "nonveg"}, ["R1", "R3", "R2"]),
    ({"max_price": 100}, ["R1"]),
    ({"min_price": 300}, ["R2"]),
    ({"min_spice": 4}, ["R2"]),
    ({"open_now": True}, ["R1", "R3"]),
    ({"q": "dosa"}, ["R1"]),
    ({"q": "grill"}, ["R2"]),
    ({"q": "mughlai"}, ["R2"]),
    ({"q": "%"}, ["R3"]),  # a wildcard typed by a user is only a character
    ({"q": "lassi"}, []),  # the only match is not available
    ({"sort": "price"}, ["R1", "R3", "R2"]),
    ({"sort": "name"}, ["R3", "R1", "R2"]),
    ({"sort": "distance", **HERE}, ["R1", "R2", "R3"]),
])
def test_filters_and_sorting(client, params, expected):
    assert ids(client, **params) == expected


def test_filters_must_match_the_same_dish(client):
    # R1 has a Jain dish and has dishes without peanut, but no Jain dish without peanut.
    assert ids(client, diet="jain", exclude_allergens="peanut") == []


def test_eta_is_prep_plus_travel(client):
    items = {i["id"]: i for i in search(client, **HERE)["items"]}
    assert items["R1"]["eta_minutes"] == 10 and items["R1"]["distance_km"] == 0
    # 11.12 km * 1.3 / 20 km/h = 43.4 min, plus 25 min prep
    assert items["R2"]["distance_km"] == pytest.approx(11.12, abs=0.01)
    assert items["R2"]["eta_minutes"] == 69
    assert ids(client, max_eta=68, **HERE) == ["R1"]
    assert ids(client, max_eta=69, **HERE) == ["R1", "R2"]
    # The fastest dish is spice 2, so asking for milder food changes the ETA.
    assert search(client, max_spice=1, **HERE)["items"][0]["eta_minutes"] == 15


def test_pagination(client):
    page = search(client, page=2, page_size=2)
    assert [i["id"] for i in page["items"]] == ["R2"]
    assert (page["total"], page["page"], page["page_size"]) == (3, 2, 2)


@pytest.mark.parametrize("params", [
    {"min_price": 200, "max_price": 100}, {"max_eta": 30}, {"sort": "eta"}, {"lat": 12},
    {"page_size": 101}, {"cusine": "typo"}, {"diet": "vegan"},
    {"exclude_allergens": "fish"},  # not in our data, so "no fish" cannot be promised
])
def test_bad_filters(client, params):
    assert client.get("/api/restaurants", params=params).status_code == 422


@pytest.mark.parametrize("hours_after_monday_noon, is_open", [
    (0, False), (5.99, False), (6, True), (13, True), (14, False),
    (30, False),  # Tuesday 18:00: it opens on Mondays only
    (24 * 6 + 13, False),  # Sunday into Monday 01:00
])
def test_overnight_hours(client, clock, hours_after_monday_noon, is_open):
    clock.now += timedelta(hours=hours_after_monday_noon)
    assert client.get("/api/restaurants/R2").json()["is_open"] is is_open


def test_menu(client):
    r = client.get("/api/restaurants/R1/dishes").json()
    assert [d["id"] for d in r["items"]] == ["D3", "D1", "D2"]
    assert r["categories"] == [{"name": "Mains", "dish_count": 3}]
    assert r["items"][1]["price"] == 120.5
    r = client.get("/api/restaurants/R1/dishes",
                   params={"include_unavailable": True, "category": "drinks"}).json()
    assert [d["id"] for d in r["items"]] == ["D4"] and len(r["categories"]) == 2
    r = client.get("/api/restaurants/R1/dishes",
                   params={"diet": "eggetarian", "exclude_allergens": "peanut", "sort": "price"})
    assert [d["id"] for d in r.json()["items"]] == ["D1", "D3"]


def test_detail_and_missing(client):
    assert len(client.get("/api/restaurants/R1").json()["opening_hours"]) == 7
    assert client.get("/api/dishes/D2").json()["allergens"] == ["peanut"]
    for path in ("restaurants/X", "restaurants/X/dishes", "dishes/X"):
        assert client.get(f"/api/{path}").status_code == 404


def test_top_dishes_match_the_filters_and_count_sizes_once(client):
    for r in client.get("/api/restaurants", params={"diet": "veg", "page_size": 100}).json()["items"]:
        menu = client.get(f"/api/restaurants/{r['id']}/dishes", params={"diet": "veg", "page_size": 100}).json()["items"]
        assert 1 <= len(r["top_dishes"]) == len(set(r["top_dishes"])) <= 3
        assert all(any(d["name"].startswith(name) for d in menu) for name in r["top_dishes"])
