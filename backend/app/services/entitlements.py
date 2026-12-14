import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import CurrentUser
from app.core.config import Settings
from app.db.models import Subscription, User
from app.db.repositories import UsageEventRepository


class Plan(StrEnum):
    FREE = "free"
    PRO = "pro"
    PROJECT_PACK = "project_pack"
    INTERNAL = "internal"


class UsageKind(StrEnum):
    PROJECT = "project"
    EXPORT = "export"


@dataclass(frozen=True)
class PlanLimits:
    projects: int
    exports: int
    resets_monthly: bool
    unlimited: bool = False


PLAN_LIMITS: dict[Plan, PlanLimits] = {
    Plan.FREE: PlanLimits(projects=3, exports=10, resets_monthly=True),
    Plan.PRO: PlanLimits(projects=20, exports=100, resets_monthly=True),
    Plan.PROJECT_PACK: PlanLimits(projects=1, exports=3, resets_monthly=False),
    Plan.INTERNAL: PlanLimits(projects=0, exports=0, resets_monthly=False, unlimited=True),
}


def current_period(now: datetime | None = None) -> tuple[datetime, datetime]:
    current = now if now is not None else datetime.now(UTC)
    start = current.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if start.month == 12:
        end = start.replace(year=start.year + 1, month=1)
    else:
        end = start.replace(month=start.month + 1)
    return start, end


@dataclass(frozen=True)
class UsageSummary:
    plan: Plan
    period_start: datetime
    period_end: datetime
    projects_used: int
    projects_limit: int
    exports_used: int
    exports_limit: int


class EntitlementService:
    def __init__(
        self,
        settings: Settings,
        session_factory: async_sessionmaker[AsyncSession] | None = None,
    ) -> None:
        self.settings = settings
        self.session_factory = session_factory

    def _is_internal(self, user: CurrentUser) -> bool:
        if user.clerk_user_id in self.settings.internal_clerk_user_id_set:
            return True
        email = (user.email or "").strip().lower()
        return bool(email) and email in self.settings.internal_email_set

    def plan_for(self, user: CurrentUser) -> Plan:
        if self._is_internal(user):
            return Plan.INTERNAL
        try:
            return Plan(user.plan)
        except ValueError:
            return Plan.FREE

    def limits_for_plan(self, plan: Plan) -> PlanLimits:
        if self.settings.beta_unlimited:
            return PlanLimits(projects=0, exports=0, resets_monthly=False, unlimited=True)
        if plan is Plan.PRO:
            return PlanLimits(
                projects=self.settings.monthly_project_limit,
                exports=self.settings.monthly_export_limit,
                resets_monthly=True,
            )
        return PLAN_LIMITS[plan]

    def limits_for(self, user: CurrentUser) -> PlanLimits:
        return self.limits_for_plan(self.plan_for(user))

    async def effective_plan(self, user: CurrentUser) -> Plan:
        plan = self.plan_for(user)
        if plan is not Plan.PRO or self.session_factory is None:
            return plan
        async with self.session_factory() as session:
            subscription = await session.scalar(
                select(Subscription).where(Subscription.user_id == self._user_id(user))
            )
            if subscription is None or subscription.current_period_end is None:
                return plan
            period_end = subscription.current_period_end
            if period_end.tzinfo is None:
                period_end = period_end.replace(tzinfo=UTC)
            if period_end > datetime.now(UTC):
                return plan
            db_user = await session.get(User, self._user_id(user))
            if db_user is not None and db_user.plan != Plan.FREE.value:
                db_user.plan = Plan.FREE.value
            subscription.status = "expired"
            await session.commit()
        return Plan.FREE

    def _user_id(self, user: CurrentUser) -> uuid.UUID:
        return uuid.UUID(user.id)

    async def _count(self, user: CurrentUser, kind: UsageKind, since: datetime | None) -> int:
        if self.session_factory is None:
            return 0
        async with self.session_factory() as session:
            repository = UsageEventRepository(session)
            return await repository.count(self._user_id(user), kind.value, since=since)

    async def _record(self, user: CurrentUser, kind: UsageKind) -> uuid.UUID | None:
        if self.session_factory is None:
            return None
        async with self.session_factory() as session:
            repository = UsageEventRepository(session)
            event = await repository.record(self._user_id(user), kind.value)
            return event.id

    async def _used(self, user: CurrentUser, kind: UsageKind) -> int:
        plan = await self.effective_plan(user)
        limits = self.limits_for_plan(plan)
        since = await self._usage_since_for(user, plan, limits)
        return await self._count(user, kind, since)

    async def _usage_since_for(
        self,
        user: CurrentUser,
        plan: Plan,
        limits: PlanLimits,
    ) -> datetime | None:
        if limits.resets_monthly:
            start, _ = current_period()
            return start
        if plan is Plan.PROJECT_PACK and self.session_factory is not None:
            async with self.session_factory() as session:
                subscription = await session.scalar(
                    select(Subscription).where(Subscription.user_id == self._user_id(user))
                )
                if subscription is not None:
                    start = subscription.current_period_start or subscription.created_at
                    if start is not None:
                        return start - timedelta(seconds=1)
        return None

    async def can_create_project(self, user: CurrentUser) -> bool:
        limits = self.limits_for_plan(await self.effective_plan(user))
        if limits.unlimited:
            return True
        return await self._used(user, UsageKind.PROJECT) < limits.projects

    async def can_export(self, user: CurrentUser) -> bool:
        limits = self.limits_for_plan(await self.effective_plan(user))
        if limits.unlimited:
            return True
        return await self._used(user, UsageKind.EXPORT) < limits.exports

    async def consume_project(self, user: CurrentUser) -> uuid.UUID | None:
        return await self._record(user, UsageKind.PROJECT)

    async def consume_export(self, user: CurrentUser) -> uuid.UUID | None:
        return await self._record(user, UsageKind.EXPORT)

    async def refund_project(self, user: CurrentUser, event_id: uuid.UUID | None) -> None:
        if self.session_factory is None or event_id is None:
            return
        async with self.session_factory() as session:
            repository = UsageEventRepository(session)
            await repository.delete_by_id(self._user_id(user), UsageKind.PROJECT.value, event_id)

    async def usage(self, user: CurrentUser) -> UsageSummary:
        plan = await self.effective_plan(user)
        limits = self.limits_for_plan(plan)
        start, end = current_period()
        since = await self._usage_since_for(user, plan, limits)
        projects_used = await self._count(user, UsageKind.PROJECT, since)
        exports_used = await self._count(user, UsageKind.EXPORT, since)
        return UsageSummary(
            plan=plan,
            period_start=start,
            period_end=end,
            projects_used=projects_used,
            projects_limit=limits.projects,
            exports_used=exports_used,
            exports_limit=limits.exports,
        )
