from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.services.entitlements import Plan


class BillingPlan(BaseModel):
    plan: str
    name: str
    price_idr: int = Field(ge=0)
    interval: Literal["month", "one_time", "none"]
    projects: int = Field(ge=0)
    exports: int = Field(ge=0)
    unlimited: bool = False


class BillingPlansResponse(BaseModel):
    items: list[BillingPlan]
    current_plan: Plan
    internal: bool
    subscriptions_enabled: bool = False


class BillingInvoiceResponse(BaseModel):
    id: str
    plan: str
    status: str
    amount: int = Field(ge=0)
    currency: str
    invoice_url: str
    expires_at: datetime | None = None
    paid_at: datetime | None = None
    created_at: datetime


class BillingStatusResponse(BaseModel):
    plan: Plan
    source: Literal["free", "invoice", "subscription", "internal"]
    status: str
    current_period_end: datetime | None = None
    cancel_at_period_end: bool = False
    projects_used: int = Field(ge=0)
    projects_limit: int = Field(ge=0)
    exports_used: int = Field(ge=0)
    exports_limit: int = Field(ge=0)
    unlimited: bool = False
    invoices: list[BillingInvoiceResponse] = Field(default_factory=list)


class CheckoutRequest(BaseModel):
    plan: Literal["pro", "project_pack"]
    mode: Literal["invoice", "subscription"] = "invoice"


class CheckoutResponse(BaseModel):
    invoice_id: str
    invoice_url: str
    expires_at: datetime | None = None
    mode: Literal["invoice", "subscription"]


class CancelResponse(BaseModel):
    status: str
    cancel_at_period_end: bool
    current_period_end: datetime | None = None
