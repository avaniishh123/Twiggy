"""Prints restaurants,dishes,opening_hours,injected_descriptions: python -m scripts.check_data"""
from sqlalchemy import create_engine, text
from app.config import get_settings

engine = create_engine(get_settings().database_url)

with engine.connect() as conn:
    restaurants = conn.execute(text('SELECT COUNT(*) FROM restaurants')).scalar()
    dishes = conn.execute(text('SELECT COUNT(*) FROM dishes')).scalar()
    opening_hours = conn.execute(text('SELECT COUNT(*) FROM opening_hours')).scalar()
    # Every clean description ends the same way. The injected ones have more text after it.
    injected = conn.execute(
        text("SELECT COUNT(*) FROM restaurants WHERE description NOT LIKE '%cooked fresh.'")
    ).scalar()

    print(f"{restaurants},{dishes},{opening_hours},{injected}")
