"""Initial schema is applied by api.app.database.init_database().

The migration creates tables with SQLAlchemy metadata and is safe to rerun;
it intentionally does not delete or rewrite existing records.
"""
REVISION = "001_initial_schema"
TABLES = ("articles", "chunks", "escalations", "audit_events", "scope_runs")
