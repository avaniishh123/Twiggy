import uuid


def create(client, user, title="Dinner"):
    r = client.post("/api/conversations", headers=user, json={"title": title})
    assert r.status_code == 201, r.text
    return r.json()


def save(client, user, conversation, **changes):
    body = {"version": conversation["version"], "title": conversation["title"],
            "messages": [{"role": "user", "text": "hi"}], "transcript": [{"role": "user"}]}
    return client.put(f"/api/conversations/{conversation['id']}", headers=user, json=body | changes)


def test_create_save_and_read_back(client, user):
    c = create(client, user)
    assert c["messages"] == c["transcript"] == [] and c["version"] == 1
    saved = save(client, user, c, title="Lunch")
    assert saved.status_code == 200 and saved.json()["version"] == 2
    got = client.get(f"/api/conversations/{c['id']}", headers=user).json()
    assert (got["title"], got["messages"]) == ("Lunch", [{"role": "user", "text": "hi"}])


def test_a_stale_save_is_refused(client, user):
    c = create(client, user)
    assert save(client, user, c).status_code == 200
    r = save(client, user, c, title="Old tab")
    assert r.status_code == 409 and r.json()["error"]["code"] == "CONVERSATION_CHANGED"
    assert client.get(f"/api/conversations/{c['id']}", headers=user).json()["title"] == "Dinner"


def test_the_list_is_newest_first_and_leaves_out_the_text(client, user):
    first, second = create(client, user, "One"), create(client, user, "Two")
    save(client, user, first)
    page = client.get("/api/conversations", headers=user).json()
    assert page["total"] == 2
    assert [i["id"] for i in page["items"]] == [first["id"], second["id"]]
    assert "messages" not in page["items"][0] and "transcript" not in page["items"][0]


def test_another_user_cannot_see_change_or_delete_it(client, new_user):
    mine, other = new_user("a@example.com"), new_user("b@example.com")
    c = create(client, mine)
    url = f"/api/conversations/{c['id']}"
    replies = [client.get(url, headers=other), save(client, other, c),
               client.delete(url, headers=other),
               client.get(f"/api/conversations/{uuid.uuid4()}", headers=other)]
    assert [r.status_code for r in replies] == [404] * 4
    assert client.get("/api/conversations", headers=other).json()["total"] == 0
    assert client.get(url, headers=mine).status_code == 200


def test_delete_and_sign_in_required(client, user):
    c = create(client, user)
    assert client.get("/api/conversations").status_code == 401
    assert client.delete(f"/api/conversations/{c['id']}", headers=user).status_code == 204
    assert client.get(f"/api/conversations/{c['id']}", headers=user).status_code == 404
