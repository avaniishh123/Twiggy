"""group orders: only new tables, nothing that exists changes

Revision ID: a41d7c90e5b3
Revises: 8f2d3b61c7a9
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = 'a41d7c90e5b3'
down_revision: Union[str, Sequence[str], None] = '8f2d3b61c7a9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'group_orders',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('code', sa.String(length=32), nullable=False),
        sa.Column('host_id', sa.Uuid(), nullable=False),
        sa.Column('restaurant_id', sa.String(length=40), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('closed_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['host_id'], ['users.id'], name=op.f('fk_group_orders_host_id'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['restaurant_id'], ['restaurants.id'], name=op.f('fk_group_orders_restaurant_id'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_group_orders')),
        sa.UniqueConstraint('code', name=op.f('uq_group_orders_code')),
    )
    op.create_index(op.f('ix_group_orders_host_id'), 'group_orders', ['host_id'])
    op.create_table(
        'group_picks',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('group_id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('dish_id', sa.String(length=40), nullable=False),
        sa.Column('quantity', sa.SmallInteger(), nullable=False),
        sa.CheckConstraint('quantity BETWEEN 1 AND 20', name=op.f('ck_group_picks_quantity_range')),
        sa.ForeignKeyConstraint(['dish_id'], ['dishes.id'], name=op.f('fk_group_picks_dish_id'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['group_id'], ['group_orders.id'], name=op.f('fk_group_picks_group_id'), ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_group_picks_user_id'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_group_picks')),
        sa.UniqueConstraint('group_id', 'user_id', 'dish_id', name=op.f('uq_group_picks_group_id_user_id_dish_id')),
    )
    op.create_index(op.f('ix_group_picks_user_id'), 'group_picks', ['user_id'])


def downgrade() -> None:
    op.drop_table('group_picks')
    op.drop_table('group_orders')
