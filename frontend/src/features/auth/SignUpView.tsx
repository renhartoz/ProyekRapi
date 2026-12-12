import { SignUp } from '@clerk/clerk-react'
import { AuthLayout } from './AuthLayout'

export function SignUpView({ onBack }: { onBack: () => void }) {
  return (
    <AuthLayout
      title="Buat akun ProyekRapi"
      subtitle="Mulai otomatisasi proposal dalam hitungan menit."
      footer={
        <button type="button" className="auth-gate__switch" onClick={onBack}>
          Sudah punya akun? Masuk
        </button>
      }
    >
      <SignUp routing="hash" />
    </AuthLayout>
  )
}
