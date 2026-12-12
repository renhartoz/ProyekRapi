import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from starlette.requests import Request

from app.api.deps import get_session
from app.core.auth import DEV_USER_ID
from app.core.config import Settings
from app.core.exceptions import AppError, ErrorCode
from app.db.base import Base
from app.db.models import Project, ProjectSection
from app.db.repositories import JobRepository, ProjectRepository, UserRepository
from app.main import create_app
from app.schemas.facts import RepoFacts


@pytest.fixture
async def session_factory():
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    yield factory
    await engine.dispose()


async def _upsert_user(session: AsyncSession, clerk_user_id: str) -> uuid.UUID:
    repo = UserRepository(session)
    user = await repo.upsert_by_clerk_id(clerk_user_id, f"{clerk_user_id}@example.com", "Tester")
    return user.id


@pytest.mark.asyncio
async def test_upsert_by_clerk_id_creates_user(session_factory) -> None:
    async with session_factory() as session:
        user = await UserRepository(session).upsert_by_clerk_id(
            "user_123", "user@example.com", "Ada"
        )
        assert user.id is not None
        assert user.clerk_user_id == "user_123"
        assert user.email == "user@example.com"
        assert user.name == "Ada"
        assert user.plan == "free"
        assert user.created_at is not None


@pytest.mark.asyncio
async def test_upsert_by_clerk_id_updates_existing_user(session_factory) -> None:
    async with session_factory() as session:
        repo = UserRepository(session)
        first = await repo.upsert_by_clerk_id("user_123", "old@example.com", "Old")
        second = await repo.upsert_by_clerk_id("user_123", "new@example.com", "New")
        assert second.id == first.id
        assert second.email == "new@example.com"
        assert second.name == "New"


@pytest.mark.asyncio
async def test_upsert_dev_user_uses_deterministic_id(session_factory) -> None:
    async with session_factory() as session:
        repo = UserRepository(session)
        dev_id = uuid.UUID(DEV_USER_ID)
        first = await repo.upsert_dev_user(
            dev_id, "dev_user", "dev@proyekrapi.local", "Pengguna Lokal"
        )
        second = await repo.upsert_dev_user(
            dev_id, "dev_user", "dev@proyekrapi.local", "Pengguna Lokal"
        )
        assert str(first.id) == DEV_USER_ID
        assert str(second.id) == DEV_USER_ID
        assert second.clerk_user_id == "dev_user"


@pytest.mark.asyncio
async def test_project_create_and_get_for_user(session_factory) -> None:
    async with session_factory() as session:
        user_id = await _upsert_user(session, "user_1")
        repo = ProjectRepository(session)
        project = await repo.create(user_id, "My Project", repo_url="https://github.com/a/b")
        fetched = await repo.get_for_user(project.id, user_id)
        assert fetched is not None
        assert fetched.title == "My Project"
        assert fetched.status == "QUEUED"


@pytest.mark.asyncio
async def test_project_get_for_user_returns_none_for_other_user(session_factory) -> None:
    async with session_factory() as session:
        owner_id = await _upsert_user(session, "owner")
        other_id = await _upsert_user(session, "other")
        project = await ProjectRepository(session).create(owner_id, "Private Project")
        assert await ProjectRepository(session).get_for_user(project.id, other_id) is None


@pytest.mark.asyncio
async def test_project_list_for_user_scoped(session_factory) -> None:
    async with session_factory() as session:
        owner_id = await _upsert_user(session, "owner")
        other_id = await _upsert_user(session, "other")
        repo = ProjectRepository(session)
        await repo.create(owner_id, "Alpha")
        await repo.create(owner_id, "Beta")
        await repo.create(other_id, "Gamma")

        owned = await repo.list_for_user(owner_id)
        assert {p.title for p in owned} == {"Alpha", "Beta"}

        others = await repo.list_for_user(other_id)
        assert {p.title for p in others} == {"Gamma"}


@pytest.mark.asyncio
async def test_project_list_for_user_orders_newest_first(session_factory) -> None:
    async with session_factory() as session:
        user_id = await _upsert_user(session, "user_1")
        repo = ProjectRepository(session)
        older = await repo.create(user_id, "Older")
        await repo.create(user_id, "Newer")
        await session.execute(
            update(Project)
            .where(Project.id == older.id)
            .values(created_at=datetime(2026, 1, 1, tzinfo=UTC))
        )
        await session.commit()

        projects = await repo.list_for_user(user_id)
        assert [p.title for p in projects] == ["Newer", "Older"]


@pytest.mark.asyncio
async def test_project_list_for_user_limit_offset(session_factory) -> None:
    async with session_factory() as session:
        user_id = await _upsert_user(session, "user_1")
        repo = ProjectRepository(session)
        for index in range(5):
            await repo.create(user_id, f"Project {index}")

        first_page = await repo.list_for_user(user_id, limit=2, offset=0)
        second_page = await repo.list_for_user(user_id, limit=2, offset=2)
        last_page = await repo.list_for_user(user_id, limit=2, offset=4)

        assert len(first_page) == 2
        assert len(second_page) == 2
        assert len(last_page) == 1
        all_titles = {p.title for p in first_page + second_page + last_page}
        assert all_titles == {f"Project {index}" for index in range(5)}


@pytest.mark.asyncio
async def test_save_section_draft_creates_then_updates(session_factory) -> None:
    async with session_factory() as session:
        user_id = await _upsert_user(session, "user_1")
        project = await ProjectRepository(session).create(user_id, "Draft Project")
        repo = ProjectRepository(session)

        created = await repo.save_section_draft(
            project.id,
            user_id,
            "sec_1",
            "Bab 1",
            "Draft content",
            confidence_score=80.0,
            mode="AUGMENT",
        )
        assert created is not None
        assert created.title == "Bab 1"

        updated = await repo.save_section_draft(
            project.id,
            user_id,
            "sec_1",
            "Bab 1 Revisi",
            "Final content",
            confidence_score=95.0,
            mode="AUTOMATE",
            review_note=None,
        )
        assert updated is not None
        assert updated.id == created.id
        assert updated.content == "Final content"
        assert updated.mode == "AUTOMATE"


@pytest.mark.asyncio
async def test_save_section_draft_returns_none_for_other_users_project(session_factory) -> None:
    async with session_factory() as session:
        owner_id = await _upsert_user(session, "owner")
        other_id = await _upsert_user(session, "other")
        project = await ProjectRepository(session).create(owner_id, "Private Draft")
        repo = ProjectRepository(session)

        result = await repo.save_section_draft(
            project.id, other_id, "sec_1", "Bab 1", "Stolen content"
        )
        assert result is None

        persisted = await session.scalar(
            select(ProjectSection).where(ProjectSection.project_id == project.id)
        )
        assert persisted is None


@pytest.mark.asyncio
async def test_job_create_get_and_update_status(session_factory) -> None:
    async with session_factory() as session:
        user_id = await _upsert_user(session, "user_1")
        repo = JobRepository(session)
        job = await repo.create(user_id, status="QUEUED", template_type="GEMASTIK")
        assert job.status == "QUEUED"

        updated = await repo.update_status(
            job.id,
            user_id,
            "COMPLETED",
            result={"outputs": {"technical_readme": "# Hi"}},
            metrics={"overall_confidence": 88.5},
        )
        assert updated is not None
        assert updated.status == "COMPLETED"
        assert updated.result == {"outputs": {"technical_readme": "# Hi"}}
        assert updated.metrics == {"overall_confidence": 88.5}

        fetched = await repo.get_for_user(job.id, user_id)
        assert fetched is not None
        assert fetched.status == "COMPLETED"


@pytest.mark.asyncio
async def test_job_update_status_returns_none_for_other_user(session_factory) -> None:
    async with session_factory() as session:
        owner_id = await _upsert_user(session, "owner")
        other_id = await _upsert_user(session, "other")
        repo = JobRepository(session)
        job = await repo.create(owner_id)
        assert await repo.update_status(job.id, other_id, "COMPLETED") is None
        assert await repo.get_for_user(job.id, other_id) is None


@pytest.mark.asyncio
async def test_project_set_facts_persists_snapshot(session_factory) -> None:
    async with session_factory() as session:
        user_id = await _upsert_user(session, "user_facts")
        repo = ProjectRepository(session)
        project = await repo.create(user_id, "Facts Project")
        assert project.facts is None

        facts = RepoFacts(
            repo="acme/demo",
            language="Python",
            tech_stack=["FastAPI"],
            file_count=3,
        )
        await repo.set_facts(project.id, facts)

        stored = await repo.get_by_id(project.id)
        assert stored is not None
        assert stored.facts is not None
        assert stored.facts["repo"] == "acme/demo"
        assert stored.facts["tech_stack"] == ["FastAPI"]

        await repo.set_facts(uuid.uuid4(), facts)


@pytest.mark.asyncio
async def test_get_session_raises_when_not_configured(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        database_url="",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    assert app.state.session_factory is None
    scope = {"type": "http", "app": app}
    request = Request(scope)
    with pytest.raises(AppError) as exc_info:
        await get_session(request).__anext__()
    assert exc_info.value.error_code == ErrorCode.INTERNAL_SERVER_ERROR


@pytest.mark.asyncio
async def test_get_session_yields_when_configured(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        environment="development",
        database_url=f"sqlite+aiosqlite:///{tmp_path / 'app.db'}",
        export_dir=str(tmp_path / "exports"),
        chroma_dir=str(tmp_path / "chroma"),
    )
    app = create_app(settings=settings)
    assert app.state.session_factory is not None
    assert app.state.engine is not None
    scope = {"type": "http", "app": app}
    request = Request(scope)
    generator = get_session(request)
    session = await generator.__anext__()
    assert isinstance(session, AsyncSession)
    await generator.aclose()
