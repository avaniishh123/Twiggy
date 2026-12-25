import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from app.config import get_settings
from app.deps import CurrentUser, DbSession, Now
from app.errors import ApiError
from app.models import Order, OrderStatus
from app.schemas import OrderOut, OrderSummary, Page, PlaceOrderIn, PreviewIn, PreviewOut
from app.services import orders as service

router = APIRouter(prefix="/orders", tags=["orders"])


@router.post("/preview", response_model=PreviewOut)
def preview_order(user: CurrentUser, db: DbSession, now: Now, body: PreviewIn | None = None):
    """Checks and prices the cart and returns a confirmation id. Places nothing."""
    return service.preview_order(db, user, now, body.budget if body else None)


@router.post("", status_code=201, response_model=OrderOut)
def place_order(body: PlaceOrderIn, user: CurrentUser, db: DbSession, now: Now):
    """The only way to create an order, and it needs a confirmation id from the preview."""
    return service.place_order(
        db, user, now, body.confirmation_id, body.additional_confirmation_id
    )


@router.get("", response_model=Page[OrderSummary])
def list_orders(
    user: CurrentUser, db: DbSession,
    status: OrderStatus | None = None,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
):
    where = [Order.user_id == user.id] + ([Order.status == status] if status else [])
    rows = db.scalars(
        select(Order).where(*where).order_by(Order.placed_at.desc(), Order.id)
        .limit(page_size).offset((page - 1) * page_size)
    ).all()
    total = db.scalar(select(func.count(Order.id)).where(*where))
    return {"items": rows, "total": total, "page": page, "page_size": page_size}


@router.get("/{order_id}", response_model=OrderOut)
def get_order(order_id: uuid.UUID, user: CurrentUser, db: DbSession):
    return service.get_order(db, user, order_id)


@router.post("/{order_id}/cancel", response_model=OrderOut)
def cancel_order(order_id: uuid.UUID, user: CurrentUser, db: DbSession, now: Now):
    return service.cancel_order(db, user, order_id, now)


@router.post("/{order_id}/advance", response_model=OrderOut)
def advance_order(order_id: uuid.UUID, user: CurrentUser, db: DbSession, now: Now):
    """Simulator on demand: one step forward, without waiting for the timer."""
    if not get_settings().simulator_manual_advance:
        raise ApiError(403, "SIMULATOR_DISABLED", "Manual advance is turned off")
    order = service.get_order(db, user, order_id, lock=True)
    step = service.NEXT_STEP.get(order.status)
    if step is None:
        raise ApiError(409, "INVALID_TRANSITION", f"Order is already {order.status.value}")
    service.change_status(order, step, "simulator", now)
    db.commit()
    return order
