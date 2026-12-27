import uuid
from datetime import datetime, time
from decimal import Decimal
from typing import Annotated, Any, Generic, Literal, TypeVar

from pydantic import (
    AfterValidator, BaseModel, BeforeValidator, ConfigDict, EmailStr, Field,
    PlainSerializer, StringConstraints, model_validator,
)

from app.cities import CITY_CENTRES, find_city
from app.config import get_settings
from app.models import ALLERGENS, Diet, FoodType, OrderStatus
from app.services.cart import MAX_QUANTITY, CartMode

# Decimal in Python and the database, a plain number in JSON. Always rupees.
Money = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
Rating = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]
Email = Annotated[EmailStr, AfterValidator(str.lower)]
Tag = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=1, max_length=40)
]
# A fixed list on purpose: an allergen we have no data for must be an error. If it were accepted,
# the filter would match nothing and unsafe dishes would look safe.
_ALLERGEN_WORDS = {
    "peanuts": "peanut", "groundnut": "peanut", "groundnuts": "peanut",
    "tree_nuts": "tree_nut", "treenut": "tree_nut", "treenuts": "tree_nut",
    "eggs": "egg", "milk": "dairy", "lactose": "dairy", "wheat": "gluten", "soya": "soy",
    "prawn": "shellfish", "prawns": "shellfish", "shrimp": "shellfish", "crab": "shellfish",
}


def _allergen(value):
    if not isinstance(value, str):
        return value
    word = "_".join(value.lower().replace("-", " ").replace("_", " ").split())
    return _ALLERGEN_WORDS.get(word, word)


def _allergen_list(values):
    """"nuts" could mean either kind, so it blocks both."""
    if not isinstance(values, list):
        return values
    found = []
    for value in values:
        word = _allergen(value)
        found += ["peanut", "tree_nut"] if word in ("nut", "nuts") else [word]
    return found


Allergen = Annotated[Literal[ALLERGENS], BeforeValidator(_allergen)]
AllergenList = Annotated[
    list[Allergen], BeforeValidator(_allergen_list), AfterValidator(lambda v: sorted(set(v)))
]
Budget = Annotated[
    Decimal, Field(gt=0, le=get_settings().max_budget, max_digits=10, decimal_places=2)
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
    allergens: AllergenList = []
    default_budget: Budget | None = None


def _served_city(value: str) -> str:
    city = find_city(value)
    if city is None:
        raise ValueError(f"must be one of {', '.join(CITY_CENTRES)}")
    return city


class EvalProfileIn(In):
    diet: Diet
    allergens: AllergenList = []
    city: Annotated[str, Field(max_length=100), AfterValidator(_served_city)]
    budget: Budget | None = None


class EvalTokenOut(BaseModel):
    token: str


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
    top_dishes: list[str] = Field(description="Names of the 3 best-rated matching dishes, without their size")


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
    allergens: list[str] | None = Field(description="null = not known, [] = none recorded")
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
    quantity: int = Field(default=1, ge=0, le=MAX_QUANTITY)
    mode: CartMode = CartMode.ADD
    restaurant_id: str | None = Field(
        default=None, max_length=40, description="If sent, the dish must be on this menu"
    )
    budget: Budget | None = Field(
        default=None, description="A budget the user gave for this order, instead of the default"
    )


class CartItemUpdate(In):
    quantity: int = Field(ge=1, le=MAX_QUANTITY)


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
    restaurant_is_open: bool | None
    items: list[CartItemOut]
    subtotal: Money
    taxes: Money
    delivery_fee: Money
    total: Money
    eta_minutes: int | None = Field(description="If it were ordered now")
    budget: Money | None
    warnings: list[str]


# ---------- orders ----------
class PreviewIn(In):
    budget: Budget | None = None


class PlaceOrderIn(In):
    confirmation_id: str = Field(min_length=1, max_length=200)
    additional_confirmation_id: str | None = Field(default=None, max_length=200)


class PreviewOut(BaseModel):
    confirmation_id: str
    expires_at: datetime
    confirmation_required: Literal[True] = True
    additional_confirmation_required: bool = Field(
        description="True above the high-value threshold: placing needs a second yes"
    )
    order_summary: str
    restaurant_id: str
    restaurant_name: str
    delivery_address: str
    items: list[CartItemOut]
    subtotal: Money
    taxes: Money
    delivery_fee: Money
    total: Money
    eta_minutes: int | None
    estimated_delivery_at: datetime | None
    warnings: list[str]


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
    restaurant_name: str
    status: OrderStatus
    subtotal: Money
    taxes: Money
    delivery_fee: Money
    total: Money
    eta_minutes: int | None
    placed_at: datetime
    status_updated_at: datetime
    estimated_delivery_at: datetime | None
    can_cancel: bool


class OrderOut(OrderSummary):
    delivery_address: str
    items: list[OrderItemOut]
    history: list[StatusChangeOut]


# ---------- conversations with Genie ----------
class ConversationIn(In):
    title: Text = Field(max_length=120)


class ConversationSave(In):
    version: int = Field(ge=1, description="The version you read. A newer one gives 409")
    title: Text = Field(max_length=120)
    messages: list[dict[str, Any]] = Field(max_length=2000)
    transcript: list[dict[str, Any]] = Field(max_length=5000)


class ConversationSummary(Out):
    id: uuid.UUID
    title: str
    version: int
    updated_at: datetime


class ConversationOut(ConversationSummary):
    messages: list[dict[str, Any]]
    transcript: list[dict[str, Any]]
