import { useState } from 'react'
import { SignIn } from '@clerk/clerk-react'
import { AuthLayout } from './AuthLayout'
import { SignUpView } from './SignUpView'

export function SignInView() {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')

  if (mode === 'sign-up') {
    return <SignUpView onBack={() => setMode('sign-in')} />
  }

  return (
    <AuthLayout
      title="Masuk ke ProyekRapi"
      subtitle="Lanjutkan menyusun proposal lomba Anda."
      footer={
        <button type="button" className="auth-gate__switch" onClick={() => setMode('sign-up')}>
          Belum punya akun? Daftar
        </button>
      }
    >
      <SignIn routing="hash" />
    </AuthLayout>
  )
}
