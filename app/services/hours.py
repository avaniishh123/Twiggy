"""Is a restaurant open? One SQL expression, used by search, menus and orders alike."""

from datetime import datetime

from sqlalchemy import ColumnElement, DateTime, Time, and_, cast, func, literal, or_, select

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
