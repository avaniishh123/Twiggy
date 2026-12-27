import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from sqlalchemy import text

from app.config import get_settings
from app.deps import DbSession
from app.errors import register_error_handlers
from app.routers import (
    auth, cart, conversations, evaluation, groups, orders, personal, profile, restaurants,
)
from app.services.simulator import run_simulator


@asynccontextmanager
async def lifespan(_: FastAPI):
    task = asyncio.create_task(run_simulator()) if get_settings().simulator_enabled else None
    yield
    if task:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Twiggy Commerce API", version="0.1.0", lifespan=lifespan)
register_error_handlers(app)
for module in (auth, evaluation, profile, personal, restaurants, cart, orders, conversations, groups):
    app.include_router(module.router, prefix="/api")


@app.get("/health", tags=["health"])
def health(db: DbSession) -> dict[str, str]:
    db.execute(text("SELECT 1"))
    return {"status": "ok"}
