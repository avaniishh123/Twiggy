from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.deps import DbSession
from app.errors import ApiError
from app.models import User
from app.schemas import LoginIn, SignupIn, TokenOut
from app.security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/signup", status_code=201)
def signup(body: SignupIn, db: DbSession) -> TokenOut:
    user = User(email=body.email, name=body.name, password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.commit()  # the unique index decides, so two signups at once cannot both win
    except IntegrityError:
        raise ApiError(409, "EMAIL_TAKEN", "An account with this email already exists") from None
    return TokenOut(access_token=create_access_token(user.id))


@router.post("/login")
def login(body: LoginIn, db: DbSession) -> TokenOut:
    user = db.scalar(select(User).where(User.email == body.email))
    if not verify_password(body.password, user.password_hash if user else None):
        raise ApiError(401, "INVALID_CREDENTIALS", "Email or password is wrong")
    return TokenOut(access_token=create_access_token(user.id))
