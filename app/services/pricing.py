"""The only place that turns dish prices into a bill."""

from dataclasses import dataclass
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal

from app.config import get_settings

PAISA = Decimal("0.01")


@dataclass(frozen=True)
class Quote:
    subtotal: Decimal
    taxes: Decimal
    delivery_fee: Decimal

    @property
    def total(self) -> Decimal:
        return self.subtotal + self.taxes + self.delivery_fee


def quote(subtotal: Decimal) -> Quote:
    s = get_settings()
    if not subtotal:
        return Quote(Decimal(0), Decimal(0), Decimal(0))
    taxes = (subtotal * s.tax_percent / 100).quantize(PAISA, ROUND_HALF_UP)
    return Quote(Decimal(subtotal), taxes, s.delivery_fee)


def max_subtotal(budget: Decimal) -> Decimal:
    """The most a dish can cost so that ordering one still fits the budget after tax and fee."""
    s = get_settings()
    return ((budget - s.delivery_fee) / (1 + s.tax_percent / 100)).quantize(PAISA, ROUND_FLOOR)
