from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

STATUS_MAP = {
    "draft": "QUEUED",
    "queued": "QUEUED",
    "running": "RUNNING",
    "completed": "COMPLETED",
    "failed": "FAILED",
}


def _is_postgresql() -> bool:
    return op.get_bind().dialect.name == "postgresql"


def _normalize_statuses(table: str) -> None:
    for legacy, current in STATUS_MAP.items():
        statement = sa.text(
            f"UPDATE {table} SET status = :current WHERE status = :legacy"
        ).bindparams(current=current, legacy=legacy)
        op.execute(statement)


def upgrade() -> None:
    is_postgresql = _is_postgresql()

    op.add_column("projects", sa.Column("result", sa.JSON(), nullable=True))
    op.add_column("projects", sa.Column("metrics", sa.JSON(), nullable=True))
    op.add_column(
        "project_sections",
        sa.Column("version", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "jobs",
        sa.Column("step", sa.String(length=32), server_default="QUEUED", nullable=False),
    )
    op.add_column(
        "jobs",
        sa.Column("progress", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column("jobs", sa.Column("payload", sa.JSON(), nullable=True))
    op.add_column("jobs", sa.Column("error_code", sa.String(length=64), nullable=True))
    op.add_column("jobs", sa.Column("message", sa.Text(), nullable=True))
    op.add_column(
        "jobs",
        sa.Column(
            "result_available",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )

    if is_postgresql:
        op.alter_column(
            "projects",
            "status",
            existing_type=sa.String(length=32),
            server_default="QUEUED",
            existing_nullable=False,
        )
        op.alter_column(
            "jobs",
            "status",
            existing_type=sa.String(length=32),
            server_default="QUEUED",
            existing_nullable=False,
        )

    _normalize_statuses("projects")
    _normalize_statuses("jobs")


def downgrade() -> None:
    if _is_postgresql():
        op.alter_column(
            "jobs",
            "status",
            existing_type=sa.String(length=32),
            server_default="queued",
            existing_nullable=False,
        )
        op.alter_column(
            "projects",
            "status",
            existing_type=sa.String(length=32),
            server_default="draft",
            existing_nullable=False,
        )

    op.drop_column("jobs", "result_available")
    op.drop_column("jobs", "message")
    op.drop_column("jobs", "error_code")
    op.drop_column("jobs", "payload")
    op.drop_column("jobs", "progress")
    op.drop_column("jobs", "step")
    op.drop_column("project_sections", "version")
    op.drop_column("projects", "metrics")
    op.drop_column("projects", "result")
