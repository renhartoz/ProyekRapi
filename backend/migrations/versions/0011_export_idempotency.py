from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "export_records",
        sa.Column("idempotency_key", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "export_records",
        sa.Column("download_urls", sa.JSON(), nullable=True),
    )
    op.create_index(
        "uq_export_records_user_idempotency",
        "export_records",
        ["user_id", "idempotency_key"],
        unique=True,
        postgresql_where=sa.text("idempotency_key IS NOT NULL"),
        sqlite_where=sa.text("idempotency_key IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_export_records_user_idempotency", table_name="export_records")
    op.drop_column("export_records", "download_urls")
    op.drop_column("export_records", "idempotency_key")
