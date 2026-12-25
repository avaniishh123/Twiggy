# Commerce API. Build from this folder: docker build -t twiggy-api .
FROM python:3.12-slim
WORKDIR /srv
ENV PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini .
COPY alembic alembic
COPY app app
COPY data data
COPY scripts/__init__.py scripts/seed.py scripts/
RUN useradd --no-create-home twiggy
USER twiggy
EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && python -m scripts.seed && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
