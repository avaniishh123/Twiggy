from fastapi import APIRouter, Response

from app.deps import CurrentUser, DbSession
from app.errors import not_found
from app.models import DietPreference
from app.schemas import DietPreferenceIn, DietPreferenceOut, ProfileOut, ProfilePatch

router = APIRouter(prefix="/me", tags=["profile"])


@router.get("", response_model=ProfileOut)
def get_profile(user: CurrentUser):
    return user


@router.patch("", response_model=ProfileOut)
def update_profile(body: ProfilePatch, user: CurrentUser, db: DbSession):
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.commit()
    return user


@router.get("/diet-preferences", response_model=DietPreferenceOut)
def get_diet_preferences(user: CurrentUser):
    if user.diet_preference is None:
        raise not_found("Diet preference")
    return user.diet_preference


@router.put("/diet-preferences", response_model=DietPreferenceOut)
def set_diet_preferences(body: DietPreferenceIn, user: CurrentUser, db: DbSession):
    """Creates or fully replaces, so sending the same body twice is safe."""
    values = body.model_dump() | {"allergens": sorted(set(body.allergens))}
    pref = db.merge(DietPreference(user_id=user.id, **values))
    db.commit()
    return pref


@router.delete("/diet-preferences", status_code=204)
def delete_diet_preferences(user: CurrentUser, db: DbSession):
    if user.diet_preference is not None:
        db.delete(user.diet_preference)
        db.commit()
    return Response(status_code=204)
