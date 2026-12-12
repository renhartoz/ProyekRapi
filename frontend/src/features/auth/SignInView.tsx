import { useState } from 'react'
import { SignIn } from '@clerk/clerk-react'
import { BrandMark } from '../../components/BrandMark'
import { SignUpView } from './SignUpView'

export function SignInView() {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')

  if (mode === 'sign-up') {
    return <SignUpView onBack={() => setMode('sign-in')} />
  }

  return (
    <main className="auth-gate">
      <div className="auth-gate__panel">
        <BrandMark size="lg" />
        <h1 className="auth-gate__title">Masuk ke ProyekRapi</h1>
        <p className="auth-gate__subtitle">Lanjutkan menyusun proposal lomba Anda.</p>
        <SignIn routing="hash" />
        <button type="button" className="auth-gate__switch" onClick={() => setMode('sign-up')}>
          Belum punya akun? Daftar
        </button>
      </div>
    </main>
  )
}
