import uuid
from datetime import datetime, time
from decimal import Decimal
from typing import Annotated, Generic, Literal, TypeVar

from pydantic import (
    AfterValidator, BaseModel, BeforeValidator, ConfigDict, EmailStr, Field,
    PlainSerializer, StringConstraints, model_validator,
)

from app.models import ALLERGENS, Diet, FoodType, OrderStatus

# Decimal in Python and the database, a plain number in JSON. Always rupees.
Money = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
Rating = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
Email = Annotated[EmailStr, AfterValidator(str.lower)]
Tag = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=40)
]
# A fixed list on purpose: an allergen we have no data for must be an error. If it were accepted,
# the filter would match nothing and unsafe dishes would look safe.
Allergen = Annotated[
    Literal[ALLERGENS],
    BeforeValidator(lambda v: v.strip().lower().replace(" ", "_") if isinstance(v, str) else v),
]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
T = TypeVar("T")


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int


# ---------- auth and profile ----------
class SignupIn(In):
    email: Email
    password: str = Field(min_length=8, max_length=128)
    name: Text = Field(max_length=100)


class LoginIn(In):
    email: Email
    password: str = Field(max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class DietPreferenceIn(In):
    diet: Diet
    allergens: list[Allergen] = []
    default_budget: Decimal | None = Field(default=None, gt=0, max_digits=10, decimal_places=2)


class DietPreferenceOut(Out):
    diet: Diet
    allergens: list[str]
    default_budget: Money | None


class ProfileOut(Out):
    id: uuid.UUID
    email: str
    name: str
    address: str | None
    city: str | None
    lat: float | None
    lng: float | None
    diet_preference: DietPreferenceOut | None


class ProfilePatch(In):
    name: Text | None = Field(default=None, max_length=100)
    address: Text | None = Field(default=None, max_length=300)
    city: Text | None = Field(default=None, max_length=60)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)

    @model_validator(mode="after")
    def check(self):
        if "name" in self.model_fields_set and self.name is None:
            raise ValueError("name cannot be null")
        if ("lat" in self.model_fields_set) != ("lng" in self.model_fields_set) or (
            (self.lat is None) != (self.lng is None)
        ):
            raise ValueError("send lat and lng together")
        return self


# ---------- restaurants and menus ----------
class OpeningHoursOut(Out):
    day_of_week: int = Field(description="0 = Monday")
    opens_at: time
    closes_at: time


class RestaurantOut(Out):
    id: str
    name: str
    description: str
    city: str
    lat: float
    lng: float
    cuisine: str
    price_band: int = Field(description="1 (cheap) to 4 (expensive)")
    rating: Rating
    is_open: bool


class RestaurantListItem(RestaurantOut):
    matching_dishes: int
    min_price: Money = Field(description="Cheapest dish that matches the dish filters")
    distance_km: float | None
    eta_minutes: int | None = Field(description="Fastest matching dish plus travel")


class RestaurantDetail(RestaurantOut):
    timezone: str
    opening_hours: list[OpeningHoursOut]


class DishOut(Out):
    id: str
    restaurant_id: str
    name: str
    description: str
    category: str
    food_type: FoodType
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: Money
    prep_minutes: int
    rating: Rating | None
    is_available: bool


class CategoryOut(BaseModel):
    name: str
    dish_count: int


class MenuOut(Page[DishOut]):
    restaurant_id: str
    restaurant_name: str
    is_open: bool
    categories: list[CategoryOut]


# ---------- cart ----------
class CartItemAdd(In):
    dish_id: str = Field(max_length=40)
    quantity: int = Field(default=1, ge=1, le=20)


class CartItemUpdate(In):
    quantity: int = Field(ge=1, le=20)


class CartItemOut(BaseModel):
    dish_id: str
    name: str
    unit_price: Money
    quantity: int
    line_total: Money
    is_available: bool


class CartOut(BaseModel):
    restaurant_id: str | None
    restaurant_name: str | None
    items: list[CartItemOut]
    total: Money


# ---------- orders ----------
class OrderItemOut(Out):
    dish_id: str
    dish_name: str
    unit_price: Money
    quantity: int


class StatusChangeOut(Out):
    from_status: OrderStatus | None
    to_status: OrderStatus
    changed_by: str
    changed_at: datetime


class OrderSummary(Out):
    id: uuid.UUID
    restaurant_id: str
    status: OrderStatus
    total: Money
    eta_minutes: int | None
    placed_at: datetime


class OrderOut(OrderSummary):
    delivery_address: str
    items: list[OrderItemOut]
    history: list[StatusChangeOut]
