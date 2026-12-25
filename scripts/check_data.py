"""Check database data counts"""
from sqlalchemy import create_engine, text
from app.config import get_settings

engine = create_engine(get_settings().database_url)

with engine.connect() as conn:
    restaurants = conn.execute(text('SELECT COUNT(*) FROM restaurants')).scalar()
    dishes = conn.execute(text('SELECT COUNT(*) FROM dishes')).scalar()
    opening_hours = conn.execute(text('SELECT COUNT(*) FROM opening_hours')).scalar()
    
    print(f"{restaurants},{dishes},{opening_hours}")
