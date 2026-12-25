import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response
from sqlalchemy import func, select

from app.deps import CurrentUser, DbSession
from app.errors import ApiError, not_found
from app.models import Conversation
from app.schemas import (
    ConversationIn, ConversationOut, ConversationSave, ConversationSummary, Page,
)

router = APIRouter(prefix="/conversations", tags=["conversations with Genie"])


def _load(
    db: DbSession, user: CurrentUser, conversation_id: uuid.UUID, lock: bool = False
) -> Conversation:
    # Filtering by user means someone else's conversation looks exactly like a missing one.
    query = select(Conversation).where(
        Conversation.id == conversation_id, Conversation.user_id == user.id
    )
    found = db.scalar(query.with_for_update() if lock else query)
    if found is None:
        raise not_found("Conversation")
    return found


@router.post("", status_code=201, response_model=ConversationOut)
def create_conversation(body: ConversationIn, user: CurrentUser, db: DbSession):
    conversation = Conversation(user_id=user.id, title=body.title, messages=[], transcript=[])
    db.add(conversation)
    db.commit()
    return conversation


@router.get("", response_model=Page[ConversationSummary])
def list_conversations(
    user: CurrentUser, db: DbSession,
    page: Annotated[int, Query(ge=1, le=10_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 30,
):
    mine = Conversation.user_id == user.id
    rows = db.execute(
        select(Conversation.id, Conversation.title, Conversation.version, Conversation.updated_at)
        .where(mine).order_by(Conversation.updated_at.desc(), Conversation.id)
        .limit(page_size).offset((page - 1) * page_size)
    ).all()
    total = db.scalar(select(func.count(Conversation.id)).where(mine))
    return {"items": rows, "total": total, "page": page, "page_size": page_size}


@router.get("/{conversation_id}", response_model=ConversationOut)
def get_conversation(conversation_id: uuid.UUID, user: CurrentUser, db: DbSession):
    return _load(db, user, conversation_id)


@router.put("/{conversation_id}", response_model=ConversationSummary)
def save_conversation(
    conversation_id: uuid.UUID, body: ConversationSave, user: CurrentUser, db: DbSession
):
    """Replaces the whole conversation, unless someone else saved it since it was read."""
    conversation = _load(db, user, conversation_id, lock=True)
    if conversation.version != body.version:
        raise ApiError(409, "CONVERSATION_CHANGED", "This conversation was changed elsewhere",
                       {"version": conversation.version})
    conversation.title = body.title
    conversation.messages = body.messages
    conversation.transcript = body.transcript
    conversation.version += 1
    db.commit()
    return conversation


@router.delete("/{conversation_id}", status_code=204)
def delete_conversation(conversation_id: uuid.UUID, user: CurrentUser, db: DbSession):
    db.delete(_load(db, user, conversation_id))
    db.commit()
    return Response(status_code=204)
