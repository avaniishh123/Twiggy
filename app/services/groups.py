"""Ordering with friends. Nothing here places an order.

Friends fill a list. Every dish must fit the rules of the person who picks it and of the host, who
orders it. At the end the list goes into the host's cart through the same checks as any other dish,
and from there on it is an ordinary order: preview, confirmation, second yes above the limit.
"""

import secrets
from collections import Counter
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.errors import ApiError, not_found
from app.models import Cart, Dish, GroupOrder, GroupPick, Order, Restaurant, User
from app.services.cart import MAX_QUANTITY, empty, lock_cart, put_dish
from app.services.guardrails import Restrictions
from app.services.pricing import quote

OPEN_FOR = timedelta(hours=12)
MAX_PEOPLE = 20


def find_group(db: Session, code: str, lock: bool = False) -> GroupOrder:
    query = select(GroupOrder).where(GroupOrder.code == code)
    if lock:  # everything that changes a group waits for the change before it
        query = query.with_for_update().execution_options(populate_existing=True)
    group = db.scalar(query)
    if group is None:
        raise not_found("Group order")
    return group


def status_of(group: GroupOrder, now: datetime) -> str:
    if group.closed_at:
        return "CLOSED"
    return "OPEN" if now < group.expires_at else "EXPIRED"


def order_of(db: Session, group: GroupOrder) -> Order | None:
    """The host's first order from this restaurant after closing the list."""
    if group.closed_at is None:
        return None
    return db.scalar(
        select(Order).where(
            Order.user_id == group.host_id, Order.restaurant_id == group.restaurant_id,
            Order.placed_at >= group.closed_at, Order.placed_at < group.closed_at + OPEN_FOR,
        ).order_by(Order.placed_at).limit(1)
    )


def total_of(group: GroupOrder) -> Decimal:
    return quote(sum((p.dish.price * p.quantity for p in group.picks), Decimal(0))).total


def _require_open(group: GroupOrder, now: datetime) -> None:
    if status_of(group, now) != "OPEN":
        raise ApiError(409, "GROUP_CLOSED", "This group order is closed, so the list can't change any more")


def _require_host(group: GroupOrder, user: User) -> None:
    if group.host_id != user.id:
        raise ApiError(403, "NOT_THE_HOST", "Only the person who started this group order can do that")


def start_group(db: Session, user: User, now: datetime, restaurant_id: str) -> GroupOrder:
    """Gives back the open group of this host and restaurant, so a second press loses nothing."""
    if db.get(Restaurant, restaurant_id) is None:
        raise not_found("Restaurant")
    cart = lock_cart(db, user)  # also makes two presses at once wait for each other
    group = db.scalar(
        select(GroupOrder).where(
            GroupOrder.host_id == user.id, GroupOrder.restaurant_id == restaurant_id,
            GroupOrder.closed_at.is_(None), GroupOrder.expires_at > now,
        ).order_by(GroupOrder.created_at.desc()).limit(1)
    )
    if group is None:
        group = GroupOrder(
            code=secrets.token_urlsafe(12), host_id=user.id, restaurant_id=restaurant_id,
            created_at=now, expires_at=now + OPEN_FOR,
        )
        if cart.restaurant_id == restaurant_id:
            group.picks = [
                GroupPick(user_id=user.id, dish_id=i.dish_id, quantity=i.quantity) for i in cart.items
            ]
        db.add(group)
    db.commit()
    db.refresh(group)
    return group


def fits_host(group: GroupOrder, dish: Dish) -> bool:
    try:
        Restrictions.of(group.host).check_dish(dish)
    except ApiError:
        return False
    return True


def set_pick(
    db: Session, user: User, now: datetime, code: str, dish_id: str, quantity: int
) -> GroupOrder:
    group = find_group(db, code, lock=True)
    _require_open(group, now)
    mine = next((p for p in group.picks if p.user_id == user.id and p.dish_id == dish_id), None)
    if quantity == 0:
        if mine:
            group.picks.remove(mine)
        db.commit()
        return group

    dish = db.get(Dish, dish_id)
    if dish is None or dish.restaurant_id != group.restaurant_id:
        raise not_found("Dish")
    Restrictions.of(user).check_dish(dish)
    if not fits_host(group, dish):
        # Says nothing about what the host eats or is allergic to.
        raise ApiError(409, "NOT_FOR_THIS_GROUP",
                       f"{dish.name} doesn't fit the food preferences of the person who orders")
    if not dish.is_available:
        raise ApiError(409, "DISH_UNAVAILABLE", f"{dish.name} is not available")
    others = sum(p.quantity for p in group.picks if p.dish_id == dish_id and p is not mine)
    if others + quantity > MAX_QUANTITY:
        raise ApiError(409, "QUANTITY_LIMIT", f"At most {MAX_QUANTITY} of one dish in one order")
    people = {p.user_id for p in group.picks}
    if user.id not in people and len(people) >= MAX_PEOPLE:
        raise ApiError(409, "GROUP_FULL", f"At most {MAX_PEOPLE} people can join one group order")
    if mine:
        mine.quantity = quantity
    else:
        group.picks.append(GroupPick(user=user, dish=dish, quantity=quantity))
    db.commit()
    return group


def remove_pick(db: Session, user: User, now: datetime, code: str, pick_id: int) -> GroupOrder:
    """The host can take out anything, for example a joke of twenty desserts."""
    group = find_group(db, code, lock=True)
    _require_host(group, user)
    _require_open(group, now)
    group.picks = [p for p in group.picks if p.id != pick_id]
    db.commit()
    return group


def close_group(db: Session, user: User, now: datetime, code: str, total: Decimal) -> GroupOrder:
    """Closes the list and puts it in the host's cart, or changes nothing at all.

    `total` is the amount the host saw and agreed to. It becomes the budget of this cart, because a
    budget for one person does not suit a group.
    """
    group = find_group(db, code, lock=True)
    _require_host(group, user)
    _require_open(group, now)
    if not group.picks:
        raise ApiError(409, "CART_EMPTY", "Nobody has picked a dish yet")
    if total != total_of(group):
        raise ApiError(409, "GROUP_CHANGED", "Someone just changed the list. Check it and try again.",
                       {"total": float(total_of(group))})
    if total > get_settings().max_budget:
        raise ApiError(409, "BUDGET_EXCEEDED", f"One order can be at most ₹{get_settings().max_budget}")
    wanted = Counter()
    for pick in group.picks:
        wanted[pick.dish_id] += pick.quantity
    cart: Cart = lock_cart(db, user)
    empty(cart)
    db.flush()
    for dish_id, quantity in wanted.items():
        put_dish(db, user, now, dish_id, quantity, budget=total)
    group.closed_at = now
    db.commit()
    return group


def reopen_group(db: Session, user: User, now: datetime, code: str) -> GroupOrder:
    group = find_group(db, code, lock=True)
    _require_host(group, user)
    if order_of(db, group):
        raise ApiError(409, "GROUP_CLOSED", "This group order is already placed")
    if now >= group.expires_at:
        raise ApiError(409, "GROUP_CLOSED", "This group order is too old. Start a new one.")
    group.closed_at = None
    db.commit()
    return group
