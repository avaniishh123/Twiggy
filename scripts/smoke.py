"""End-of-day check against a running, seeded server: python -m scripts.smoke [base_url]

It creates one throwaway user and two orders (one delivered, one cancelled).
"""

import sys
import time
import uuid

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
HERE = {"lat": 12.9716, "lng": 77.5946}  # central Bengaluru


def main() -> None:
    api = httpx.Client(base_url=BASE, timeout=10)

    def call(method: str, path: str, expect: int, **kwargs) -> dict:
        r = api.request(method, path, **kwargs)
        body = r.json() if r.content else {}
        note = body.get("error", {}).get("code", "") if isinstance(body, dict) else ""
        print(f"{'ok  ' if r.status_code == expect else 'FAIL'} {method:6} {path} -> {r.status_code} {note}")
        if r.status_code != expect:
            sys.exit(f"expected {expect}, got: {r.text}")
        return body

    call("GET", "/health", 200)
    total = call("GET", "/api/restaurants", 200, params={"page_size": 100})["total"]
    assert total == 120, f"expected 120 restaurants, found {total}"

    login = {"email": f"smoke-{uuid.uuid4().hex[:10]}@example.com", "password": uuid.uuid4().hex}
    call("POST", "/api/auth/signup", 201, json=login | {"name": "Smoke Test"})
    token = call("POST", "/api/auth/login", 200, json=login)["access_token"]
    call("GET", "/api/me", 401)
    api.headers["Authorization"] = f"Bearer {token}"
    call("PATCH", "/api/me", 200, json={"address": "1 MG Road", "city": "Bengaluru", **HERE})
    call("PUT", "/api/me/diet-preferences", 200,
         json={"diet": "veg", "allergens": ["peanut"], "default_budget": 1000})

    # A restaurant that is switched off must refuse the order at any time of day.
    everything = [r for page in (1, 2) for r in call(
        "GET", "/api/restaurants", 200, params={"page": page, "page_size": 100})["items"]]
    closed = next(r for r in everything if not r["is_open"])
    dish = call("GET", f"/api/restaurants/{closed['id']}/dishes", 200)["items"][0]
    call("DELETE", "/api/me/diet-preferences", 204)  # so that only the closed door can refuse
    error = call("POST", "/api/cart/items", 409, json={"dish_id": dish["id"]})["error"]
    assert error["code"] == "RESTAURANT_CLOSED", error
    print(f"     {error['message']} ({error['details']['reason']})")
    call("PUT", "/api/me/diet-preferences", 200,
         json={"diet": "veg", "allergens": ["peanut"], "default_budget": 1000})

    wanted = {"diet": "veg", "exclude_allergens": "peanut", "max_price": 300, "min_spice": 3}
    found = call("GET", "/api/restaurants", 200, params={
        **wanted, **HERE, "city": "Bengaluru", "open_now": True, "sort": "eta"})["items"]
    if not found:
        sys.exit("Everything is closed at this hour (02:00 to 10:00 IST). Run this again later.")
    pick = found[0]
    print(f"     {pick['name']}: Rs {pick['min_price']}, ETA {pick['eta_minutes']} min")
    menu = call("GET", f"/api/restaurants/{pick['id']}/dishes", 200, params=wanted)["items"]
    for d in menu:
        assert d["food_type"] == "veg" and "peanut" not in d["allergens"] and d["price"] <= 300

    def order() -> str:
        call("POST", "/api/cart/items", 201, json={"dish_id": menu[0]["id"], "quantity": 2})
        seen = call("POST", "/api/orders/preview", 200)
        confirmation = {"confirmation_id": seen["confirmation_id"]}
        placed = call("POST", "/api/orders", 201, json=confirmation)
        call("POST", "/api/orders", 409, json=confirmation)  # works once
        assert placed["total"] == menu[0]["price"] * 2
        return placed["id"]

    first = order()
    call("POST", f"/api/orders/{first}/cancel", 200)
    second = order()
    print("     waiting for the simulator to deliver it ...")
    deadline = time.monotonic() + 240
    while (o := api.get(f"/api/orders/{second}").json())["status"] != "DELIVERED":
        if time.monotonic() > deadline:
            sys.exit(f"Not delivered in time, stuck at {o['status']}. Is SIMULATOR_ENABLED=true?")
        time.sleep(1)
    print("     " + " -> ".join(h["to_status"] for h in o["history"]))
    print("SMOKE TEST PASSED")


if __name__ == "__main__":
    main()
