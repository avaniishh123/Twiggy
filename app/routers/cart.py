from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.deps import CurrentUser, DbSession
from app.errors import ApiError, not_found
from app.models import Cart, CartItem, Dish, User
from app.schemas import CartItemAdd, CartItemOut, CartItemUpdate, CartOut

router = APIRouter(prefix="/cart", tags=["cart"])
MAX_QUANTITY = 20


def _lock_cart(db: Session, user: User) -> Cart:
    """Get or create the user's cart and lock it, so parallel edits run one after another."""
    db.execute(insert(Cart).values(user_id=user.id).on_conflict_do_nothing())
    return db.scalars(select(Cart).where(Cart.user_id == user.id).with_for_update()).one()


def _find_item(cart: Cart, dish_id: str) -> CartItem:
    item = next((i for i in cart.items if i.dish_id == dish_id), None)
    if item is None:
        raise not_found("Cart item")
    return item


def _view(cart: Cart | None) -> CartOut:
    items = [
        CartItemOut(
            dish_id=i.dish_id, name=i.dish.name, unit_price=i.dish.price, quantity=i.quantity,
            line_total=i.dish.price * i.quantity, is_available=i.dish.is_available,
        )
        for i in (cart.items if cart else [])
    ]
    restaurant = cart.restaurant if cart and items else None
    return CartOut(
        restaurant_id=restaurant.id if restaurant else None,
        restaurant_name=restaurant.name if restaurant else None,
        items=items, total=sum(i.line_total for i in items),
    )


@router.get("")
def view_cart(user: CurrentUser, db: DbSession) -> CartOut:
    return _view(db.scalar(select(Cart).where(Cart.user_id == user.id)))


@router.post("/items", status_code=201)
def add_item(body: CartItemAdd, user: CurrentUser, db: DbSession) -> CartOut:
    dish = db.get(Dish, body.dish_id)
    if dish is None:
        raise not_found("Dish")
    if not dish.is_available:
        raise ApiError(409, "DISH_UNAVAILABLE", f"{dish.name} is not available")
    cart = _lock_cart(db, user)
    if cart.items and cart.restaurant_id != dish.restaurant_id:
        raise ApiError(
            409, "DIFFERENT_RESTAURANT",
            f"Your cart has dishes from {cart.restaurant.name}. Clear it before you switch.",
            {"cart_restaurant_id": cart.restaurant_id, "dish_restaurant_id": dish.restaurant_id},
        )
    item = next((i for i in cart.items if i.dish_id == dish.id), None)
    if item is None:
        cart.items.append(CartItem(dish_id=dish.id, dish=dish, quantity=body.quantity))
    elif item.quantity + body.quantity > MAX_QUANTITY:
        raise ApiError(409, "QUANTITY_LIMIT", f"At most {MAX_QUANTITY} of one dish")
    else:
        item.quantity += body.quantity
    cart.restaurant_id = dish.restaurant_id
    db.commit()
    db.refresh(cart)
    return _view(cart)


@router.patch("/items/{dish_id}")
def update_item(dish_id: str, body: CartItemUpdate, user: CurrentUser, db: DbSession) -> CartOut:
    cart = _lock_cart(db, user)
    _find_item(cart, dish_id).quantity = body.quantity
    db.commit()
    return _view(cart)


@router.delete("/items/{dish_id}")
def remove_item(dish_id: str, user: CurrentUser, db: DbSession) -> CartOut:
    cart = _lock_cart(db, user)
    cart.items.remove(_find_item(cart, dish_id))
    if not cart.items:
        cart.restaurant_id = None  # an empty cart can switch restaurant
    db.commit()
    return _view(cart)


@router.delete("")
def clear_cart(user: CurrentUser, db: DbSession) -> CartOut:
    cart = _lock_cart(db, user)
    cart.items.clear()
    cart.restaurant_id = None
    db.commit()
    return _view(cart)
