"""ETA = prep time + travel time, where travel = distance * road factor / speed."""

from sqlalchemy import ColumnElement, Integer, cast, func

from app.cities import CITY_CENTRES, find_city
from app.config import get_settings
from app.models import Restaurant, User


def delivery_point(user: User) -> tuple[float, float, str] | None:
    """Latitude, longitude and where they came from. None when we know neither point nor city."""
    if user.lat is not None and user.lng is not None:
        return user.lat, user.lng, "saved_address"
    city = find_city(user.city) if user.city else None
    return (*CITY_CENTRES[city], "city_centre") if city else None


def distance_km(lat: float, lng: float) -> ColumnElement[float]:
    """Haversine (straight line) distance from a point to the restaurant."""
    d_lat = func.radians(Restaurant.lat - lat)
    d_lng = func.radians(Restaurant.lng - lng)
    a = func.power(func.sin(d_lat / 2), 2) + func.cos(func.radians(lat)) * func.cos(
        func.radians(Restaurant.lat)
    ) * func.power(func.sin(d_lng / 2), 2)
    return 2 * 6371 * func.asin(func.least(1, func.sqrt(a)))


def eta_minutes(prep: ColumnElement[int], distance: ColumnElement[float]) -> ColumnElement[int]:
    s = get_settings()
    return cast(func.ceil(prep + distance * (s.road_factor * 60 / s.avg_speed_kmph)), Integer)
