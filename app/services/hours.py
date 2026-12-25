"""Is a restaurant open? One SQL expression, used by search, menus, carts and orders alike."""

from datetime import datetime

from sqlalchemy import ColumnElement, DateTime, Time, and_, cast, func, literal, or_, select
from sqlalchemy.orm import Session

from app.errors import ApiError
from app.models import OpeningHours, Restaurant


def is_open_at(now: datetime) -> ColumnElement[bool]:
    """True when the restaurant accepts orders and its local time is inside an opening window."""
    local = func.timezone(Restaurant.timezone, literal(now, DateTime(timezone=True)))
    clock = cast(local, Time)
    today = cast(func.extract("isodow", local), OpeningHours.day_of_week.type) - 1
    yesterday = (today + 6) % 7
    h = OpeningHours
    overnight = h.closes_at <= h.opens_at
    in_window = (
        select(h.id)
        .where(
            h.restaurant_id == Restaurant.id,
            or_(
                and_(h.day_of_week == today, h.opens_at <= clock, or_(clock < h.closes_at, overnight)),
                # Still inside a window that opened yesterday, e.g. 18:00 to 02:00.
                and_(h.day_of_week == yesterday, overnight, clock < h.closes_at),
            ),
        )
        .correlate(Restaurant)
        .exists()
    )
    return and_(Restaurant.accepting_orders, in_window)


def check_open(db: Session, restaurant: Restaurant, now: datetime) -> None:
    if db.scalar(select(is_open_at(now)).where(Restaurant.id == restaurant.id)):
        return
    raise ApiError(
        409, "RESTAURANT_CLOSED", f"{restaurant.name} is closed right now",
        {"restaurant_id": restaurant.id,
         "reason": "OUTSIDE_HOURS" if restaurant.accepting_orders else "NOT_ACCEPTING_ORDERS",
         "timezone": restaurant.timezone,
         "opening_hours": [
             {"day_of_week": h.day_of_week, "opens_at": h.opens_at, "closes_at": h.closes_at}
             for h in restaurant.opening_hours]},
    )
