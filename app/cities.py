"""The six cities Twiggy serves, each with a centre used when we have no exact address."""

CITY_CENTRES: dict[str, tuple[float, float]] = {
    "Bengaluru": (12.9716, 77.5946),
    "Chennai": (13.0827, 80.2707),
    "Delhi": (28.6139, 77.2090),
    "Hyderabad": (17.3850, 78.4867),
    "Mumbai": (19.0760, 72.8777),
    "Pune": (18.5204, 73.8567),
}
_NAMES = {name.lower(): name for name in CITY_CENTRES} | {
    "bangalore": "Bengaluru", "madras": "Chennai", "new delhi": "Delhi", "bombay": "Mumbai",
}


def find_city(text: str) -> str | None:
    """The served city named in the text, so "Koramangala, Bangalore" gives "Bengaluru"."""
    words = f" {' '.join(''.join(c if c.isalpha() else ' ' for c in text.lower()).split())} "
    found = {city for name, city in _NAMES.items() if f" {name} " in words}
    return found.pop() if len(found) == 1 else None
