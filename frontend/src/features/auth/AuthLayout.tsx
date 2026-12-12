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
