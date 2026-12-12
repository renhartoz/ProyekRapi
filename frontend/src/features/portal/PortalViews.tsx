import type { ChangeEvent, PointerEvent } from 'react'
import type {
  AppNotification,
  BillingPlan,
  BillingStatus,
  HistoryItem,
  Page,
  Plan,
  Theme,
} from '../../types'
import { HistoryView } from './HistoryView'
import { NotificationsView } from './NotificationsView'
import { PlansView } from './PlansView'
import { ProfileView } from './ProfileView'
import { SettingsView } from './SettingsView'

export interface PortalViewsProps {
  page: Exclude<Page, 'create' | 'workspace'>
  theme: Theme
  selectedPlan: Plan
  profileName: string
  profileEmail: string
  profileRole: string
  profileImageUrl: string
  notifications: AppNotification[]
  history: HistoryItem[]
  notice: string
  billingPlans?: BillingPlan[]
  billingStatus?: BillingStatus | null
  isApiMode?: boolean
  isBillingBusy?: boolean
  subscriptionsEnabled?: boolean
  onCheckout?: (plan: 'pro' | 'project_pack', mode?: 'invoice' | 'subscription') => void
  onCancel?: () => void
  appLogo?: string
  circuitArt?: string
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onPlanSelect: (plan: Plan) => void
  onOpenNotification: (notification: AppNotification) => void
  onMarkAllNotificationsRead: () => void
  onOpenHistoryItem: (item: HistoryItem) => void
  onProfileNameChange: (value: string) => void
  onProfileEmailChange: (value: string) => void
  onProfileRoleChange: (value: string) => void
  onProfileImageChange: (event: ChangeEvent<HTMLInputElement>) => void
  onProfileImageError: () => void
  onProfileSave: () => void
  onNoticeChange: (message: string) => void
  onSpotlight?: (event: PointerEvent<HTMLElement>) => void
}

export function PortalViews(props: PortalViewsProps) {
  const unreadCount = props.notifications.filter((notification) => notification.unread).length

  if (props.page === 'plans') {
    return (
      <PlansView
        selectedPlan={props.selectedPlan}
        theme={props.theme}
        unreadCount={unreadCount}
        profileName={props.profileName}
        profileImageUrl={props.profileImageUrl}
        onNavigate={props.onNavigate}
        onThemeChange={props.onThemeChange}
        onPlanSelect={props.onPlanSelect}
        onProfileImageError={props.onProfileImageError}
        billingPlans={props.billingPlans}
        billingStatus={props.billingStatus}
        isApiMode={props.isApiMode}
        isBillingBusy={props.isBillingBusy}
        subscriptionsEnabled={props.subscriptionsEnabled}
        onCheckout={props.onCheckout}
        onCancel={props.onCancel}
      />
    )
  }

  if (props.page === 'notifications') {
    return (
      <NotificationsView
        notifications={props.notifications}
        unreadCount={unreadCount}
        selectedPlan={props.selectedPlan}
        theme={props.theme}
        profileName={props.profileName}
        profileImageUrl={props.profileImageUrl}
        onNavigate={props.onNavigate}
        onThemeChange={props.onThemeChange}
        onOpenNotification={props.onOpenNotification}
        onMarkAllNotificationsRead={props.onMarkAllNotificationsRead}
        onProfileImageError={props.onProfileImageError}
      />
    )
  }

  if (props.page === 'history') {
    return (
      <HistoryView
        history={props.history}
        unreadCount={unreadCount}
        selectedPlan={props.selectedPlan}
        theme={props.theme}
        profileName={props.profileName}
        profileImageUrl={props.profileImageUrl}
        onNavigate={props.onNavigate}
        onThemeChange={props.onThemeChange}
        onOpenHistoryItem={props.onOpenHistoryItem}
        onProfileImageError={props.onProfileImageError}
      />
    )
  }

  if (props.page === 'settings') {
    return (
      <SettingsView
        theme={props.theme}
        unreadCount={unreadCount}
        selectedPlan={props.selectedPlan}
        profileName={props.profileName}
        profileImageUrl={props.profileImageUrl}
        onNavigate={props.onNavigate}
        onThemeChange={props.onThemeChange}
        onProfileImageError={props.onProfileImageError}
      />
    )
  }

  if (props.page === 'profile') {
    return (
      <ProfileView
        theme={props.theme}
        selectedPlan={props.selectedPlan}
        profileName={props.profileName}
        profileEmail={props.profileEmail}
        profileRole={props.profileRole}
        profileImageUrl={props.profileImageUrl}
        notice={props.notice}
        unreadCount={unreadCount}
        onNavigate={props.onNavigate}
        onThemeChange={props.onThemeChange}
        onProfileNameChange={props.onProfileNameChange}
        onProfileEmailChange={props.onProfileEmailChange}
        onProfileRoleChange={props.onProfileRoleChange}
        onProfileImageChange={props.onProfileImageChange}
        onProfileImageError={props.onProfileImageError}
        onProfileSave={props.onProfileSave}
        onNoticeChange={props.onNoticeChange}
      />
    )
  }

  return null
}
