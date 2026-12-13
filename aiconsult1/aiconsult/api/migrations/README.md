# Schema migration history

`001_initial_schema` is applied idempotently by `Base.metadata.create_all()` on startup. It creates `articles`, `chunks`, `escalations`, `audit_events`, and `scope_runs`; it does not drop or overwrite existing rows. Future migrations must be additive, versioned, and tested on SQLite plus the managed MySQL-compatible database before deployment. Startup database initialization is safe to repeat and seed data is inserted only when no article exists.
