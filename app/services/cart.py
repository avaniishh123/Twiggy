"""Everything that changes a cart. Routes stay thin and the rules live here."""

from decimal import Decimal
from enum import Enum

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.cities import locate_city
from app.errors import ApiError, not_found
from app.models import Cart, CartItem, Dish, Restaurant, User
from app.services.guardrails import Restrictions, check_budget
from app.services.hours import check_open
from app.services.pricing import Quote, quote

MAX_QUANTITY = 20


class CartMode(str, Enum):
    ADD = "add"  # on top of what the cart already has
    SET = "set"  # exactly this many, 0 removes the dish
    REPLACE_CART = "replace_cart"  # empty the cart first


def lock_cart(db: Session, user: User) -> Cart:
    """Get or create the user's cart and lock it, so parallel edits run one after another."""
    db.execute(insert(Cart).values(user_id=user.id).on_conflict_do_nothing())
    return db.scalars(select(Cart).where(Cart.user_id == user.id).with_for_update()).one()


def find_item(cart: Cart, dish_id: str) -> CartItem | None:
    return next((i for i in cart.items if i.dish_id == dish_id), None)


def cart_quote(cart: Cart) -> Quote:
    return quote(sum((i.dish.price * i.quantity for i in cart.items), Decimal(0)))


def budget_of(cart: Cart | None, limits: Restrictions) -> Decimal | None:
    """The budget the user gave for this cart, else the one in their profile."""
    return cart.budget if cart and cart.budget is not None else limits.default_budget


def warnings_for(user: User, restaurant: Restaurant | None) -> list[str]:
    """Allowed, but the user should hear about it before they say yes."""
    home = locate_city(user.city) if user.city else None
    if restaurant is None or home is None or home.name == restaurant.city:
        return []
    return [f"This restaurant is in {restaurant.city}, but the delivery address is in {home.name}. "
            "Delivery would take very long."]


def empty(cart: Cart) -> None:
    cart.items.clear()
    cart.restaurant_id = None
    cart.budget = None  # a budget given for one order must not leak into the next


def remove_item(cart: Cart, dish_id: str) -> None:
    item = find_item(cart, dish_id)
    if item is None:
        raise not_found("Cart item")
    cart.items.remove(item)
    if not cart.items:
        empty(cart)


def put_dish(
    db: Session, user: User, now, dish_id: str, quantity: int, mode: CartMode = CartMode.ADD,
    restaurant_id: str | None = None, budget: Decimal | None = None,
) -> Cart:
    """Checks everything before it changes anything. The caller commits."""
    cart = lock_cart(db, user)
    if quantity == 0:
        if mode != CartMode.SET:
            raise ApiError(422, "INVALID_QUANTITY", 'Quantity 0 only works with mode "set"')
        remove_item(cart, dish_id)
        return cart

    if restaurant_id is not None and db.get(Restaurant, restaurant_id) is None:
        raise not_found("Restaurant")
    dish = db.get(Dish, dish_id)
    if dish is None or restaurant_id not in (None, dish.restaurant_id):
        raise not_found("Dish")
    limits = Restrictions.of(user)
    limits.check_dish(dish)
    check_open(db, dish.restaurant, now)
    if not dish.is_available:
        raise ApiError(409, "DISH_UNAVAILABLE", f"{dish.name} is not available",
                       {"dish_ids": [dish.id]})

    if mode == CartMode.REPLACE_CART:
        empty(cart)
        db.flush()  # delete the old rows first, the same dish may come back
    if cart.items and cart.restaurant_id != dish.restaurant_id:
        raise ApiError(
            409, "DIFFERENT_RESTAURANT",
            f"Your cart has dishes from {cart.restaurant.name}. Clear it before you switch.",
            {"cart_restaurant_id": cart.restaurant_id, "dish_restaurant_id": dish.restaurant_id},
        )
    item = find_item(cart, dish.id)
    wanted = quantity + (item.quantity if item and mode == CartMode.ADD else 0)
    if wanted > MAX_QUANTITY:
        raise ApiError(409, "QUANTITY_LIMIT", f"At most {MAX_QUANTITY} of one dish",
                       {"max_quantity": MAX_QUANTITY, "requested": wanted})
    if item is None:
        cart.items.append(CartItem(dish_id=dish.id, dish=dish, quantity=wanted))
    else:
        item.quantity = wanted
    cart.restaurant_id = dish.restaurant_id
    if budget is not None:
        cart.budget = budget
    check_budget(cart_quote(cart).total, budget_of(cart, limits))
    return cart
