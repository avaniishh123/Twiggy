"""order confirmations, order bill, cart budget, unknown allergens

Revision ID: 5c1e7a90b2d4
Revises: 098ea3d661f3
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = '5c1e7a90b2d4'
down_revision: Union[str, Sequence[str], None] = '098ea3d661f3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

MONEY = sa.Numeric(precision=10, scale=2)


def upgrade() -> None:
    op.create_table(
        'order_confirmations',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('cart_fingerprint', sa.String(length=64), nullable=False),
        sa.Column('additional_token_hash', sa.String(length=64), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('consumed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('order_id', sa.Uuid(), nullable=True),
        sa.CheckConstraint('(consumed_at IS NULL) = (order_id IS NULL)', name=op.f('ck_order_confirmations_consumed_with_order')),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], name=op.f('fk_order_confirmations_order_id')),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_order_confirmations_user_id'), ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_order_confirmations')),
        sa.UniqueConstraint('order_id', name=op.f('uq_order_confirmations_order_id')),
        sa.UniqueConstraint('token_hash', name=op.f('uq_order_confirmations_token_hash')),
    )
    op.create_index(op.f('ix_order_confirmations_user_id'), 'order_confirmations', ['user_id'])

    # Orders placed before this had no tax or fee, so their subtotal is their total.
    for name in ('subtotal', 'taxes', 'delivery_fee'):
        op.add_column('orders', sa.Column(name, MONEY, nullable=True))
    op.execute("UPDATE orders SET subtotal = total, taxes = 0, delivery_fee = 0")
    for name in ('subtotal', 'taxes', 'delivery_fee'):
        op.alter_column('orders', name, nullable=False)
    op.create_check_constraint(op.f('ck_orders_total_adds_up'), 'orders', 'total = subtotal + taxes + delivery_fee')

    op.add_column('carts', sa.Column('budget', MONEY, nullable=True))
    op.create_check_constraint(op.f('ck_carts_budget_positive'), 'carts', 'budget > 0')

    # NULL now means "not known". The old default silently meant "contains none".
    op.alter_column('dishes', 'allergens', nullable=True, server_default=None)


def downgrade() -> None:
    # Fails on purpose if a dish has unknown allergens: '{}' would wrongly call it safe.
    op.alter_column('dishes', 'allergens', nullable=False, server_default=sa.text("'{}'"))
    op.drop_constraint(op.f('ck_carts_budget_positive'), 'carts', type_='check')
    op.drop_column('carts', 'budget')
    op.drop_constraint(op.f('ck_orders_total_adds_up'), 'orders', type_='check')
    for name in ('delivery_fee', 'taxes', 'subtotal'):
        op.drop_column('orders', name)
    op.drop_table('order_confirmations')
