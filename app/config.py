from decimal import Decimal
from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    database_url: str
    # No default on purpose: the app must refuse to start without a real secret.
    jwt_secret: str = Field(min_length=32)
    access_token_minutes: int = Field(default=1440, gt=0)

    simulator_enabled: bool = True
    simulator_step_seconds: int = Field(default=30, ge=0)
    simulator_tick_seconds: float = Field(default=5, gt=0)
    simulator_manual_advance: bool = True

    avg_speed_kmph: float = Field(default=20, gt=0)
    road_factor: float = Field(default=1.3, ge=1)

    # The dataset has no taxes or fees, so both are zero until someone sets them.
    tax_percent: Decimal = Field(default=Decimal(0), ge=0, le=100)
    delivery_fee: Decimal = Field(default=Decimal(0), ge=0, decimal_places=2)
    max_budget: Decimal = Field(default=Decimal(100_000), gt=0)

    confirmation_ttl_seconds: int = Field(default=300, gt=0, le=3600)
    # An order above this needs a second, separate confirmation.
    high_value_threshold: Decimal = Field(default=Decimal(2000), gt=0)
    # The last status in which a user can still cancel. Cooking starts at PREPARING.
    cancel_cutoff_status: Literal["PLACED", "ACCEPTED"] = "ACCEPTED"

    # POST /api/eval/token, which the automated tests need. Turn off in real production.
    eval_token_enabled: bool = True
    # The seed script makes the public demo accounts from the README. Only for demos.
    demo_accounts: bool = False

    @field_validator("database_url")
    @classmethod
    def use_our_driver(cls, url: str) -> str:
        """Hosts hand out postgres:// or postgresql://, which SQLAlchemy opens with another driver."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
