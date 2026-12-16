"""Additive schema upgrades for databases created by earlier versions.

`Base.metadata.create_all` creates missing tables but never adds columns to
tables that already exist. Each step here only ADDS nullable columns and
fills them with the value the code would otherwise assume, so it is safe to
run on every start-up and never removes or rewrites existing data.

A real migration tool (Alembic) is still recommended before production;
see docs/AUDIT_2026-12.md.
"""

from __future__ import annotations

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine

# table -> [(column, sqlite type, postgres type)]
ADDED_COLUMNS: dict[str, list[tuple[str, str, str]]] = {
    "clinical_audit_logs": [("clinic_id", "INTEGER", "INTEGER")],
    "clinic_memberships": [
        ("permissions", "JSON", "JSON"),
        ("status", "VARCHAR(30)", "VARCHAR(30)"),
        ("specialty", "VARCHAR(100)", "VARCHAR(100)"),
        ("invitation_id", "INTEGER", "INTEGER"),
        ("approved_by", "INTEGER", "INTEGER"),
        ("approved_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
        ("updated_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
    ],
    "patient_clinic_links": [
        ("access_scope", "VARCHAR(20)", "VARCHAR(20)"),
        ("scope_changed_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
        ("scope_changed_by", "INTEGER", "INTEGER"),
    ],
    "clinic_invitations": [
        ("title", "VARCHAR(30)", "VARCHAR(30)"),
        ("permissions", "JSON", "JSON"),
        ("specialty", "VARCHAR(100)", "VARCHAR(100)"),
        ("invitee_email", "VARCHAR(320)", "VARCHAR(320)"),
        ("invitee_phone", "VARCHAR(30)", "VARCHAR(30)"),
        ("delivery_channel", "VARCHAR(20)", "VARCHAR(20)"),
        ("issued_by", "INTEGER", "INTEGER"),
        ("issued_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
        ("approved_by", "INTEGER", "INTEGER"),
        ("approved_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
        ("regenerated_from_id", "INTEGER", "INTEGER"),
    ],
    "clinic_referrals": [("shared_screening_ids", "JSON", "JSON")],
    "guardian_verifications": [
        ("guardian_name", "VARCHAR(150)", "VARCHAR(150)"),
        ("relationship", "VARCHAR(60)", "VARCHAR(60)"),
        ("status", "VARCHAR(20)", "VARCHAR(20)"),
        ("notes", "TEXT", "TEXT"),
        ("revoked_by", "INTEGER", "INTEGER"),
        ("revoked_at", "DATETIME", "TIMESTAMP WITH TIME ZONE"),
    ],
}

# Fill new columns for rows written before they existed.
BACKFILL = [
    "UPDATE clinic_memberships SET status = CASE WHEN is_active THEN 'ACTIVE' "
    "ELSE 'REMOVED' END WHERE status IS NULL",
    "UPDATE patient_clinic_links SET access_scope = 'FULL' WHERE access_scope IS NULL",
    "UPDATE guardian_verifications SET status = 'VERIFIED' WHERE status IS NULL",
    "UPDATE clinic_invitations SET delivery_channel = 'IN_PERSON', "
    "issued_by = created_by, issued_at = created_at WHERE delivery_channel IS NULL",
    # Earlier versions had two membership roles, both held by doctor accounts.
    # CLINICIAN becomes DOCTOR. CLINIC_ADMIN was a doctor who could also
    # manage members: keep both abilities explicitly.
    "UPDATE clinic_memberships SET role = 'DOCTOR' WHERE role = 'CLINICIAN'",
]


def _legacy_clinic_admins(engine: Engine) -> None:
    from app.services.permissions import (
        AUDIT_VIEW,
        DOCTOR,
        MEMBERS_MANAGE,
        PATIENTS_DISCHARGE,
        default_permissions,
    )
    import json

    perms = sorted(default_permissions(DOCTOR) | {MEMBERS_MANAGE, AUDIT_VIEW, PATIENTS_DISCHARGE})
    with engine.begin() as conn:
        rows = conn.execute(
            text(
                "SELECT m.id FROM clinic_memberships m JOIN users u ON u.id = m.user_id "
                "WHERE m.role = 'CLINIC_ADMIN' AND m.permissions IS NULL AND u.role = 'doctor'"
            )
        ).fetchall()
        for (membership_id,) in rows:
            conn.execute(
                text(
                    "UPDATE clinic_memberships SET role = 'DOCTOR', permissions = :p "
                    "WHERE id = :id"
                ),
                {"p": json.dumps(perms), "id": membership_id},
            )


def upgrade(engine: Engine) -> list[str]:
    """Apply additive upgrades. Returns a description of what changed."""
    changes: list[str] = []
    postgres = engine.dialect.name == "postgresql"
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    for table, columns in ADDED_COLUMNS.items():
        if table not in tables:
            continue
        existing = {c["name"] for c in inspector.get_columns(table)}
        for name, sqlite_type, pg_type in columns:
            if name in existing:
                continue
            with engine.begin() as conn:
                conn.execute(
                    text(f"ALTER TABLE {table} ADD COLUMN {name} {pg_type if postgres else sqlite_type}")
                )
            changes.append(f"{table}.{name}")
    # Only when upgrading a database from before permissions existed: after
    # that, a doctor account may legitimately hold the CLINIC_ADMIN title
    # with its (non-clinical) default permissions.
    if "clinic_memberships.permissions" in changes:
        _legacy_clinic_admins(engine)
    with engine.begin() as conn:
        for statement in BACKFILL:
            table = statement.split()[1]
            if table in tables:
                conn.execute(text(statement))
    return changes
