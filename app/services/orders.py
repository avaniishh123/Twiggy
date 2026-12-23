import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import ApiError, not_found
from app.models import (
    Cart, OpeningHours, Order, OrderItem, OrderStatus, OrderStatusHistory, Restaurant, User,
)
from app.services.eta import distance_km, eta_minutes
from app.services.hours import is_open_at

S = OrderStatus
TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    S.PLACED: {S.ACCEPTED, S.CANCELLED},
    S.ACCEPTED: {S.PREPARING, S.CANCELLED},
    S.PREPARING: {S.OUT_FOR_DELIVERY},  # food is being cooked: too late to cancel
    S.OUT_FOR_DELIVERY: {S.DELIVERED},
    S.DELIVERED: set(),
    S.CANCELLED: set(),
}
NEXT_STEP = {
    S.PLACED: S.ACCEPTED,
    S.ACCEPTED: S.PREPARING,
    S.PREPARING: S.OUT_FOR_DELIVERY,
    S.OUT_FOR_DELIVERY: S.DELIVERED,
}


def change_status(order: Order, new: OrderStatus, by: str, now: datetime) -> None:
    """The only place an order's status changes. The caller holds the row lock."""
    if new not in TRANSITIONS[order.status]:
        raise ApiError(
            409, "INVALID_TRANSITION", f"Order is {order.status.value}, cannot become {new.value}",
            {"from": order.status.value, "to": new.value,
             "allowed": sorted(s.value for s in TRANSITIONS[order.status])},
        )
    order.history.append(
        OrderStatusHistory(from_status=order.status, to_status=new, changed_by=by, changed_at=now)
    )
    order.status = new
    order.status_updated_at = now


def get_order(db: Session, user: User, order_id: uuid.UUID, lock: bool = False) -> Order:
    # Filtering by user means someone else's order looks exactly like a missing one.
    query = select(Order).where(Order.id == order_id, Order.user_id == user.id)
    order = db.scalar(query.with_for_update() if lock else query)
    if order is None:
        raise not_found("Order")
    return order


def place_order(db: Session, user: User, now: datetime) -> Order:
    # The lock makes a double click safe: the second request waits, then finds an empty cart.
    cart = db.scalar(select(Cart).where(Cart.user_id == user.id).with_for_update())
    if cart is None or not cart.items:
        raise ApiError(409, "CART_EMPTY", "Your cart is empty")
    if not user.address:
        raise ApiError(409, "ADDRESS_REQUIRED", "Add a delivery address to your profile first")

    restaurant = cart.restaurant
    if not db.scalar(select(is_open_at(now)).where(Restaurant.id == restaurant.id)):
        hours = db.scalars(
            select(OpeningHours).where(OpeningHours.restaurant_id == restaurant.id)
            .order_by(OpeningHours.day_of_week, OpeningHours.opens_at)
        )
        raise ApiError(
            409, "RESTAURANT_CLOSED", f"{restaurant.name} is closed right now",
            {"restaurant_id": restaurant.id,
             "reason": "OUTSIDE_HOURS" if restaurant.accepting_orders else "NOT_ACCEPTING_ORDERS",
             "timezone": restaurant.timezone,
             "opening_hours": [
                 {"day_of_week": h.day_of_week, "opens_at": h.opens_at, "closes_at": h.closes_at}
                 for h in hours]},
        )
    gone = [i.dish_id for i in cart.items if not i.dish.is_available]
    if gone:
        raise ApiError(409, "DISH_UNAVAILABLE", "Some dishes are not available", {"dish_ids": gone})

    eta = None
    if user.lat is not None and user.lng is not None:
        prep = max(i.dish.prep_minutes for i in cart.items)
        eta = db.scalar(
            select(eta_minutes(prep, distance_km(user.lat, user.lng)))
            .where(Restaurant.id == restaurant.id)
        )
    order = Order(
        user_id=user.id, restaurant_id=restaurant.id, status=S.PLACED,
        total=sum(i.dish.price * i.quantity for i in cart.items),
        delivery_address=user.address, eta_minutes=eta, placed_at=now, status_updated_at=now,
        items=[
            OrderItem(dish_id=i.dish_id, dish_name=i.dish.name, unit_price=i.dish.price,
                      quantity=i.quantity)
            for i in cart.items
        ],
        history=[
            OrderStatusHistory(from_status=None, to_status=S.PLACED, changed_by="user",
                               changed_at=now)
        ],
    )
    db.add(order)
    cart.items.clear()
    cart.restaurant_id = None
    db.commit()  # order, history and emptied cart are saved together or not at all
    return order
