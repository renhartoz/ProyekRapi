import type { ReactNode } from 'react'
import { BrandMark } from '../../components/BrandMark'

interface AuthLayoutProps {
  title: string
  subtitle: string
  children: ReactNode
  footer: ReactNode
}

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <main className="auth-gate">
      <section className="auth-gate__intro" aria-label="Tentang ProyekRapi">
        <h2 className="auth-gate__headline">Dari repo ke dokumen yang siap dikirim.</h2>
        <p className="auth-gate__lede">
          Ubah repositori, catatan, dan metrik bisnis menjadi proposal lomba atau handover klien
          tanpa menyusun ulang dari nol.
        </p>
        <p className="auth-gate__note">Template GEMASTIK, NASA Space Apps, dan client handover.</p>
      </section>

      <section className="auth-gate__panel">
        <BrandMark size="lg" />
        <h1 className="auth-gate__title">{title}</h1>
        <p className="auth-gate__subtitle">{subtitle}</p>
        {children}
        {footer}
      </section>
    </main>
  )
}
