import uuid
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Job, Project, ProjectSection, UsageEvent, User


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def upsert_by_clerk_id(
        self,
        clerk_user_id: str,
        email: str | None = None,
        name: str | None = None,
    ) -> User:
        result = await self.session.execute(select(User).where(User.clerk_user_id == clerk_user_id))
        user = result.scalar_one_or_none()
        if user is None:
            user = User(clerk_user_id=clerk_user_id, email=email, name=name)
            self.session.add(user)
            await self.session.commit()
            return user
        if email is not None and user.email != email:
            user.email = email
        if name is not None and user.name != name:
            user.name = name
        if self.session.is_modified(user):
            await self.session.commit()
        return user

    async def upsert_dev_user(
        self,
        user_id: uuid.UUID,
        clerk_user_id: str,
        email: str | None = None,
        name: str | None = None,
    ) -> User:
        user = await self.session.get(User, user_id)
        if user is None:
            user = await self.session.scalar(
                select(User).where(User.clerk_user_id == clerk_user_id)
            )
        if user is None:
            user = User(id=user_id, clerk_user_id=clerk_user_id, email=email, name=name)
            self.session.add(user)
            await self.session.commit()
            return user
        if user.email != email:
            user.email = email
        if user.name != name:
            user.name = name
        if self.session.is_modified(user):
            await self.session.commit()
        return user


class ProjectRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(
        self,
        user_id: uuid.UUID,
        title: str,
        repo_url: str | None = None,
        template_type: str | None = None,
        status: str = "draft",
    ) -> Project:
        project = Project(
            user_id=user_id,
            title=title,
            repo_url=repo_url,
            template_type=template_type,
            status=status,
        )
        self.session.add(project)
        await self.session.commit()
        return project

    async def get_for_user(self, project_id: uuid.UUID, user_id: uuid.UUID) -> Project | None:
        result = await self.session.execute(
            select(Project).where(Project.id == project_id, Project.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def list_for_user(
        self,
        user_id: uuid.UUID,
        limit: int = 50,
        offset: int = 0,
    ) -> list[Project]:
        result = await self.session.execute(
            select(Project)
            .where(Project.user_id == user_id)
            .order_by(Project.created_at.desc())
            .limit(limit)
            .offset(offset)
        )
        return list(result.scalars().all())

    async def save_section_draft(
        self,
        project_id: uuid.UUID,
        user_id: uuid.UUID,
        section_id: str,
        title: str,
        content: str,
        confidence_score: float | None = None,
        mode: str | None = None,
        review_note: str | None = None,
    ) -> ProjectSection | None:
        owned = await self.session.scalar(
            select(Project.id).where(Project.id == project_id, Project.user_id == user_id)
        )
        if owned is None:
            return None
        result = await self.session.execute(
            select(ProjectSection).where(
                ProjectSection.project_id == project_id,
                ProjectSection.section_id == section_id,
            )
        )
        section = result.scalar_one_or_none()
        if section is None:
            section = ProjectSection(
                project_id=project_id,
                section_id=section_id,
                title=title,
                content=content,
                confidence_score=confidence_score,
                mode=mode,
                review_note=review_note,
            )
            self.session.add(section)
        else:
            section.title = title
            section.content = content
            section.confidence_score = confidence_score
            section.mode = mode
            section.review_note = review_note
        await self.session.commit()
        return section


class JobRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(
        self,
        user_id: uuid.UUID,
        project_id: uuid.UUID | None = None,
        status: str = "queued",
        template_type: str | None = None,
        repo_url: str | None = None,
    ) -> Job:
        job = Job(
            user_id=user_id,
            project_id=project_id,
            status=status,
            template_type=template_type,
            repo_url=repo_url,
        )
        self.session.add(job)
        await self.session.commit()
        return job

    async def get_for_user(self, job_id: uuid.UUID, user_id: uuid.UUID) -> Job | None:
        result = await self.session.execute(
            select(Job).where(Job.id == job_id, Job.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def update_status(
        self,
        job_id: uuid.UUID,
        user_id: uuid.UUID,
        status: str,
        result: dict[str, object] | None = None,
        metrics: dict[str, object] | None = None,
        error: str | None = None,
    ) -> Job | None:
        job = await self.get_for_user(job_id, user_id)
        if job is None:
            return None
        job.status = status
        if result is not None:
            job.result = result
        if metrics is not None:
            job.metrics = metrics
        if error is not None:
            job.error = error
        await self.session.commit()
        return job


class UsageEventRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def record(
        self,
        user_id: uuid.UUID,
        kind: str,
        amount: int = 1,
        payload: dict[str, object] | None = None,
    ) -> UsageEvent:
        event = UsageEvent(user_id=user_id, kind=kind, amount=amount, payload=payload)
        self.session.add(event)
        await self.session.commit()
        return event

    async def count(
        self,
        user_id: uuid.UUID,
        kind: str,
        since: datetime | None = None,
    ) -> int:
        query = select(func.coalesce(func.sum(UsageEvent.amount), 0)).where(
            UsageEvent.user_id == user_id,
            UsageEvent.kind == kind,
        )
        if since is not None:
            query = query.where(UsageEvent.created_at >= since)
        return int(await self.session.scalar(query) or 0)
