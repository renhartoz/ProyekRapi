import { LogOut } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { authMode } from '../../lib/auth'
import { useSignOut } from '../../lib/authSession'

export function SignOutButton() {
  const signOut = useSignOut()

  if (authMode !== 'clerk') return null

  return (
    <Button variant="outline" size="sm" onClick={signOut}>
      <LogOut aria-hidden="true" />
      Keluar
    </Button>
  )
}
