import secrets
import uuid

from fastapi import APIRouter

from app.config import get_settings
from app.deps import DbSession
from app.errors import ApiError
from app.models import DietPreference, User
from app.schemas import EvalProfileIn, EvalTokenOut
from app.security import create_access_token, hash_password

router = APIRouter(prefix="/eval", tags=["evaluation"])


@router.post("/token")
def create_eval_token(body: EvalProfileIn, db: DbSession) -> EvalTokenOut:
    """A brand new user with this profile, and a token that works here and on /mcp.

    The profile has a city but no street, so delivery times are measured from the city centre.
    """
    if not get_settings().eval_token_enabled:
        raise ApiError(403, "EVAL_DISABLED", "Evaluation tokens are turned off")
    user = User(
        email=f"eval-{uuid.uuid4().hex}@eval.twiggy.invalid", name="Evaluation user",
        password_hash=hash_password(secrets.token_urlsafe(32)),  # nobody knows it: token only
        address=f"City centre, {body.city}", city=body.city,
        diet_preference=DietPreference(
            diet=body.diet, allergens=body.allergens, default_budget=body.budget
        ),
    )
    db.add(user)
    db.commit()
    return EvalTokenOut(token=create_access_token(user.id))
