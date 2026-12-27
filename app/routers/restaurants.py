import re
from decimal import Decimal
from enum import Enum
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import ColumnElement, Float, cast, func, null, or_, select
from sqlalchemy.dialects.postgresql import aggregate_order_by

from app.cities import CITIES
from app.deps import DbSession, Now
from app.errors import not_found
from app.models import Diet, Dish, Restaurant
from app.schemas import (
    Allergen, DishOut, MenuOut, OpeningHoursOut, Page, RestaurantDetail, RestaurantListItem, RestaurantOut,
    Tag,
)
from app.services.eta import distance_km, eta_minutes
from app.services.guardrails import allowed_for, free_from
from app.services.hours import is_open_at

router = APIRouter(tags=["restaurants and menus"])


class CityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: str
    state: str
    aliases: list[str] = Field(description="Older or other names, for search")
    served: bool = Field(description="True where restaurants deliver")
    lat: float
    lng: float


@router.get("/cities")
def list_cities() -> list[CityOut]:
    return [CityOut.model_validate(c) for c in sorted(CITIES.values(), key=lambda c: c.name)]


class PageParams(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelled filter is an error, not ignored

    page: int = Field(default=1, ge=1, le=10_000)
    page_size: int = Field(default=20, ge=1, le=100)


class DishFilters(PageParams):
    diet: Diet | None = None
    exclude_allergens: list[Allergen] = []
    min_price: Decimal | None = Field(default=None, ge=0)
    max_price: Decimal | None = Field(default=None, ge=0)
    min_spice: int | None = Field(default=None, ge=0, le=5)
    max_spice: int | None = Field(default=None, ge=0, le=5)

    @model_validator(mode="after")
    def check_ranges(self):
        for low, high in ((self.min_price, self.max_price), (self.min_spice, self.max_spice)):
            if low is not None and high is not None and low > high:
                raise ValueError("a minimum is larger than its maximum")
        return self

    def conditions(self) -> list[ColumnElement[bool]]:
        found = []
        if self.diet:
            found.append(allowed_for(self.diet))
        if self.exclude_allergens:
            found.append(free_from(self.exclude_allergens))
        if self.min_price is not None:
            found.append(Dish.price >= self.min_price)
        if self.max_price is not None:
            found.append(Dish.price <= self.max_price)
        if self.min_spice is not None:
            found.append(Dish.spice_level >= self.min_spice)
        if self.max_spice is not None:
            found.append(Dish.spice_level <= self.max_spice)
        return found


class RestaurantSort(str, Enum):
    RATING = "rating"
    PRICE = "price"
    ETA = "eta"
    DISTANCE = "distance"
    NAME = "name"


class RestaurantFilters(DishFilters):
    q: str | None = Field(default=None, min_length=1, max_length=100)
    city: str | None = Field(default=None, max_length=60)
    cuisine: list[Tag] = Field(default=[], description="Repeat for any-of")
    min_rating: Decimal | None = Field(default=None, ge=0, le=5)
    open_now: bool = False
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    max_eta: int | None = Field(default=None, ge=1, description="Minutes. Needs lat and lng")
    sort: RestaurantSort = RestaurantSort.RATING

    @model_validator(mode="after")
    def check_location(self):
        if (self.lat is None) != (self.lng is None):
            raise ValueError("send lat and lng together")
        needs_location = self.max_eta is not None or self.sort in ("eta", "distance")
        if needs_location and self.lat is None:
            raise ValueError("max_eta and sorting by eta or distance need lat and lng")
        return self


@router.get("/restaurants")
def search_restaurants(
    f: Annotated[RestaurantFilters, Query()], db: DbSession, now: Now
) -> Page[RestaurantListItem]:
    """A restaurant matches when at least one available dish passes every dish filter."""
    return find_restaurants(db, now, f, f.conditions() + text_match(f.q))


def text_match(q: str | None) -> list[ColumnElement[bool]]:
    if not q:
        return []
    columns = (Restaurant.name, Restaurant.cuisine, Dish.name)
    return [or_(*(c.icontains(q.strip(), autoescape=True) for c in columns))]


def find_restaurants(
    db: DbSession, now: Now, f: RestaurantFilters, dish_conditions: list[ColumnElement[bool]]
) -> Page[RestaurantListItem]:
    here = f.lat is not None
    distance = distance_km(f.lat, f.lng) if here else cast(null(), Float)
    eta = eta_minutes(func.min(Dish.prep_minutes), distance).label("eta_minutes")
    min_price = func.min(Dish.price).label("min_price")
    best_first = aggregate_order_by(Dish.name, Dish.rating.desc().nulls_last(), Dish.id)
    is_open = is_open_at(now)
    query = (
        select(
            Restaurant, is_open.label("is_open"), func.count(Dish.id).label("matching_dishes"),
            min_price, distance.label("distance_km"), eta,
            func.array_agg(best_first).label("dish_names"),
        )
        .join(Dish, Dish.restaurant_id == Restaurant.id)
        .where(Dish.is_available, *dish_conditions)
        .group_by(Restaurant.id)
    )
    if f.city:
        query = query.where(func.lower(Restaurant.city) == f.city.strip().lower())
    if f.cuisine:
        query = query.where(func.lower(Restaurant.cuisine).in_(f.cuisine))
    if f.min_rating is not None:
        query = query.where(Restaurant.rating >= f.min_rating)
    if f.open_now:
        query = query.where(is_open)
    if f.max_eta is not None:
        query = query.having(eta <= f.max_eta)

    total = db.scalar(select(func.count()).select_from(query.subquery()))
    order = {
        "rating": Restaurant.rating.desc(), "price": min_price, "eta": eta,
        "distance": distance, "name": Restaurant.name,
    }[f.sort.value]
    # The id breaks ties, so a restaurant never shows up on two pages.
    rows = db.execute(
        query.order_by(order, Restaurant.id).limit(f.page_size).offset((f.page - 1) * f.page_size)
    )
    items = [
        RestaurantListItem(
            **_restaurant_fields(r.Restaurant), is_open=r.is_open,
            matching_dishes=r.matching_dishes, min_price=r.min_price,
            distance_km=round(r.distance_km, 2) if here else None, eta_minutes=r.eta_minutes,
            top_dishes=_different(r.dish_names)[:3],
        )
        for r in rows
    ]
    return Page(items=items, total=total, page=f.page, page_size=f.page_size)


def _different(names: list[str]) -> list[str]:
    """Two sizes of one dish count once: "Masala Dosa (Large)" is a "Masala Dosa"."""
    return list(dict.fromkeys(re.sub(r" \((Regular|Large|Special|Combo)\)$", "", n) for n in names))


def _restaurant_fields(r: Restaurant) -> dict:
    return {name: getattr(r, name) for name in RestaurantOut.model_fields if name != "is_open"}


def load_restaurant(db: DbSession, restaurant_id: str, now: Now) -> tuple[Restaurant, bool]:
    row = db.execute(
        select(Restaurant, is_open_at(now)).where(Restaurant.id == restaurant_id)
    ).one_or_none()
    if row is None:
        raise not_found("Restaurant")
    return row[0], row[1]


@router.get("/restaurants/{restaurant_id}")
def get_restaurant(restaurant_id: str, db: DbSession, now: Now) -> RestaurantDetail:
    r, is_open = load_restaurant(db, restaurant_id, now)
    return RestaurantDetail(
        **_restaurant_fields(r), is_open=is_open, timezone=r.timezone,
        opening_hours=[OpeningHoursOut.model_validate(h) for h in r.opening_hours],
    )


class DishSort(str, Enum):
    CATEGORY = "category"
    PRICE = "price"
    RATING = "rating"
    PREP = "prep"


class MenuFilters(DishFilters):
    category: str | None = Field(default=None, max_length=80)
    include_unavailable: bool = False
    sort: DishSort = DishSort.CATEGORY


@router.get("/restaurants/{restaurant_id}/dishes")
def get_menu(
    restaurant_id: str, f: Annotated[MenuFilters, Query()], db: DbSession, now: Now
) -> MenuOut:
    restaurant, is_open = load_restaurant(db, restaurant_id, now)
    where = [Dish.restaurant_id == restaurant_id, *f.conditions()]
    if not f.include_unavailable:
        where.append(Dish.is_available)
    # Counted before the category filter, so a client can always show every tab.
    categories = db.execute(
        select(Dish.category, func.count()).where(*where).group_by(Dish.category)
        .order_by(Dish.category)
    ).all()
    if f.category:
        where.append(func.lower(Dish.category) == f.category.strip().lower())
    order = {
        "category": [Dish.category, Dish.name], "price": [Dish.price],
        "rating": [Dish.rating.desc().nulls_last()], "prep": [Dish.prep_minutes],
    }[f.sort.value]
    dishes = db.scalars(
        select(Dish).where(*where).order_by(*order, Dish.id)
        .limit(f.page_size).offset((f.page - 1) * f.page_size)
    )
    return MenuOut(
        restaurant_id=restaurant.id, restaurant_name=restaurant.name, is_open=is_open,
        categories=[{"name": n, "dish_count": c} for n, c in categories],
        items=[DishOut.model_validate(d) for d in dishes],
        total=db.scalar(select(func.count(Dish.id)).where(*where)),
        page=f.page, page_size=f.page_size,
    )


@router.get("/dishes/{dish_id}", response_model=DishOut)
def get_dish(dish_id: str, db: DbSession):
    dish = db.get(Dish, dish_id)
    if dish is None:
        raise not_found("Dish")
    return dish
