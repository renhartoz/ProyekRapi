import { BrandMark } from '../BrandMark'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet'
import type { Page } from '../../types'
import { SidebarNav } from './Sidebar'

export interface MobileNavProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  activePage: Page
  unreadCount: number
  onNavigate: (page: Page) => void
}

export function MobileNav({
  open,
  onOpenChange,
  activePage,
  unreadCount,
  onNavigate,
}: MobileNavProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-72 gap-0 p-0">
        <SheetHeader className="sr-only">
          <SheetTitle>Menu navigasi</SheetTitle>
          <SheetDescription>Buka halaman ProyekRapi.</SheetDescription>
        </SheetHeader>
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-5">
          <span className="flex size-7 items-center justify-center" aria-hidden="true">
            <BrandMark size="sm" />
          </span>
          <span className="text-sm font-semibold tracking-tight">
            Proyek<span className="text-primary">Rapi</span>
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-4">
          <SidebarNav
            activePage={activePage}
            unreadCount={unreadCount}
            onNavigate={(page) => {
              onNavigate(page)
              onOpenChange(false)
            }}
          />
        </div>
      </SheetContent>
    </Sheet>
  )
}
