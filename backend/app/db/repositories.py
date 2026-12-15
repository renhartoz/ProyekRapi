import uuid
from datetime import UTC, datetime

from sqlalchemy import exists, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import (
    BillingInvoice,
    ExportRecord,
    Job,
    JobEvent,
    PaymentEvent,
    Project,
    ProjectSection,
    Subscription,
    UsageEvent,
    User,
)
from app.schemas.facts import RepoFacts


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

    async def get_by_clerk_id(self, clerk_user_id: str) -> User | None:
        return await self.session.scalar(select(User).where(User.clerk_user_id == clerk_user_id))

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
        status: str = "QUEUED",
        result: dict[str, object] | None = None,
        metrics: dict[str, object] | None = None,
        business_metrics: dict[str, object] | None = None,
    ) -> Project:
        project = Project(
            user_id=user_id,
            title=title,
            repo_url=repo_url,
            template_type=template_type,
            status=status,
            result=result,
            metrics=metrics,
            business_metrics=business_metrics,
        )
        self.session.add(project)
        await self.session.commit()
        return project

    async def get_for_user(self, project_id: uuid.UUID, user_id: uuid.UUID) -> Project | None:
        result = await self.session.execute(
            select(Project).where(Project.id == project_id, Project.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def get_by_id(self, project_id: uuid.UUID) -> Project | None:
        return await self.session.get(Project, project_id)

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

    async def count_for_user(self, user_id: uuid.UUID) -> int:
        return int(
            await self.session.scalar(
                select(func.count(Project.id)).where(Project.user_id == user_id)
            )
            or 0
        )

    async def latest_job_ids(
        self,
        project_ids: list[uuid.UUID],
    ) -> dict[uuid.UUID, uuid.UUID]:
        if not project_ids:
            return {}
        rows = await self.session.execute(
            select(Job.project_id, Job.id)
            .where(Job.project_id.in_(project_ids))
            .order_by(Job.project_id, Job.created_at.desc(), Job.id.desc())
        )
        latest: dict[uuid.UUID, uuid.UUID] = {}
        for project_id, job_id in rows:
            if project_id is not None:
                latest.setdefault(project_id, job_id)
        return latest

    async def set_title(self, project_id: uuid.UUID, title: str) -> None:
        project = await self.session.get(Project, project_id)
        if project is None:
            return
        project.title = title
        await self.session.commit()

    async def set_status(self, project_id: uuid.UUID, status: str) -> None:
        project = await self.session.get(Project, project_id)
        if project is None:
            return
        project.status = status
        await self.session.commit()

    async def set_result(
        self,
        project_id: uuid.UUID,
        result: dict[str, object],
        metrics: dict[str, object] | None,
        status: str,
    ) -> None:
        project = await self.session.get(Project, project_id)
        if project is None:
            return
        project.result = result
        if metrics is not None:
            project.metrics = {**(project.metrics or {}), **metrics}
        project.status = status
        await self.session.commit()

    async def set_facts(self, project_id: uuid.UUID, facts: RepoFacts) -> None:
        project = await self.session.get(Project, project_id)
        if project is None:
            return
        project.facts = facts.model_dump(mode="json")
        await self.session.commit()

    async def update_readme_draft(
        self,
        project_id: uuid.UUID,
        user_id: uuid.UUID,
        content: str,
        expected_version: int,
    ) -> Project | None:
        owned = exists().where(Project.id == project_id, Project.user_id == user_id)
        result = await self.session.execute(
            update(Project)
            .where(
                Project.id == project_id,
                Project.readme_version == expected_version,
                owned,
            )
            .values(
                readme_draft=content,
                readme_version=Project.readme_version + 1,
                updated_at=func.now(),
            )
        )
        await self.session.commit()
        if result.rowcount != 1:
            return None
        return await self.get_for_user(project_id, user_id)

    async def list_sections(self, project_id: uuid.UUID) -> list[ProjectSection]:
        result = await self.session.execute(
            select(ProjectSection)
            .where(ProjectSection.project_id == project_id)
            .order_by(ProjectSection.section_id)
        )
        return list(result.scalars().all())

    async def get_section(
        self,
        project_id: uuid.UUID,
        section_id: str,
    ) -> ProjectSection | None:
        result = await self.session.execute(
            select(ProjectSection).where(
                ProjectSection.project_id == project_id,
                ProjectSection.section_id == section_id,
            )
        )
        return result.scalar_one_or_none()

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
        version: int | None = None,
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
                version=version if version is not None else 0,
            )
            self.session.add(section)
        else:
            section.title = title
            section.content = content
            section.confidence_score = confidence_score
            section.mode = mode
            section.review_note = review_note
            if version is not None:
                section.version = version
        await self.session.commit()
        return section

    async def update_section_context(
        self,
        project_id: uuid.UUID,
        user_id: uuid.UUID,
        section_id: str,
        context: str,
    ) -> ProjectSection | None:
        owned = exists().where(Project.id == project_id, Project.user_id == user_id)
        result = await self.session.execute(
            update(ProjectSection)
            .where(
                ProjectSection.project_id == project_id,
                ProjectSection.section_id == section_id,
                owned,
            )
            .values(extra_context=context, updated_at=func.now())
        )
        await self.session.commit()
        if result.rowcount != 1:
            return None
        return await self.get_section(project_id, section_id)

    async def update_section_draft(
        self,
        project_id: uuid.UUID,
        user_id: uuid.UUID,
        section_id: str,
        content: str,
        expected_version: int,
    ) -> ProjectSection | None:
        owned = exists().where(Project.id == project_id, Project.user_id == user_id)
        result = await self.session.execute(
            update(ProjectSection)
            .where(
                ProjectSection.project_id == project_id,
                ProjectSection.section_id == section_id,
                ProjectSection.version == expected_version,
                owned,
            )
            .values(
                content=content,
                version=ProjectSection.version + 1,
                updated_at=func.now(),
            )
        )
        await self.session.commit()
        if result.rowcount != 1:
            return None
        return await self.get_section(project_id, section_id)

    async def ensure_section_rows(
        self,
        project_id: uuid.UUID,
        sections: list[dict[str, object]],
    ) -> None:
        existing = await self.list_sections(project_id)
        existing_ids = {section.section_id for section in existing}
        for item in sections:
            section_id = str(item["section_id"])
            if section_id in existing_ids:
                continue
            self.session.add(
                ProjectSection(
                    project_id=project_id,
                    section_id=section_id,
                    title=str(item["title"]),
                    content=str(item.get("content", "")),
                    confidence_score=None,
                    mode=None,
                    review_note=None,
                    version=0,
                )
            )
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()

    async def set_section_audits(
        self,
        project_id: uuid.UUID,
        audits: dict[str, dict[str, object]],
    ) -> None:
        if not audits:
            return
        for section_id, audit in audits.items():
            await self.session.execute(
                update(ProjectSection)
                .where(
                    ProjectSection.project_id == project_id,
                    ProjectSection.section_id == section_id,
                )
                .values(audit_result=audit, updated_at=func.now())
            )
        await self.session.commit()

    async def set_section_audit(
        self,
        project_id: uuid.UUID,
        section_id: str,
        audit: dict[str, object],
    ) -> None:
        result = await self.session.execute(
            select(ProjectSection).where(
                ProjectSection.project_id == project_id,
                ProjectSection.section_id == section_id,
            )
        )
        section = result.scalar_one_or_none()
        if section is None:
            return
        section.audit_result = audit
        await self.session.commit()

    async def replace_generated_sections(
        self,
        project_id: uuid.UUID,
        sections: list[dict[str, object]],
    ) -> None:
        existing = await self.list_sections(project_id)
        existing_by_id = {section.section_id: section for section in existing}
        seen: set[str] = set()
        for item in sections:
            section_id = str(item["section_id"])
            seen.add(section_id)
            section = existing_by_id.get(section_id)
            if section is None:
                section = ProjectSection(
                    project_id=project_id,
                    section_id=section_id,
                    title=str(item["title"]),
                    content=str(item["content"]),
                    version=0,
                )
                self.session.add(section)
            section.title = str(item["title"])
            section.content = str(item["content"])
            raw_confidence = item.get("confidence_score")
            section.confidence_score = (
                float(raw_confidence) if isinstance(raw_confidence, int | float) else None
            )
            raw_mode = item.get("mode")
            section.mode = str(raw_mode) if raw_mode is not None else None
            raw_note = item.get("review_note")
            section.review_note = str(raw_note) if raw_note is not None else None
        for section_id, section in existing_by_id.items():
            if section_id not in seen:
                await self.session.delete(section)
        await self.session.commit()


class BillingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create_invoice(
        self,
        user_id: uuid.UUID,
        plan: str,
        provider_invoice_id: str,
        external_id: str,
        amount: int,
        invoice_url: str,
        expires_at: datetime | None,
        idempotency_key: str | None = None,
    ) -> BillingInvoice:
        invoice = BillingInvoice(
            user_id=user_id,
            plan=plan,
            provider_invoice_id=provider_invoice_id,
            external_id=external_id,
            idempotency_key=idempotency_key,
            amount=amount,
            invoice_url=invoice_url,
            expires_at=expires_at,
        )
        self.session.add(invoice)
        await self.session.flush()
        return invoice

    async def get_invoice_by_external_id(self, external_id: str) -> BillingInvoice | None:
        return await self.session.scalar(
            select(BillingInvoice).where(BillingInvoice.external_id == external_id)
        )

    async def get_invoice_by_provider_id(self, provider_invoice_id: str) -> BillingInvoice | None:
        return await self.session.scalar(
            select(BillingInvoice).where(BillingInvoice.provider_invoice_id == provider_invoice_id)
        )

    async def get_invoice_by_idempotency(
        self, user_id: uuid.UUID, idempotency_key: str
    ) -> BillingInvoice | None:
        return await self.session.scalar(
            select(BillingInvoice).where(
                BillingInvoice.user_id == user_id,
                BillingInvoice.idempotency_key == idempotency_key,
            )
        )

    async def list_invoices(self, user_id: uuid.UUID, limit: int = 10) -> list[BillingInvoice]:
        result = await self.session.scalars(
            select(BillingInvoice)
            .where(BillingInvoice.user_id == user_id)
            .order_by(BillingInvoice.created_at.desc())
            .limit(limit)
        )
        return list(result)

    async def get_subscription(self, user_id: uuid.UUID) -> Subscription | None:
        return await self.session.scalar(
            select(Subscription).where(Subscription.user_id == user_id)
        )

    async def upsert_subscription(
        self,
        user_id: uuid.UUID,
        plan: str,
        status: str,
        provider: str = "xendit",
        provider_subscription_id: str | None = None,
        provider_plan_id: str | None = None,
        current_period_start: datetime | None = None,
        current_period_end: datetime | None = None,
        cancel_at_period_end: bool = False,
    ) -> Subscription:
        subscription = await self.get_subscription(user_id)
        if subscription is None:
            subscription = Subscription(user_id=user_id, plan=plan, status=status)
            self.session.add(subscription)
        subscription.plan = plan
        subscription.status = status
        subscription.provider = provider
        if provider_subscription_id is not None:
            subscription.provider_subscription_id = provider_subscription_id
        if provider_plan_id is not None:
            subscription.provider_plan_id = provider_plan_id
        if current_period_start is not None:
            subscription.current_period_start = current_period_start
        if current_period_end is not None:
            subscription.current_period_end = current_period_end
        subscription.cancel_at_period_end = cancel_at_period_end
        subscription.last_event_at = datetime.now(UTC)
        await self.session.flush()
        return subscription

    async def get_event(self, provider: str, provider_event_id: str) -> PaymentEvent | None:
        return await self.session.scalar(
            select(PaymentEvent).where(
                PaymentEvent.provider == provider,
                PaymentEvent.provider_event_id == provider_event_id,
            )
        )

    async def add_event(
        self,
        user_id: uuid.UUID,
        provider_event_id: str,
        event_type: str,
        status: str,
        amount: int | None,
        payload: dict[str, object],
        subscription_id: uuid.UUID | None = None,
    ) -> PaymentEvent:
        event = PaymentEvent(
            user_id=user_id,
            subscription_id=subscription_id,
            provider="xendit",
            provider_event_id=provider_event_id,
            event_type=event_type,
            status=status,
            amount=amount,
            payload=payload,
        )
        self.session.add(event)
        await self.session.flush()
        return event


class ExportRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_idempotency_key(
        self,
        user_id: uuid.UUID,
        idempotency_key: str,
    ) -> ExportRecord | None:
        result = await self.session.execute(
            select(ExportRecord)
            .where(
                ExportRecord.user_id == user_id,
                ExportRecord.idempotency_key == idempotency_key,
            )
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def create(
        self,
        *,
        user_id: uuid.UUID,
        project_id: uuid.UUID,
        template_type: str | None,
        idempotency_key: str | None,
        download_urls: dict[str, object] | None,
    ) -> ExportRecord:
        record = ExportRecord(
            user_id=user_id,
            project_id=project_id,
            template_type=template_type,
            idempotency_key=idempotency_key,
            download_urls=download_urls,
        )
        self.session.add(record)
        await self.session.commit()
        return record


class JobRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(
        self,
        user_id: uuid.UUID,
        project_id: uuid.UUID | None = None,
        status: str = "QUEUED",
        template_type: str | None = None,
        repo_url: str | None = None,
        payload: dict[str, object] | None = None,
        idempotency_key: str | None = None,
    ) -> Job:
        job = Job(
            user_id=user_id,
            project_id=project_id,
            status=status,
            step="QUEUED",
            progress=0,
            template_type=template_type,
            repo_url=repo_url,
            payload=payload,
            idempotency_key=idempotency_key,
            retryable=True,
        )
        self.session.add(job)
        await self.session.commit()
        return job

    async def get_for_user(self, job_id: uuid.UUID, user_id: uuid.UUID) -> Job | None:
        result = await self.session.execute(
            select(Job).where(Job.id == job_id, Job.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def get_by_id(self, job_id: uuid.UUID) -> Job | None:
        return await self.session.get(Job, job_id)

    async def get_by_idempotency_key(
        self,
        user_id: uuid.UUID,
        idempotency_key: str,
    ) -> Job | None:
        result = await self.session.execute(
            select(Job)
            .where(Job.user_id == user_id, Job.idempotency_key == idempotency_key)
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def attach_usage_event(self, job_id: uuid.UUID, event_id: uuid.UUID) -> None:
        job = await self.session.get(Job, job_id)
        if job is None:
            return
        job.payload = {**(job.payload or {}), "usage_event_id": str(event_id)}
        await self.session.commit()

    async def mark_dispatched(self, job_id: uuid.UUID) -> None:
        job = await self.session.get(Job, job_id)
        if job is None:
            return
        job.dispatched_at = datetime.now(UTC)
        await self.session.commit()

    async def claim(
        self,
        job_id: uuid.UUID,
        stale_before: datetime,
    ) -> tuple[Job | None, str]:
        job = await self.session.get(Job, job_id)
        if job is None:
            return None, "not_found"
        reason = await self._claim_block_reason(job, stale_before)
        if reason is not None:
            return None, reason

        result = await self.session.execute(
            Job.__table__.update()
            .where(
                Job.id == job_id,
                (
                    (Job.status == "QUEUED")
                    | ((Job.status == "FAILED") & (Job.retryable.is_(True)))
                    | ((Job.status == "RUNNING") & (Job.updated_at < stale_before))
                ),
            )
            .values(
                status="RUNNING",
                step="QUEUED",
                progress=0,
                error_code=None,
                message=None,
            )
        )
        await self.session.commit()
        if result.rowcount != 1:
            current = await self.session.get(Job, job_id)
            if current is None:
                return None, "not_found"
            return None, await self._claim_block_reason(current, stale_before) or "terminal"
        claimed = await self.session.get(Job, job_id)
        if claimed is None:
            return None, "not_found"
        await self.session.refresh(claimed)
        return claimed, "claimed"

    async def _claim_block_reason(
        self,
        job: Job,
        stale_before: datetime,
    ) -> str | None:
        if job.status == "COMPLETED" or (job.status == "FAILED" and not job.retryable):
            return "terminal"
        if job.status == "RUNNING":
            fresh = await self.session.scalar(
                select(Job.id).where(Job.id == job.id, Job.updated_at >= stale_before)
            )
            if fresh is not None:
                return "fresh_running"
        return None

    async def update_progress(self, job_id: uuid.UUID, step: str, progress: int) -> None:
        job = await self.session.get(Job, job_id)
        if job is None or job.status in {"COMPLETED", "FAILED"}:
            return
        job.status = "RUNNING"
        job.step = step
        job.progress = max(0, min(progress, 100))
        await self.session.commit()

    async def complete(
        self,
        job_id: uuid.UUID,
        result: dict[str, object],
        metrics: dict[str, object] | None,
    ) -> None:
        job = await self.session.get(Job, job_id)
        if job is None:
            return
        job.status = "COMPLETED"
        job.step = "COMPLETED"
        job.progress = 100
        job.result = result
        job.metrics = metrics
        job.result_available = True
        job.error_code = None
        job.message = None
        await self.session.commit()

    async def fail(
        self,
        job_id: uuid.UUID,
        error_code: str,
        message: str,
        *,
        retryable: bool = True,
    ) -> None:
        job = await self.session.get(Job, job_id)
        if job is None:
            return
        job.status = "FAILED"
        job.step = "FAILED"
        job.result_available = False
        job.error_code = error_code
        job.message = message
        job.retryable = retryable
        await self.session.commit()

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


class JobEventRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def record(
        self,
        job_id: uuid.UUID,
        event_type: str,
        payload: dict[str, object] | None = None,
    ) -> JobEvent:
        event = JobEvent(job_id=job_id, event_type=event_type, payload=payload)
        self.session.add(event)
        await self.session.commit()
        return event

    async def list_for_job(self, job_id: uuid.UUID) -> list[JobEvent]:
        result = await self.session.execute(
            select(JobEvent)
            .where(JobEvent.job_id == job_id)
            .order_by(JobEvent.created_at, JobEvent.event_type)
        )
        return list(result.scalars().all())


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

    async def delete_by_id(
        self,
        user_id: uuid.UUID,
        kind: str,
        event_id: uuid.UUID,
    ) -> bool:
        result = await self.session.execute(
            select(UsageEvent).where(
                UsageEvent.id == event_id,
                UsageEvent.user_id == user_id,
                UsageEvent.kind == kind,
            )
        )
        event = result.scalar_one_or_none()
        if event is None:
            return False
        await self.session.delete(event)
        await self.session.commit()
        return True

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
