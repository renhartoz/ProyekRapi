// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../components/ui/accordion'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(element: ReactElement): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root?.render(element)
  })
  return container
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
  vi.useRealTimers()
})

describe('Dialog keyboard and focus management', () => {
  it('moves focus into the dialog, closes on Escape, and restores focus to the trigger', () => {
    vi.useFakeTimers()
    const host = mount(
      <Dialog>
        <DialogTrigger asChild>
          <button type="button">Buka dialog</button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Judul dialog</DialogTitle>
            <DialogDescription>Deskripsi dialog.</DialogDescription>
          </DialogHeader>
          <button type="button">Aksi</button>
        </DialogContent>
      </Dialog>,
    )

    const trigger = host.querySelector('button') as HTMLButtonElement
    trigger.focus()
    act(() => {
      trigger.click()
    })

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    expect(dialog.contains(document.activeElement)).toBe(true)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      vi.runAllTimers()
    })
    expect(document.activeElement).toBe(trigger)
  })
})

describe('Sheet keyboard and focus management', () => {
  it('moves focus into the sheet, closes on Escape, and restores focus to the trigger', () => {
    vi.useFakeTimers()
    const host = mount(
      <Sheet>
        <SheetTrigger asChild>
          <button type="button">Buka panel</button>
        </SheetTrigger>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>Judul panel</SheetTitle>
            <SheetDescription>Deskripsi panel.</SheetDescription>
          </SheetHeader>
          <button type="button">Item panel</button>
        </SheetContent>
      </Sheet>,
    )

    const trigger = host.querySelector('button') as HTMLButtonElement
    trigger.focus()
    act(() => {
      trigger.click()
    })

    const sheet = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(sheet).not.toBeNull()
    expect(sheet.contains(document.activeElement)).toBe(true)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    act(() => {
      vi.runAllTimers()
    })
    expect(document.activeElement).toBe(trigger)
  })
})

describe('Tabs keyboard and selection semantics', () => {
  it('moves selection with arrow keys and reflects aria-selected', () => {
    vi.useFakeTimers()
    const host = mount(
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">Satu</TabsTrigger>
          <TabsTrigger value="two">Dua</TabsTrigger>
          <TabsTrigger value="three">Tiga</TabsTrigger>
        </TabsList>
        <TabsContent value="one">Isi satu</TabsContent>
        <TabsContent value="two">Isi dua</TabsContent>
        <TabsContent value="three">Isi tiga</TabsContent>
      </Tabs>,
    )

    const tabs = Array.from(host.querySelectorAll('[role="tab"]')) as HTMLButtonElement[]
    expect(tabs).toHaveLength(3)
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false')

    act(() => {
      tabs[0]?.focus()
      tabs[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      vi.runAllTimers()
    })
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('false')

    act(() => {
      tabs[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      vi.runAllTimers()
    })
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('false')
  })
})

describe('Accordion expanded semantics', () => {
  it('toggles aria-expanded and exposes aria-controls when open', () => {
    const host = mount(
      <Accordion type="single" collapsible>
        <AccordionItem value="item-1">
          <AccordionTrigger>Pemicu satu</AccordionTrigger>
          <AccordionContent>Isi satu</AccordionContent>
        </AccordionItem>
      </Accordion>,
    )

    const trigger = host.querySelector('[data-slot="accordion-trigger"]') as HTMLButtonElement
    expect(trigger).not.toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    act(() => {
      trigger.click()
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.getAttribute('aria-controls')).toBeTruthy()

    act(() => {
      trigger.click()
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
})
