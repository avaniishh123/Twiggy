"""Diet, allergen and budget rules. Every path that can lead to an order goes through here.

Each rule exists twice: as SQL, to filter searches and menus, and as Python, to refuse one dish.
tests/test_guardrails.py checks that both give the same answer for every dish in the dataset.
"""

from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import ColumnElement, cast, literal
from sqlalchemy.dialects.postgresql import ARRAY, TEXT

from app.errors import ApiError
from app.models import Diet, Dish, FoodType, User

_EATS = {
    Diet.VEG: {FoodType.VEG},
    Diet.JAIN: {FoodType.VEG},  # and the dish must be marked Jain-friendly, see below
    Diet.EGGETARIAN: {FoodType.VEG, FoodType.EGG},
    Diet.NONVEG: set(FoodType),
}


def allowed_for(diet: Diet) -> ColumnElement[bool]:
    """Dishes that a person with this diet can eat."""
    if diet == Diet.NONVEG:
        return literal(True)
    allowed = Dish.food_type.in_(_EATS[diet])
    return allowed & Dish.jain_friendly if diet == Diet.JAIN else allowed


def free_from(allergens: list[str]) -> ColumnElement[bool]:
    """NULL allergens means "not known". NULL makes this NULL, so WHERE leaves the dish out."""
    return ~Dish.allergens.overlap(cast(allergens, ARRAY(TEXT)))


@dataclass(frozen=True)
class Restrictions:
    """What the signed-in user declared. Never built from anything a client sends."""

    diet: Diet | None
    allergens: tuple[str, ...]
    default_budget: Decimal | None

    @classmethod
    def of(cls, user: User) -> "Restrictions":
        p = user.diet_preference
        return cls(p.diet, tuple(p.allergens), p.default_budget) if p else cls(None, (), None)

    def conditions(self) -> list[ColumnElement[bool]]:
        found = [allowed_for(self.diet)] if self.diet else []
        return found + ([free_from(list(self.allergens))] if self.allergens else [])

    def check_dish(self, dish: Dish) -> None:
        if self.allergens:
            details = {"dish_id": dish.id, "your_allergens": list(self.allergens)}
            if dish.allergens is None:
                raise ApiError(
                    409, "ALLERGEN_CONFLICT",
                    f"{dish.name} has no allergen information, so it cannot be confirmed safe "
                    "for your allergies", details | {"reason": "ALLERGENS_UNKNOWN"},
                )
            if clash := sorted(set(dish.allergens) & set(self.allergens)):
                raise ApiError(
                    409, "ALLERGEN_CONFLICT",
                    f"{dish.name} contains {', '.join(clash)}, which you are allergic to",
                    details | {"reason": "CONTAINS_ALLERGEN", "conflicting_allergens": clash},
                )
        if self.diet:
            not_jain = self.diet == Diet.JAIN and not dish.jain_friendly
            if dish.food_type not in _EATS[self.diet] or not_jain:
                what = "is not Jain-friendly" if not_jain else f"is {dish.food_type.value}"
                raise ApiError(
                    409, "DIETARY_RESTRICTION",
                    f"{dish.name} {what}, and your diet is {self.diet.value}",
                    {"dish_id": dish.id, "your_diet": self.diet.value,
                     "food_type": dish.food_type.value, "jain_friendly": dish.jain_friendly},
                )


def check_budget(total: Decimal, budget: Decimal | None) -> None:
    if budget is not None and total > budget:
        raise ApiError(
            409, "BUDGET_EXCEEDED", f"The total would be ₹{total}, above the budget of ₹{budget}",
            {"total": float(total), "budget": float(budget), "over_by": float(total - budget)},
        )
