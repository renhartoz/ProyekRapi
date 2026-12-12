import { useRef, type ChangeEvent } from 'react'
import { Check, CreditCard, Upload, X } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { PLAN_INFO } from '../../components/layout/navigation'
import { Avatar, AvatarFallback } from '../../components/ui/avatar'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { SignOutButton } from '../auth/SignOutButton'
import { Separator } from '../../components/ui/separator'
import type { Page, Plan, Theme } from '../../types'

export interface ProfileViewProps {
  theme: Theme
  selectedPlan: Plan
  profileName: string
  profileEmail: string
  profileRole: string
  profileImageUrl: string
  notice: string
  unreadCount: number
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onProfileNameChange: (value: string) => void
  onProfileEmailChange: (value: string) => void
  onProfileRoleChange: (value: string) => void
  onProfileImageChange: (event: ChangeEvent<HTMLInputElement>) => void
  onProfileImageError: () => void
  onProfileSave: () => void
  onNoticeChange: (message: string) => void
}

export function ProfileView({
  theme,
  selectedPlan,
  profileName,
  profileEmail,
  profileRole,
  profileImageUrl,
  notice,
  unreadCount,
  onNavigate,
  onThemeChange,
  onProfileNameChange,
  onProfileEmailChange,
  onProfileRoleChange,
  onProfileImageChange,
  onProfileImageError,
  onProfileSave,
  onNoticeChange,
}: ProfileViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const planInfo = PLAN_INFO[selectedPlan]
  const initial = profileName.trim().charAt(0).toUpperCase() || 'P'

  return (
    <AppShell
      activePage="profile"
      title="Profil pengguna"
      eyebrow="PENGATURAN AKUN"
      theme={theme}
      onThemeChange={onThemeChange}
      unreadCount={unreadCount}
      plan={selectedPlan}
      profileName={profileName}
      profileImageUrl={profileImageUrl}
      onNavigate={onNavigate}
      onProfileImageError={onProfileImageError}
    >
      <div className="flex flex-col gap-6">
        {notice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm"
          >
            <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1">{notice}</span>
            <button
              type="button"
              onClick={() => onNoticeChange('')}
              aria-label="Tutup pemberitahuan"
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
          <Card className="items-center text-center">
            <CardContent className="flex flex-col items-center gap-3">
              <Avatar className="size-20 text-2xl">
                {profileImageUrl ? (
                  <img
                    src={profileImageUrl}
                    alt="Foto profil"
                    className="size-full object-cover"
                    onError={onProfileImageError}
                  />
                ) : (
                  <AvatarFallback>{initial}</AvatarFallback>
                )}
              </Avatar>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                aria-label="Pilih foto profil"
                className="sr-only"
                onChange={onProfileImageChange}
              />
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload aria-hidden="true" />
                Ubah foto profil
              </Button>
              <div className="mt-1">
                <h2 className="text-lg font-semibold">{profileName || 'Nama pengguna'}</h2>
                <p className="text-sm text-muted-foreground">
                  {profileEmail || 'Email belum diisi'}
                </p>
                {profileRole && (
                  <p className="mt-0.5 text-sm text-muted-foreground">{profileRole}</p>
                )}
              </div>
              <Badge variant="outline" className="gap-1.5">
                <CreditCard className="size-3" aria-hidden="true" />
                {planInfo.label}
              </Badge>
              <SignOutButton />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Detail profil</CardTitle>
              <CardDescription>INFORMASI UMUM</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="profile-name" className="text-sm font-semibold">
                  Nama tampilan
                </label>
                <Input
                  id="profile-name"
                  value={profileName}
                  onChange={(event) => onProfileNameChange(event.target.value)}
                  placeholder="Masukkan nama"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="profile-email" className="text-sm font-semibold">
                  Email
                </label>
                <Input
                  id="profile-email"
                  type="email"
                  value={profileEmail}
                  onChange={(event) => onProfileEmailChange(event.target.value)}
                  placeholder="nama@email.com"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="profile-role"
                  className="flex items-center gap-2 text-sm font-semibold"
                >
                  Peran atau organisasi
                  <span className="text-xs font-normal text-muted-foreground">Opsional</span>
                </label>
                <Input
                  id="profile-role"
                  value={profileRole}
                  onChange={(event) => onProfileRoleChange(event.target.value)}
                  placeholder="Contoh: Mahasiswa · Universitas"
                />
              </div>
              <Separator />
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-muted-foreground">
                  Perubahan hanya tersimpan selama sesi prototype ini.
                </p>
                <Button onClick={onProfileSave}>
                  Simpan perubahan
                  <Check aria-hidden="true" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  )
}
