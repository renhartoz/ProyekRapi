from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.api.deps import get_entitlements
from app.core.auth import CurrentUser, get_current_user
from app.services.entitlements import EntitlementService, Plan

usage_router = APIRouter()


class UsageQuota(BaseModel):
    used: int
    limit: int
    remaining: int


class UsageResponse(BaseModel):
    plan: Plan
    period_start: datetime
    period_end: datetime
    projects: UsageQuota
    exports: UsageQuota


@usage_router.get("/usage")
async def read_usage(
    current_user: Annotated[CurrentUser, Depends(get_current_user)],
    entitlements: Annotated[EntitlementService, Depends(get_entitlements)],
) -> UsageResponse:
    summary = await entitlements.usage(current_user)
    return UsageResponse(
        plan=summary.plan,
        period_start=summary.period_start,
        period_end=summary.period_end,
        projects=UsageQuota(
            used=summary.projects_used,
            limit=summary.projects_limit,
            remaining=max(0, summary.projects_limit - summary.projects_used),
        ),
        exports=UsageQuota(
            used=summary.exports_used,
            limit=summary.exports_limit,
            remaining=max(0, summary.exports_limit - summary.exports_used),
        ),
    )
