"""Every city a user can choose, and the few where restaurants deliver.

data/cities.json has all state and union territory capitals and the larger cities, each with a centre
that is used when we have no exact address. `served` marks the cities the dataset has restaurants in.
"""

import json
import math
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class City:
    name: str
    state: str
    lat: float
    lng: float
    aliases: tuple[str, ...]
    served: bool


CITIES: dict[str, City] = {
    row["name"]: City(**row | {"aliases": tuple(row["aliases"])})
    for row in json.loads(
        (Path(__file__).parent.parent / "data" / "cities.json").read_text(encoding="utf-8")
    )
}
# The cities with restaurants. Everything that searches or orders uses only these.
CITY_CENTRES: dict[str, tuple[float, float]] = {
    c.name: (c.lat, c.lng) for c in sorted(CITIES.values(), key=lambda c: c.name) if c.served
}


def _plain(text: str) -> str:
    return " ".join("".join(c if c.isalpha() else " " for c in text.lower()).split())


_NAMES = {_plain(n): c.name for c in CITIES.values() for n in (c.name, *c.aliases)}


def _named_in(text: str, served_only: bool) -> set[str]:
    words = f" {_plain(text)} "
    return {
        city for name, city in _NAMES.items()
        if f" {name} " in words and (CITIES[city].served or not served_only)
    }


def find_city(text: str) -> str | None:
    """The served city named in the text, so "Koramangala, Bangalore" gives "Bengaluru"."""
    if exact := _NAMES.get(_plain(text)):
        return exact if CITIES[exact].served else None  # "Navi Mumbai" is not "Mumbai"
    found = _named_in(text, served_only=True)
    return found.pop() if len(found) == 1 else None


def locate_city(text: str) -> City | None:
    """Any city we know, with or without restaurants."""
    if exact := _NAMES.get(_plain(text)):
        return CITIES[exact]
    if served := find_city(text):
        return CITIES[served]
    found = _named_in(text, served_only=False)
    return CITIES[found.pop()] if len(found) == 1 else None


def nearest_served(city: City, count: int = 3) -> list[str]:
    """Flat-earth distance is exact enough to sort cities by."""
    def distance(name: str) -> float:
        lat, lng = CITY_CENTRES[name]
        east = (lng - city.lng) * math.cos(math.radians(city.lat))
        return math.hypot(lat - city.lat, east)
    return sorted(CITY_CENTRES, key=distance)[:count]
