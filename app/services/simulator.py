"""Pretends to be the kitchen and the rider: moves active orders one step at a time."""

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.config import get_settings
from app.db import SessionLocal
from app.models import Order
from app.services.orders import NEXT_STEP, change_status

log = logging.getLogger(__name__)


def advance_due_orders(now: datetime) -> int:
    """Move every order that has waited long enough one step forward. Returns how many moved."""
    cutoff = now - timedelta(seconds=get_settings().simulator_step_seconds)
    with SessionLocal.begin() as db:
        orders = db.scalars(
            select(Order)
            .where(Order.status.in_(NEXT_STEP), Order.status_updated_at <= cutoff)
            .order_by(Order.status_updated_at)
            .limit(500)
            # Two API processes never move the same order, and a cancel in progress is not blocked.
            .with_for_update(skip_locked=True)
        ).all()
        for order in orders:
            change_status(order, NEXT_STEP[order.status], "simulator", now)
        return len(orders)


async def run_simulator() -> None:
    while True:
        await asyncio.sleep(get_settings().simulator_tick_seconds)
        try:
            await asyncio.to_thread(advance_due_orders, datetime.now(timezone.utc))
        except Exception:
            # One bad tick (say, a database restart) must not stop the simulator for good.
            log.exception("Simulator tick failed")
