// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlansView } from '../features/portal/PlansView'
import type { BillingPlan, BillingStatus } from '../types'

const plans: BillingPlan[] = [
  {
    plan: 'free',
    name: 'Free',
    price_idr: 0,
    interval: 'month',
    projects: 3,
    exports: 10,
    unlimited: false,
  },
  {
    plan: 'project_pack',
    name: 'Paket Proyek',
    price_idr: 29000,
    interval: 'one_time',
    projects: 1,
    exports: 3,
    unlimited: false,
  },
  {
    plan: 'pro',
    name: 'Pro Bulanan',
    price_idr: 99000,
    interval: 'month',
    projects: 20,
    exports: 100,
    unlimited: false,
  },
]

function status(overrides: Partial<BillingStatus> = {}): BillingStatus {
  return {
    plan: 'free',
    source: 'free',
    status: 'inactive',
    current_period_end: null,
    cancel_at_period_end: false,
    projects_used: 0,
    projects_limit: 3,
    exports_used: 0,
    exports_limit: 10,
    unlimited: false,
    invoices: [],
    ...overrides,
  }
}

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(element: React.ReactElement): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root?.render(element)
  })
  return container
}

function baseProps() {
  return {
    selectedPlan: 'project' as const,
    theme: 'light' as const,
    unreadCount: 0,
    profileName: 'Tester',
    profileImageUrl: '',
    billingPlans: plans,
    isApiMode: true,
    onNavigate: () => {},
    onThemeChange: () => {},
    onPlanSelect: () => {},
    onProfileImageError: () => {},
  }
}

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount()
    })
    root = null
  }
  container?.remove()
  container = null
  vi.restoreAllMocks()
})

describe('PlansView billing', () => {
  it('renders server prices and starts checkout', () => {
    const onCheckout = vi.fn()
    const host = mount(
      <PlansView {...baseProps()} billingStatus={status()} onCheckout={onCheckout} />,
    )

    expect(host.textContent).toContain('Rp')
    expect(host.textContent).toContain('99.000')
    expect(host.textContent).toContain('29.000')
    const proButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Langganan sekarang'),
    )
    expect(proButton).not.toBeUndefined()
    act(() => {
      proButton?.click()
    })
    expect(onCheckout).toHaveBeenCalledWith('pro')
  })

  it('shows the internal banner and disables checkout', () => {
    const host = mount(
      <PlansView
        {...baseProps()}
        billingStatus={status({ plan: 'internal', source: 'internal', unlimited: true })}
        onCheckout={() => {}}
      />,
    )

    expect(host.textContent).toContain('Akses internal aktif')
    const buttons = Array.from(host.querySelectorAll('button')).filter((button) =>
      button.textContent?.includes('Langganan sekarang'),
    )
    expect(buttons[0]?.disabled).toBe(true)
  })

  it('shows period end, invoice history, and a cancel action', () => {
    const onCancel = vi.fn()
    const host = mount(
      <PlansView
        {...baseProps()}
        billingStatus={status({
          plan: 'pro',
          source: 'subscription',
          status: 'active',
          current_period_end: '2027-01-15T00:00:00Z',
          invoices: [
            {
              id: 'inv_1',
              plan: 'pro',
              status: 'PAID',
              amount: 99000,
              currency: 'IDR',
              invoice_url: 'https://checkout.xendit.co/web/1',
              expires_at: null,
              paid_at: '2026-12-15T00:00:00Z',
              created_at: '2026-12-15T00:00:00Z',
            },
          ],
        })}
        onCancel={onCancel}
      />,
    )

    expect(host.textContent).toContain('Aktif sampai')
    expect(host.textContent).toContain('PAID')
    const cancelButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Batalkan perpanjangan'),
    )
    act(() => {
      cancelButton?.click()
    })
    expect(onCancel).toHaveBeenCalled()
  })
})
