import enum
import uuid
from datetime import datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import (
    JSON,
    CheckConstraint, DateTime, Enum, ForeignKey, Index, MetaData, Numeric, SmallInteger,
    String, Text, Time, UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.config import get_settings


class Base(DeclarativeBase):
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(column_0_N_label)s",
            "uq": "uq_%(table_name)s_%(column_0_N_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s",
            "pk": "pk_%(table_name)s",
        }
    )
    type_annotation_map = {
        datetime: DateTime(timezone=True),
        Decimal: Numeric(10, 2),
        list[str]: ARRAY(Text),
    }


class Diet(str, enum.Enum):
    """What a user eats."""

    VEG = "veg"
    JAIN = "jain"
    EGGETARIAN = "eggetarian"
    NONVEG = "nonveg"


class FoodType(str, enum.Enum):
    """What a dish is."""

    VEG = "veg"
    EGG = "egg"
    NONVEG = "nonveg"


# The only allergens the dataset records. "fish", for example, is not one of them.
ALLERGENS = ("dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut")
_KNOWN_ALLERGENS = "allergens <@ ARRAY[{}]::text[]".format(", ".join(f"'{a}'" for a in ALLERGENS))


class OrderStatus(str, enum.Enum):
    PLACED = "PLACED"
    ACCEPTED = "ACCEPTED"
    PREPARING = "PREPARING"
    OUT_FOR_DELIVERY = "OUT_FOR_DELIVERY"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"


def _enum(cls: type[enum.Enum], name: str) -> Enum:
    # Stored as text plus a CHECK, which is easier to migrate than a native Postgres enum.
    return Enum(
        cls, name=name, native_enum=False, create_constraint=True, length=20,
        values_callable=lambda e: [m.value for m in e],
    )


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)  # always lower case
    password_hash: Mapped[str] = mapped_column(Text)
    name: Mapped[str] = mapped_column(String(100))
    address: Mapped[str | None] = mapped_column(String(300))
    city: Mapped[str | None] = mapped_column(String(60))
    lat: Mapped[float | None]
    lng: Mapped[float | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())

    diet_preference: Mapped["DietPreference | None"] = relationship(back_populates="user")


class DietPreference(Base):
    __tablename__ = "diet_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    diet: Mapped[Diet] = mapped_column(_enum(Diet, "diet"))
    allergens: Mapped[list[str]] = mapped_column(server_default=text("'{}'"))
    default_budget: Mapped[Decimal | None]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())

    user: Mapped[User] = relationship(back_populates="diet_preference")

    __table_args__ = (
        CheckConstraint("default_budget > 0", name="budget_positive"),
        CheckConstraint(_KNOWN_ALLERGENS, name="known_allergens"),
    )


class Restaurant(Base):
    __tablename__ = "restaurants"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # id from the dataset
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, server_default="")  # untrusted text
    city: Mapped[str] = mapped_column(String(60))
    lat: Mapped[float]
    lng: Mapped[float]
    cuisine: Mapped[str] = mapped_column(String(60))
    price_band: Mapped[int] = mapped_column(SmallInteger)
    rating: Mapped[Decimal] = mapped_column(Numeric(2, 1))
    timezone: Mapped[str] = mapped_column(String(50), server_default="Asia/Kolkata")
    # The dataset's is_open flag: false means closed whatever the opening hours say.
    accepting_orders: Mapped[bool] = mapped_column(server_default=text("true"))

    opening_hours: Mapped[list["OpeningHours"]] = relationship(
        back_populates="restaurant", order_by="(OpeningHours.day_of_week, OpeningHours.opens_at)"
    )
    dishes: Mapped[list["Dish"]] = relationship(back_populates="restaurant")

    __table_args__ = (
        CheckConstraint("rating BETWEEN 0 AND 5", name="rating_range"),
        CheckConstraint("price_band BETWEEN 1 AND 4", name="price_band_range"),
        Index(None, "city", "rating"),
        Index(None, "cuisine"),
    )


class OpeningHours(Base):
    """One opening window. closes_at <= opens_at means it closes the next day."""

    __tablename__ = "opening_hours"

    id: Mapped[int] = mapped_column(primary_key=True)
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id", ondelete="CASCADE"))
    day_of_week: Mapped[int] = mapped_column(SmallInteger)  # 0 = Monday
    opens_at: Mapped[time] = mapped_column(Time)
    closes_at: Mapped[time] = mapped_column(Time)

    restaurant: Mapped[Restaurant] = relationship(back_populates="opening_hours")

    __table_args__ = (
        CheckConstraint("day_of_week BETWEEN 0 AND 6", name="day_range"),
        UniqueConstraint("restaurant_id", "day_of_week", "opens_at"),
    )


class Dish(Base):
    __tablename__ = "dishes"

    id: Mapped[str] = mapped_column(String(40), primary_key=True)  # id from the dataset
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, server_default="")  # untrusted text
    category: Mapped[str] = mapped_column(String(80))  # not in the dataset, see scripts/seed.py
    food_type: Mapped[FoodType] = mapped_column(_enum(FoodType, "food_type"))
    jain_friendly: Mapped[bool]
    spice_level: Mapped[int] = mapped_column(SmallInteger)
    # An empty list means "none of the recorded allergens". NULL means "not known", and the
    # guardrails refuse such a dish to anyone with an allergy. No default, so it is never guessed.
    allergens: Mapped[list[str] | None]
    price: Mapped[Decimal]
    prep_minutes: Mapped[int] = mapped_column(SmallInteger)
    rating: Mapped[Decimal | None] = mapped_column(Numeric(2, 1))
    is_available: Mapped[bool] = mapped_column(server_default=text("true"))

    restaurant: Mapped[Restaurant] = relationship(back_populates="dishes")

    __table_args__ = (
        CheckConstraint(_KNOWN_ALLERGENS, name="known_allergens"),
        CheckConstraint("price > 0", name="price_positive"),
        CheckConstraint("prep_minutes >= 0", name="prep_not_negative"),
        CheckConstraint("spice_level BETWEEN 0 AND 5", name="spice_range"),
        CheckConstraint("rating BETWEEN 0 AND 5", name="rating_range"),
        Index(None, "restaurant_id", "category"),
        Index(None, "price"),
    )


class Cart(Base):
    __tablename__ = "carts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # unique = one cart per user, enforced by the database
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True
    )
    # Null only while the cart is empty. This single column is the one-restaurant rule.
    restaurant_id: Mapped[str | None] = mapped_column(ForeignKey("restaurants.id"))
    # What the user agreed to spend on this cart, when it differs from their profile.
    budget: Mapped[Decimal | None]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())

    restaurant: Mapped[Restaurant | None] = relationship()
    items: Mapped[list["CartItem"]] = relationship(
        back_populates="cart", cascade="all, delete-orphan", order_by="CartItem.id"
    )

    __table_args__ = (CheckConstraint("budget > 0", name="budget_positive"),)


class CartItem(Base):
    __tablename__ = "cart_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    cart_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("carts.id", ondelete="CASCADE"))
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"))
    quantity: Mapped[int] = mapped_column(SmallInteger)

    cart: Mapped[Cart] = relationship(back_populates="items")
    dish: Mapped[Dish] = relationship()

    __table_args__ = (
        UniqueConstraint("cart_id", "dish_id"),
        CheckConstraint("quantity BETWEEN 1 AND 20", name="quantity_range"),
    )


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id"))
    status: Mapped[OrderStatus] = mapped_column(_enum(OrderStatus, "order_status"))
    subtotal: Mapped[Decimal]
    taxes: Mapped[Decimal]
    delivery_fee: Mapped[Decimal]
    total: Mapped[Decimal]
    delivery_address: Mapped[str] = mapped_column(String(300))
    eta_minutes: Mapped[int | None] = mapped_column(SmallInteger)
    placed_at: Mapped[datetime]
    status_updated_at: Mapped[datetime]

    restaurant: Mapped[Restaurant] = relationship()
    items: Mapped[list["OrderItem"]] = relationship(
        cascade="all, delete-orphan", order_by="OrderItem.id"
    )
    history: Mapped[list["OrderStatusHistory"]] = relationship(
        cascade="all, delete-orphan", order_by="OrderStatusHistory.id"
    )

    __table_args__ = (
        Index(None, "user_id", "placed_at"),
        # The simulator only looks for orders that are still moving.
        Index(
            "ix_orders_active", "status_updated_at",
            postgresql_where=text("status NOT IN ('DELIVERED', 'CANCELLED')"),
        ),
        CheckConstraint("total = subtotal + taxes + delivery_fee", name="total_adds_up"),
    )

    @property
    def restaurant_name(self) -> str:
        return self.restaurant.name

    @property
    def estimated_delivery_at(self) -> datetime | None:
        if self.eta_minutes is None or self.status == OrderStatus.CANCELLED:
            return None
        return self.placed_at + timedelta(minutes=self.eta_minutes)

    @property
    def can_cancel(self) -> bool:
        cutoff = get_settings().cancel_cutoff_status
        return self.status.value in ("PLACED", cutoff)


class OrderItem(Base):
    """Name and price are copied, so later menu changes never rewrite an old order."""

    __tablename__ = "order_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("orders.id", ondelete="CASCADE"), index=True
    )
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id"))
    dish_name: Mapped[str] = mapped_column(String(200))
    unit_price: Mapped[Decimal]
    quantity: Mapped[int] = mapped_column(SmallInteger)

    __table_args__ = (CheckConstraint("quantity > 0", name="quantity_positive"),)


class OrderStatusHistory(Base):
    __tablename__ = "order_status_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("orders.id", ondelete="CASCADE"), index=True
    )
    from_status: Mapped[OrderStatus | None] = mapped_column(_enum(OrderStatus, "from_status"))
    to_status: Mapped[OrderStatus] = mapped_column(_enum(OrderStatus, "to_status"))
    changed_by: Mapped[str] = mapped_column(String(20))  # user | simulator
    changed_at: Mapped[datetime]


class OrderConfirmation(Base):
    """Permission to place one exact cart once. Only hashes are stored, never the ids themselves."""

    __tablename__ = "order_confirmations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    cart_fingerprint: Mapped[str] = mapped_column(String(64))
    # Set when a high-value order was refused once and is waiting for the second yes.
    additional_token_hash: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    consumed_at: Mapped[datetime | None]
    # unique = one confirmation can never point at two orders, enforced by the database
    order_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("orders.id"), unique=True)

    __table_args__ = (
        CheckConstraint("(consumed_at IS NULL) = (order_id IS NULL)", name="consumed_with_order"),
    )


class Conversation(Base):
    """One chat with Genie. Confirmation ids are never stored here."""

    __tablename__ = "conversations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))
    messages: Mapped[list] = mapped_column(JSONB)  # what the person sees
    # What the language model gets. json and not jsonb, because the order of the keys must stay the same
    transcript: Mapped[list] = mapped_column(JSON)
    version: Mapped[int] = mapped_column(default=1)  # goes up with every save
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())

    __table_args__ = (Index(None, "user_id", "updated_at"),)


class GroupOrder(Base):
    """A list that friends fill through a shared link. The host puts it in their own cart at the end."""

    __tablename__ = "group_orders"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(32), unique=True)  # random, whoever has it can join
    host_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    restaurant_id: Mapped[str] = mapped_column(ForeignKey("restaurants.id", ondelete="CASCADE"))
    created_at: Mapped[datetime]
    expires_at: Mapped[datetime]
    closed_at: Mapped[datetime | None]

    host: Mapped[User] = relationship()
    restaurant: Mapped[Restaurant] = relationship()
    picks: Mapped[list["GroupPick"]] = relationship(
        cascade="all, delete-orphan", order_by="GroupPick.id"
    )


class GroupPick(Base):
    """One dish that one person wants."""

    __tablename__ = "group_picks"

    id: Mapped[int] = mapped_column(primary_key=True)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("group_orders.id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    dish_id: Mapped[str] = mapped_column(ForeignKey("dishes.id", ondelete="CASCADE"))
    quantity: Mapped[int] = mapped_column(SmallInteger)

    user: Mapped[User] = relationship()
    dish: Mapped[Dish] = relationship()

    __table_args__ = (
        UniqueConstraint("group_id", "user_id", "dish_id"),
        CheckConstraint("quantity BETWEEN 1 AND 20", name="quantity_range"),
    )
