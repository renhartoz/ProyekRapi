import { SignUp } from '@clerk/clerk-react'
import { BrandMark } from '../../components/BrandMark'

export function SignUpView({ onBack }: { onBack: () => void }) {
  return (
    <main className="auth-gate">
      <div className="auth-gate__panel">
        <BrandMark size="lg" />
        <h1 className="auth-gate__title">Buat akun ProyekRapi</h1>
        <p className="auth-gate__subtitle">Mulai otomatisasi proposal dalam hitungan menit.</p>
        <SignUp routing="hash" />
        <button type="button" className="auth-gate__switch" onClick={onBack}>
          Sudah punya akun? Masuk
        </button>
      </div>
    </main>
  )
}
