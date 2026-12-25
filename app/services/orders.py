import hashlib
import json
import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.errors import ApiError, not_found
from app.models import (
    Cart, Dish, Order, OrderConfirmation, OrderItem, OrderStatus, OrderStatusHistory, Restaurant,
    User,
)
from app.services.cart import budget_of, cart_quote, empty, lock_cart, warnings_for
from app.services.eta import delivery_point, distance_km, eta_minutes
from app.services.guardrails import Restrictions, check_budget
from app.services.hours import check_open
from app.services.pricing import Quote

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


def cancel_order(db: Session, user: User, order_id: uuid.UUID, now: datetime) -> Order:
    order = get_order(db, user, order_id, lock=True)
    if not order.can_cancel:
        raise ApiError(
            409, "ORDER_CANNOT_BE_CANCELLED",
            "This order is already cancelled" if order.status == S.CANCELLED
            else f"This order is {order.status.value}, which is too late to cancel",
            {"order_id": order.id, "status": order.status.value,
             "last_cancellable_status": get_settings().cancel_cutoff_status},
        )
    change_status(order, S.CANCELLED, "user", now)
    db.commit()
    return order


# ---------- preview, confirm, place ----------
@dataclass
class CheckedCart:
    """A locked cart that passed every rule a moment ago, with its price and delivery time."""

    cart: Cart
    bill: Quote
    address: str
    eta_minutes: int | None

    @property
    def fingerprint(self) -> str:
        """Changes when anything the user saw in the preview changes: dish, count, price, address."""
        c, b = self.cart, self.bill
        seen = [
            c.restaurant_id, self.address,
            sorted([i.dish_id, i.quantity, f"{i.dish.price:.2f}"] for i in c.items),
            *(f"{x:.2f}" for x in (b.subtotal, b.taxes, b.delivery_fee, b.total)),
        ]
        return _sha256(json.dumps(seen))


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _check_cart(
    db: Session, user: User, now: datetime, cart: Cart, budget: Decimal | None = None
) -> CheckedCart:
    """Every rule, from scratch. Runs for the preview and again when the order is placed."""
    if not cart.items:
        raise ApiError(409, "CART_EMPTY", "Your cart is empty")
    if not user.address:
        raise ApiError(409, "ADDRESS_REQUIRED", "Add a delivery address to your profile first")

    # Re-read and share-lock the menu rows, so a price or availability cannot change under us.
    fresh = {"populate_existing": True}
    restaurant = db.scalars(
        select(Restaurant).where(Restaurant.id == cart.restaurant_id)
        .with_for_update(read=True), execution_options=fresh,
    ).one()
    dishes = db.scalars(
        select(Dish).where(Dish.id.in_([i.dish_id for i in cart.items])).order_by(Dish.id)
        .with_for_update(read=True), execution_options=fresh,
    ).all()

    limits = Restrictions.of(user)
    for dish in dishes:
        limits.check_dish(dish)
    check_open(db, restaurant, now)
    gone = [d.id for d in dishes if not d.is_available]
    if gone:
        raise ApiError(409, "DISH_UNAVAILABLE", "Some dishes are not available", {"dish_ids": gone})
    if budget is not None:
        cart.budget = budget
    bill = cart_quote(cart)
    check_budget(bill.total, budget_of(cart, limits))

    eta = None
    if point := delivery_point(user):
        prep = max(d.prep_minutes for d in dishes)
        eta = db.scalar(
            select(eta_minutes(prep, distance_km(point[0], point[1])))
            .where(Restaurant.id == restaurant.id)
        )
    return CheckedCart(cart, bill, user.address, eta)


def _is_high_value(total: Decimal) -> bool:
    return total > get_settings().high_value_threshold


def preview_order(
    db: Session, user: User, now: datetime, budget: Decimal | None = None
) -> dict:
    """Prices the cart and issues a confirmation id. Places nothing."""
    checked = _check_cart(db, user, now, lock_cart(db, user), budget)
    # A new preview replaces the old one, so at most one confirmation per user can be used.
    db.execute(
        delete(OrderConfirmation)
        .where(OrderConfirmation.user_id == user.id, OrderConfirmation.consumed_at.is_(None))
    )
    confirmation_id = f"conf_{secrets.token_urlsafe(32)}"
    expires_at = now + timedelta(seconds=get_settings().confirmation_ttl_seconds)
    db.add(OrderConfirmation(
        user_id=user.id, token_hash=_sha256(confirmation_id), created_at=now,
        expires_at=expires_at, cart_fingerprint=checked.fingerprint,
    ))
    cart, bill, eta = checked.cart, checked.bill, checked.eta_minutes
    dishes = ", ".join(f"{i.quantity} x {i.dish.name}" for i in cart.items)
    result = {
        "confirmation_id": confirmation_id, "expires_at": expires_at,
        "additional_confirmation_required": _is_high_value(bill.total),
        "order_summary": f"{dishes} from {cart.restaurant.name}, total ₹{bill.total:.2f}, "
                         f"delivered to {checked.address}"
                         + (f" in about {eta} minutes" if eta is not None else ""),
        "restaurant_id": cart.restaurant.id, "restaurant_name": cart.restaurant.name,
        "delivery_address": checked.address,
        "items": [
            {"dish_id": i.dish_id, "name": i.dish.name, "unit_price": i.dish.price,
             "quantity": i.quantity, "line_total": i.dish.price * i.quantity,
             "is_available": i.dish.is_available}
            for i in cart.items
        ],
        "subtotal": bill.subtotal, "taxes": bill.taxes, "delivery_fee": bill.delivery_fee,
        "total": bill.total, "eta_minutes": eta,
        "estimated_delivery_at": now + timedelta(minutes=eta) if eta is not None else None,
        "warnings": warnings_for(user, cart.restaurant),
    }
    db.commit()
    return result


def _find_confirmation(
    db: Session, user: User, now: datetime, confirmation_id: str
) -> OrderConfirmation:
    # Filtering by user means someone else's id looks exactly like one that never existed.
    found = db.scalar(
        select(OrderConfirmation).where(
            OrderConfirmation.token_hash == _sha256(confirmation_id),
            OrderConfirmation.user_id == user.id,
        ).with_for_update()
    )
    if found is None:
        raise ApiError(409, "INVALID_CONFIRMATION_ID",
                       "This confirmation id is not valid. Preview the order again.")
    if found.consumed_at is not None:
        raise ApiError(409, "CONFIRMATION_ALREADY_USED", "This confirmation already placed an order",
                       {"order_id": found.order_id})
    if now >= found.expires_at:
        raise ApiError(409, "CONFIRMATION_EXPIRED",
                       "This confirmation has expired. Preview the order again.",
                       {"expired_at": found.expires_at})
    return found


def place_order(
    db: Session, user: User, now: datetime, confirmation_id: str,
    additional_confirmation_id: str | None = None,
) -> Order:
    # Every request of one user waits here for the one before it. A second request with the same
    # confirmation then finds it used.
    cart = lock_cart(db, user)
    confirmation = _find_confirmation(db, user, now, confirmation_id)
    checked = _check_cart(db, user, now, cart)
    if not secrets.compare_digest(checked.fingerprint, confirmation.cart_fingerprint):
        raise ApiError(409, "CART_CHANGED",
                       "The cart, a price or the address changed after the preview. Preview again.")
    if _is_high_value(checked.bill.total):
        _require_second_yes(db, confirmation, additional_confirmation_id, checked.bill.total)

    restaurant, bill = cart.restaurant, checked.bill
    order = Order(
        user_id=user.id, restaurant=restaurant, status=S.PLACED, subtotal=bill.subtotal,
        taxes=bill.taxes, delivery_fee=bill.delivery_fee, total=bill.total,
        delivery_address=checked.address, eta_minutes=checked.eta_minutes, placed_at=now,
        status_updated_at=now,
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
    db.flush()  # gives the order its id
    confirmation.consumed_at, confirmation.order_id = now, order.id
    empty(cart)
    db.commit()  # order, used confirmation and emptied cart are saved together or not at all
    return order


def _require_second_yes(
    db: Session, confirmation: OrderConfirmation, given: str | None, total: Decimal
) -> None:
    """The first attempt always stops here and gets a second id, so one call can never be enough."""
    expected = confirmation.additional_token_hash
    if given and expected and secrets.compare_digest(_sha256(given), expected):
        return
    additional_id = f"high_{secrets.token_urlsafe(32)}"
    confirmation.additional_token_hash = _sha256(additional_id)
    expires_at = confirmation.expires_at
    db.commit()  # keep the second id although this attempt is refused
    limit = get_settings().high_value_threshold
    raise ApiError(
        409, "ADDITIONAL_CONFIRMATION_REQUIRED",
        f"Nothing was ordered. The total of ₹{total:.2f} is above ₹{limit}, so the user must "
        "confirm this amount once more.",
        {"total": float(total), "threshold": float(limit), "expires_at": expires_at,
         "additional_confirmation_id": additional_id},
    )
