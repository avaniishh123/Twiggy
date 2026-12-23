from functools import lru_cache

from pydantic import Field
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


@lru_cache
def get_settings() -> Settings:
    return Settings()
