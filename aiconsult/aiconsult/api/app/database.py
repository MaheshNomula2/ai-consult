from __future__ import annotations

import os
from collections.abc import Generator
from typing import Any
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import StaticPool


def _database_url() -> str:
    if os.getenv("APP_TESTING") == "1":
        return "sqlite://"
    url = os.getenv("DATABASE_URL", "sqlite:///./aiconsult.db")
    if url.startswith("mysql://"):
        url = "mysql+pymysql://" + url[len("mysql://"):]
    return url


def _engine_configuration(url: str) -> tuple[Any, dict[str, Any]]:
    """Translate URL options into arguments supported by the selected DB driver."""
    if url.startswith("mysql://"):
        url = "mysql+pymysql://" + url[len("mysql://"):]
    parsed = make_url(url)
    connect_args: dict[str, Any] = {"check_same_thread": False} if parsed.drivername.startswith("sqlite") else {}
    if parsed.drivername == "mysql+pymysql" and "ssl" in parsed.query:
        ssl_value = str(parsed.query["ssl"]).strip().lower()
        parsed = parsed.difference_update_query(["ssl"])
        if ssl_value in {"1", "true", "yes", "required"}:
            # The managed DSN's ssl=true is not a PyMySQL-supported value itself.
            # Require certificate validation rather than silently downgrading TLS.
            connect_args["ssl"] = {"check_hostname": True, "verify_mode": "required"}
    return parsed, connect_args


DATABASE_URL = _database_url()
_engine_url, _connect_args = _engine_configuration(DATABASE_URL)
_pool_args = {"poolclass": StaticPool} if DATABASE_URL == "sqlite://" else {}
engine = create_engine(
    _engine_url,
    pool_pre_ping=True,
    pool_recycle=240,
    connect_args=_connect_args,
    **_pool_args,
)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_database() -> None:
    # Idempotent, additive initial schema. Future schema changes go in api/migrations.
    from api.app import models  # noqa: F401
    Base.metadata.create_all(bind=engine)


def reset_engine_for_tests(url: str = "sqlite://") -> None:
    """Test helper: replace the engine before app startup in isolated tests only."""
    global engine, SessionLocal
    engine.dispose()
    args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    engine = create_engine(url, connect_args=args, pool_pre_ping=True, **({"poolclass": StaticPool} if url == "sqlite://" else {}))
    SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
