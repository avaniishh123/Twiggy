from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.deps import CurrentUser, DbSession, Now
from app.errors import not_found
from app.models import Cart, CartItem, Restaurant, User
from app.schemas import CartItemAdd, CartItemOut, CartItemUpdate, CartOut
from app.services import cart as service
from app.services.cart import CartMode
from app.services.eta import order_eta
from app.services.guardrails import Restrictions
from app.services.hours import is_open_at
from app.services.pricing import quote

router = APIRouter(prefix="/cart", tags=["cart"])


def item_out(i: CartItem) -> CartItemOut:
    return CartItemOut(
        dish_id=i.dish_id, name=i.dish.name, unit_price=i.dish.price, quantity=i.quantity,
        line_total=i.dish.price * i.quantity, is_available=i.dish.is_available,
    )


def _view(db: Session, user: User, now, cart: Cart | None) -> CartOut:
    items = [item_out(i) for i in cart.items] if cart else []
    restaurant = cart.restaurant if items else None
    bill = service.cart_quote(cart) if items else quote(0)
    return CartOut(
        restaurant_id=restaurant.id if restaurant else None,
        restaurant_name=restaurant.name if restaurant else None,
        restaurant_is_open=db.scalar(
            select(is_open_at(now)).where(Restaurant.id == restaurant.id)
        ) if restaurant else None,
        items=items, subtotal=bill.subtotal, taxes=bill.taxes, delivery_fee=bill.delivery_fee,
        total=bill.total,
        eta_minutes=order_eta(
            db, user, restaurant.id, max(i.dish.prep_minutes for i in cart.items)
        ) if restaurant else None,
        budget=service.budget_of(cart, Restrictions.of(user)),
        warnings=service.warnings_for(user, restaurant),
    )


@router.get("")
def view_cart(user: CurrentUser, db: DbSession, now: Now) -> CartOut:
    return _view(db, user, now, db.scalar(select(Cart).where(Cart.user_id == user.id)))


@router.post("/items", status_code=201)
def add_item(body: CartItemAdd, user: CurrentUser, db: DbSession, now: Now) -> CartOut:
    cart = service.put_dish(
        db, user, now, body.dish_id, body.quantity, body.mode, body.restaurant_id, body.budget
    )
    db.commit()
    db.refresh(cart)
    return _view(db, user, now, cart)


@router.patch("/items/{dish_id}")
def update_item(
    dish_id: str, body: CartItemUpdate, user: CurrentUser, db: DbSession, now: Now
) -> CartOut:
    if service.find_item(service.lock_cart(db, user), dish_id) is None:
        raise not_found("Cart item")
    cart = service.put_dish(db, user, now, dish_id, body.quantity, CartMode.SET)
    db.commit()
    return _view(db, user, now, cart)


@router.delete("/items/{dish_id}")
def remove_item(dish_id: str, user: CurrentUser, db: DbSession, now: Now) -> CartOut:
    cart = service.lock_cart(db, user)
    service.remove_item(cart, dish_id)
    db.commit()
    return _view(db, user, now, cart)


@router.delete("")
def clear_cart(user: CurrentUser, db: DbSession, now: Now) -> CartOut:
    cart = service.lock_cart(db, user)
    service.empty(cart)
    db.commit()
    return _view(db, user, now, cart)
