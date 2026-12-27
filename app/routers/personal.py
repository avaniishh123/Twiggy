"""Search and menus for the signed-in user. Their diet and allergens always apply here.

A request can narrow the profile (a non-vegetarian asking for veg) but can never widen it.
"""

from collections import defaultdict
from decimal import Decimal
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.cities import CITY_CENTRES, locate_city, nearest_served
from app.deps import CurrentUser, DbSession, Now
from app.errors import ApiError
from app.models import Diet, Dish, Order, OrderItem, OrderStatus, Restaurant
from app.routers.restaurants import (
    PageParams, RestaurantFilters, find_restaurants, load_restaurant, text_match,
)
from app.schemas import Budget, DishOut, Money, RestaurantListItem
from app.services.eta import delivery_point, distance_km, eta_minutes
from app.services.guardrails import Restrictions, allowed_for
from app.services.pricing import max_subtotal

router = APIRouter(prefix="/me", tags=["search and menus for the signed-in user"])
DISHES_SHOWN = 5


class Spice(str, Enum):
    MILD = "mild"
    MEDIUM = "medium"
    SPICY = "spicy"


SPICE_RANGE = {Spice.MILD: (0, 2), Spice.MEDIUM: (2, 3), Spice.SPICY: (3, 5)}


class PersonalSearch(PageParams):
    page_size: int = Field(default=10, ge=1, le=25)
    q: str | None = Field(default=None, min_length=1, max_length=100)
    cuisine: str | None = Field(default=None, min_length=1, max_length=60)
    diet: Diet | None = None
    max_budget: Budget | None = Field(default=None, description="Replaces the profile budget")
    min_rating: Decimal | None = Field(default=None, ge=0, le=5)
    max_eta: int | None = Field(default=None, ge=1, le=1440)
    spice: Spice | None = None
    location: str | None = Field(default=None, min_length=1, max_length=100)


class MatchingDish(DishOut):
    eta_minutes: int


class RestaurantMatch(RestaurantListItem):
    dishes: list[MatchingDish] = Field(description=f"Up to {DISHES_SHOWN}, best rated first")


class AppliedFilters(BaseModel):
    city: str
    diet: Diet | None
    excluded_allergens: list[str]
    max_budget: Money | None
    eta_measured_from: str = Field(description="saved_address or city_centre")


class PersonalResults(BaseModel):
    applied: AppliedFilters
    items: list[RestaurantMatch]
    total: int


class PersonalMenu(BaseModel):
    restaurant_id: str
    restaurant_name: str
    cuisine: str
    city: str
    is_open: bool
    items: list[DishOut]
    hidden_dishes: int = Field(description="Available dishes left out: not safe for this user")


@router.get("/restaurants")
def search_for_me(
    f: Annotated[PersonalSearch, Query()], user: CurrentUser, db: DbSession, now: Now
) -> PersonalResults:
    """Open restaurants with at least one dish that is safe, affordable and fast enough."""
    limits = Restrictions.of(user)
    home = locate_city(user.city) if user.city else None
    wanted = locate_city(f.location) if f.location else home
    if wanted and not wanted.served:
        near = nearest_served(wanted)
        raise ApiError(
            422, "UNSUPPORTED_LOCATION",
            f"No restaurants deliver in {wanted.name} yet. The nearest cities with restaurants are "
            f"{', '.join(near)}", {"city": wanted.name, "nearest": near, "cities": list(CITY_CENTRES)},
        )
    if wanted is None:
        code = "UNSUPPORTED_LOCATION" if f.location else "LOCATION_REQUIRED"
        raise ApiError(422, code, f"Choose one of these cities: {', '.join(CITY_CENTRES)}",
                       {"cities": list(CITY_CENTRES)})
    city = wanted.name
    point = delivery_point(user) if wanted == home else None
    lat, lng, source = point or (*CITY_CENTRES[city], "city_centre")

    budget = f.max_budget if f.max_budget is not None else limits.default_budget
    low, high = SPICE_RANGE[f.spice] if f.spice else (None, None)
    filters = RestaurantFilters(
        page=f.page, page_size=f.page_size, city=city, min_rating=f.min_rating, open_now=True,
        lat=lat, lng=lng, min_spice=low, max_spice=high,
    )
    dish_eta = eta_minutes(Dish.prep_minutes, distance_km(lat, lng))
    conditions = [*limits.conditions(), *filters.conditions(), *text_match(f.q)]
    if f.diet:
        conditions.append(allowed_for(f.diet))
    if budget is not None:
        conditions.append(Dish.price <= max_subtotal(budget))
    if f.cuisine:
        conditions.append(Restaurant.cuisine.icontains(f.cuisine.strip(), autoescape=True))
    if f.max_eta is not None:
        conditions.append(dish_eta <= f.max_eta)

    page = find_restaurants(db, now, filters, conditions)
    dishes = defaultdict(list)
    for dish, eta in db.execute(
        select(Dish, dish_eta).join(Restaurant)
        .where(Dish.is_available, Dish.restaurant_id.in_([r.id for r in page.items]), *conditions)
        .order_by(Dish.rating.desc().nulls_last(), Dish.price, Dish.id)
    ):
        if len(dishes[dish.restaurant_id]) < DISHES_SHOWN:
            fields = DishOut.model_validate(dish).model_dump()
            dishes[dish.restaurant_id].append(MatchingDish(**fields, eta_minutes=eta))
    return PersonalResults(
        applied=AppliedFilters(
            city=city, diet=limits.diet, excluded_allergens=list(limits.allergens),
            max_budget=budget, eta_measured_from=source,
        ),
        items=[RestaurantMatch(**r.model_dump(), dishes=dishes[r.id]) for r in page.items],
        total=page.total,
    )


@router.get("/restaurants/{restaurant_id}/menu")
def menu_for_me(restaurant_id: str, user: CurrentUser, db: DbSession, now: Now) -> PersonalMenu:
    restaurant, is_open = load_restaurant(db, restaurant_id, now)
    on_menu = (Dish.restaurant_id == restaurant_id, Dish.is_available)
    safe = db.scalars(
        select(Dish).where(*on_menu, *Restrictions.of(user).conditions())
        .order_by(Dish.category, Dish.name, Dish.id)
    ).all()
    available = db.scalar(select(func.count(Dish.id)).where(*on_menu))
    return PersonalMenu(
        restaurant_id=restaurant.id, restaurant_name=restaurant.name, cuisine=restaurant.cuisine,
        city=restaurant.city, is_open=is_open, items=[DishOut.model_validate(d) for d in safe],
        hidden_dishes=available - len(safe),
    )


class UsualDish(BaseModel):
    restaurant_id: str
    restaurant_name: str
    dish_id: str
    name: str
    price: Money
    times_ordered: int
    usual_quantity: int
    city: str


@router.get("/usuals")
def my_usuals(user: CurrentUser, db: DbSession) -> list[UsualDish]:
    """What this user orders most, for "my usual". Only dishes that are still safe and on the menu."""
    times = func.count(OrderItem.id).label("times")
    quantity = func.mode().within_group(OrderItem.quantity).label("quantity")
    rows = db.execute(
        select(Dish, Restaurant, times, quantity)
        .join(OrderItem, OrderItem.dish_id == Dish.id)
        .join(Order, Order.id == OrderItem.order_id)
        .join(Restaurant, Restaurant.id == Dish.restaurant_id)
        .where(Order.user_id == user.id, Order.status != OrderStatus.CANCELLED,
               Dish.is_available, *Restrictions.of(user).conditions())
        .group_by(Dish.id, Restaurant.id)
        .order_by(times.desc(), func.max(Order.placed_at).desc(), Dish.id)
        .limit(8)
    )
    return [
        UsualDish(
            restaurant_id=r.id, restaurant_name=r.name, dish_id=d.id, name=d.name, price=d.price,
            times_ordered=n, usual_quantity=q, city=r.city,
        )
        for d, r, n, q in rows
    ]
