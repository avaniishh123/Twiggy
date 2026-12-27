"""Ordering with friends through a shared link. Used by the web app, not by the MCP tools."""

from typing import Annotated, Literal

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.deps import CurrentUser, DbSession, Now
from app.models import Dish, GroupOrder, OrderStatus, User
from app.routers.restaurants import load_restaurant
from app.schemas import Budget, DishOut, In, Money
from app.services import groups as service
from app.services.cart import MAX_QUANTITY
from app.services.guardrails import Restrictions
from app.services.pricing import quote

router = APIRouter(prefix="/groups", tags=["group orders"])
Code = Annotated[str, Path(max_length=32)]


class GroupIn(In):
    restaurant_id: str = Field(max_length=40)


class PickIn(In):
    quantity: int = Field(ge=0, le=MAX_QUANTITY)


class CloseIn(In):
    total: Budget = Field(description="The total the host saw. Refused when the list has changed")


class PickOut(BaseModel):
    id: int
    dish_id: str
    name: str
    quantity: int
    line_total: Money


class PersonOut(BaseModel):
    name: str
    is_you: bool
    is_host: bool
    picks: list[PickOut]
    subtotal: Money


class GroupOut(BaseModel):
    code: str
    status: Literal["OPEN", "CLOSED", "EXPIRED"]
    restaurant_id: str
    restaurant_name: str
    restaurant_is_open: bool
    host_name: str
    is_host: bool
    people: list[PersonOut] = Field(description="Names and dishes only: no diet, allergy or address")
    subtotal: Money
    taxes: Money
    delivery_fee: Money
    total: Money
    order_status: OrderStatus | None = Field(description="Once the host has placed the order")


class GroupMenu(BaseModel):
    items: list[DishOut]
    hidden_dishes: int = Field(description="Not right for you or for the host")


def _view(db: Session, user: User, now, group: GroupOrder) -> GroupOut:
    restaurant, is_open = load_restaurant(db, group.restaurant_id, now)
    people: dict = {group.host_id: (group.host, [])}  # the host comes first, also without a dish
    for pick in group.picks:
        people.setdefault(pick.user_id, (pick.user, []))[1].append(pick)
    bill = quote(sum(p.dish.price * p.quantity for p in group.picks))
    order = service.order_of(db, group)
    return GroupOut(
        code=group.code, status=service.status_of(group, now), restaurant_id=restaurant.id,
        restaurant_name=restaurant.name, restaurant_is_open=is_open, host_name=group.host.name,
        is_host=group.host_id == user.id,
        people=[
            PersonOut(
                name=person.name, is_you=person.id == user.id, is_host=person.id == group.host_id,
                picks=[
                    PickOut(id=p.id, dish_id=p.dish_id, name=p.dish.name, quantity=p.quantity,
                            line_total=p.dish.price * p.quantity) for p in picks
                ],
                subtotal=sum(p.dish.price * p.quantity for p in picks),
            )
            for person, picks in people.values()
        ],
        subtotal=bill.subtotal, taxes=bill.taxes, delivery_fee=bill.delivery_fee, total=bill.total,
        order_status=order.status if order else None,
    )


@router.post("", status_code=201)
def start(body: GroupIn, user: CurrentUser, db: DbSession, now: Now) -> GroupOut:
    """A new group order, or the one that is already open for this restaurant."""
    return _view(db, user, now, service.start_group(db, user, now, body.restaurant_id))


@router.get("/{code}")
def view(code: Code, user: CurrentUser, db: DbSession, now: Now) -> GroupOut:
    return _view(db, user, now, service.find_group(db, code))


@router.get("/{code}/menu")
def menu(code: Code, user: CurrentUser, db: DbSession) -> GroupMenu:
    """Dishes that are right for this person and for the host."""
    group = service.find_group(db, code)
    on_menu = (Dish.restaurant_id == group.restaurant_id, Dish.is_available)
    both = [*Restrictions.of(user).conditions(), *Restrictions.of(group.host).conditions()]
    dishes = db.scalars(
        select(Dish).where(*on_menu, *both).order_by(Dish.category, Dish.name, Dish.id)
    ).all()
    everything = db.scalar(select(func.count(Dish.id)).where(*on_menu))
    return GroupMenu(items=[DishOut.model_validate(d) for d in dishes],
                     hidden_dishes=everything - len(dishes))


@router.put("/{code}/dishes/{dish_id}")
def pick(
    code: Code, dish_id: str, body: PickIn, user: CurrentUser, db: DbSession, now: Now
) -> GroupOut:
    """How many of this dish I want. 0 takes it off my list."""
    return _view(db, user, now, service.set_pick(db, user, now, code, dish_id, body.quantity))


@router.delete("/{code}/picks/{pick_id}")
def remove(code: Code, pick_id: int, user: CurrentUser, db: DbSession, now: Now) -> GroupOut:
    return _view(db, user, now, service.remove_pick(db, user, now, code, pick_id))


@router.post("/{code}/close")
def close(code: Code, body: CloseIn, user: CurrentUser, db: DbSession, now: Now) -> GroupOut:
    """Puts everything in the host's cart, replacing what was there. Orders nothing."""
    return _view(db, user, now, service.close_group(db, user, now, code, body.total))


@router.post("/{code}/reopen")
def reopen(code: Code, user: CurrentUser, db: DbSession, now: Now) -> GroupOut:
    return _view(db, user, now, service.reopen_group(db, user, now, code))
