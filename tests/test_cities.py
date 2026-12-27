from app.cities import CITIES, CITY_CENTRES, find_city, locate_city, nearest_served

CAPITALS = """Amaravati Itanagar Dispur Patna Raipur Panaji Gandhinagar Chandigarh Shimla Ranchi Bengaluru
Thiruvananthapuram Bhopal Mumbai Imphal Shillong Aizawl Kohima Bhubaneswar Jaipur Gangtok Chennai
Hyderabad Agartala Lucknow Dehradun Kolkata Delhi Srinagar Jammu Leh Kavaratti Puducherry Daman""".split()


def test_every_capital_can_be_chosen(client):
    cities = client.get("/api/cities").json()
    names = [c["name"] for c in cities]
    assert set(CAPITALS) <= set(names) and "Sri Vijaya Puram" in names
    assert len({c["state"] for c in cities}) == 36  # 28 states and 8 union territories
    assert len(names) == len(set(names)) > 250
    assert [c["name"] for c in cities if c["served"]] == list(CITY_CENTRES)
    assert all(6 < c["lat"] < 38 and 68 < c["lng"] < 98 for c in cities)


def test_names_are_understood():
    assert find_city("Koramangala, Bangalore") == "Bengaluru"
    assert find_city("Jaipur") is None and find_city("Navi Mumbai") is None
    assert locate_city("gurgaon").name == "Gurugram"
    assert locate_city("Port Blair").name == "Sri Vijaya Puram"
    assert locate_city("Paris") is None
    assert nearest_served(CITIES["Jaipur"])[0] == "Delhi"
    assert nearest_served(CITIES["Mysuru"])[0] == "Bengaluru"


def test_a_city_without_restaurants_says_so_and_names_the_nearest(client, user):
    client.patch("/api/me", headers=user, json={"city": "Jaipur", "lat": None, "lng": None})
    r = client.get("/api/me/restaurants", headers=user)
    error = r.json()["error"]
    assert (r.status_code, error["code"]) == (422, "UNSUPPORTED_LOCATION")
    assert error["details"]["city"] == "Jaipur" and error["details"]["nearest"][0] == "Delhi"
    # Another city can still be searched, and its cart carries a warning.
    assert client.get("/api/me/restaurants?location=Bangalore", headers=user).json()["total"] == 1
    cart = client.post("/api/cart/items", headers=user, json={"dish_id": "D1"}).json()
    assert "Jaipur" in cart["warnings"][0] and cart["eta_minutes"] > 1000


def test_usuals_come_from_the_users_own_orders(client, user, new_user):
    def order(dish_id, quantity):
        client.post("/api/cart/items", headers=user, json={"dish_id": dish_id, "quantity": quantity})
        preview = client.post("/api/orders/preview", headers=user).json()
        body = {"confirmation_id": preview["confirmation_id"]}
        return client.post("/api/orders", headers=user, json=body).json()["id"]

    assert client.get("/api/me/usuals", headers=user).json() == []
    order("D1", 2), order("D1", 2), order("D3", 1)
    cancelled = order("D2", 1)
    client.post(f"/api/orders/{cancelled}/cancel", headers=user)
    usuals = client.get("/api/me/usuals", headers=user).json()
    assert [(u["dish_id"], u["times_ordered"], u["usual_quantity"]) for u in usuals] == [
        ("D1", 2, 2), ("D3", 1, 1)]
    # A new allergy takes the dish out at once.
    client.put("/api/me/diet-preferences", headers=user, json={"diet": "nonveg", "allergens": ["egg"]})
    assert [u["dish_id"] for u in client.get("/api/me/usuals", headers=user).json()] == ["D1"]
    other = new_user("other@example.com")
    assert client.get("/api/me/usuals", headers=other).json() == []
