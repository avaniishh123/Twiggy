from datetime import datetime, timezone
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.db import get_db
from app.errors import ApiError
from app.models import User
from app.security import read_access_token

DbSession = Annotated[Session, Depends(get_db)]
_bearer = HTTPBearer(auto_error=False)


def get_current_user(
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> User:
    user_id = read_access_token(credentials.credentials) if credentials else None
    user = db.get(User, user_id) if user_id else None
    if user is None:
        raise ApiError(401, "UNAUTHENTICATED", "Missing, invalid or expired token")
    return user


def get_now() -> datetime:
    """The clock, as a dependency, so tests can set the time."""
    return datetime.now(timezone.utc)


CurrentUser = Annotated[User, Depends(get_current_user)]
Now = Annotated[datetime, Depends(get_now)]
