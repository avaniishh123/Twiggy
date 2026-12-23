from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import User

SIGNUP = {"email": "Asha@Example.com", "password": "correct horse", "name": "Asha"}


def code(r):
    return r.json()["error"]["code"]


def test_signup_then_login_ignores_email_case(client):
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 201
    r = client.post("/api/auth/login",
                    json={"email": "ASHA@example.com", "password": "correct horse"})
    me = client.get("/api/me", headers={"Authorization": f"Bearer {r.json()['access_token']}"})
    assert me.json()["email"] == "asha@example.com"
    assert "password" not in me.text


def test_password_is_stored_as_argon2_hash(client):
    client.post("/api/auth/signup", json=SIGNUP)
    with SessionLocal() as db:
        assert db.scalar(select(User)).password_hash.startswith("$argon2id$")


def test_duplicate_email(client):
    client.post("/api/auth/signup", json=SIGNUP)
    r = client.post("/api/auth/signup", json=SIGNUP | {"email": "asha@example.com"})
    assert (r.status_code, code(r)) == (409, "EMAIL_TAKEN")


def test_wrong_password_and_unknown_email_look_the_same(client):
    client.post("/api/auth/signup", json=SIGNUP)
    wrong = client.post("/api/auth/login", json={"email": SIGNUP["email"], "password": "nope"})
    unknown = client.post("/api/auth/login", json={"email": "x@example.com", "password": "nope"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


@pytest.mark.parametrize("change", [
    {"email": "nope"}, {"password": "short"}, {"name": "  "}, {"is_admin": True},
])
def test_bad_signup_never_echoes_password(client, change):
    r = client.post("/api/auth/signup", json=SIGNUP | change)
    assert (r.status_code, code(r)) == (422, "VALIDATION_ERROR")
    assert "correct horse" not in r.text


def test_bad_tokens_are_refused(client, user):
    uid = client.get("/api/me", headers=user).json()["id"]
    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    future = past + timedelta(hours=1)
    secret = get_settings().jwt_secret
    bad = [
        "garbage",
        jwt.encode({"sub": uid, "exp": past}, secret, "HS256"),
        jwt.encode({"sub": uid, "exp": future}, "another-secret-" + "y" * 32, "HS256"),
        jwt.encode({"sub": uid}, secret, "HS256"),
        jwt.encode({"sub": uid, "exp": future}, None, "none"),
    ]
    for token in bad:
        r = client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
        assert (r.status_code, code(r)) == (401, "UNAUTHENTICATED")
    assert client.get("/api/me").status_code == 401


def test_profile_patch_changes_only_sent_fields(client, user):
    r = client.patch("/api/me", headers=user, json={"city": "Pune"})
    assert r.json()["city"] == "Pune" and r.json()["address"] == "1 MG Road"
    assert client.patch("/api/me", headers=user, json={"lat": 1}).status_code == 422
    assert client.patch("/api/me", headers=user, json={"name": None}).status_code == 422


def test_diet_preferences_crud(client, user):
    url = "/api/me/diet-preferences"
    assert client.get(url, headers=user).status_code == 404
    body = {"diet": "jain", "allergens": ["Peanut", "peanut ", "dairy"], "default_budget": 500}
    r = client.put(url, headers=user, json=body)
    assert r.json() == {"diet": "jain", "allergens": ["dairy", "peanut"], "default_budget": 500}
    r = client.put(url, headers=user, json={"diet": "veg"})
    assert r.json() == {"diet": "veg", "allergens": [], "default_budget": None}
    assert client.get("/api/me", headers=user).json()["diet_preference"]["diet"] == "veg"
    assert client.put(url, headers=user, json={"diet": "vegan"}).status_code == 422
    assert client.put(url, headers=user, json={"diet": "veg", "allergens": ["fish"]}).status_code == 422
    assert client.delete(url, headers=user).status_code == 204
    assert client.get(url, headers=user).status_code == 404
