# ProyekRapi AI - Frontend

Frontend ProyekRapi AI dibangun dengan React 19, TypeScript, Vite, dan Tailwind CSS v4, menggunakan komponen shadcn/ui di atas Radix UI serta tipografi Geist (Sans dan Mono). Seluruh token tema terang/gelap, token semantik dan status, serta gaya dasar dikelola terpusat di `src/index.css`; tidak ada stylesheet aplikasi terpisah. Secara bawaan aplikasi terhubung ke API backend langsung (`VITE_API_MODE=api`), dan menyediakan mode demo opt-in menggunakan data contoh dari `src/mocks/projectResult.ts`.

## Menjalankan aplikasi

```sh
npm install
npm run dev
```

Frontend lokal berjalan di `http://localhost:3000`, sesuai origin CORS pada `.docs/guide.md`.

## Menghubungkan backend & mode demo

Salin `.env.example` menjadi `.env.local`, lalu sesuaikan konfigurasi berikut:

```env
VITE_API_MODE=api
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

- `VITE_API_MODE=api` adalah default ketika `VITE_API_MODE` tidak diatur (atau bernilai selain `mock`).
- `VITE_API_MODE=mock` bersifat opt-in untuk pratinjau UI luring tanpa server backend aktif.
- Jalankan ulang Vite dev server setelah mengubah berkas environment.

## Pemeriksaan

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

## Kontrak integrasi API

- **Generate (`POST /api/v1/projects/generate`)**: mengirim `multipart/form-data` (`repo_url`, `template_type`, `audio_file`, `text_notes`, `allowed_folders`). Rekaman mikrofon browser dikonversi ke WAV 16-bit PCM (`memo-suara.wav`, maks. 25 MB) sebelum diunggah.
- **Alur `NEEDS_INPUT` & Klarifikasi**: bagian berstatus `NEEDS_INPUT` menampilkan `review_note` dari backend, mengizinkan penyuntingan draf secara langsung di editor agar siap diekspor, serta menyediakan formulir klarifikasi yang mengirim ulang permintaan ke `POST /api/v1/projects/generate` dengan konteks klarifikasi ditambahkan ke `text_notes`.
- **Export (`POST /api/v1/projects/export`)**: mengirim JSON berisi `job_id`, `template_type`, `project_title`, `technical_readme`, dan `business_sections`, lalu mengunduh `Proposal.pdf` dan `README.md` secara berurutan (beserta tautan unduh manual pada notifikasi toast).
- Backend harus mengaktifkan CORS untuk `http://localhost:3000`.

Pilihan tema tersimpan di `localStorage` browser. Riwayat proyek, notifikasi aktivitas, dan perubahan profil berlaku selama sesi browser aktif.

## Deployment (Vercel)

Frontend dideploy sebagai proyek Vercel terpisah dari backend:

- **Root Directory**: `frontend`
- **Framework Preset**: `Vite`
- **Konfigurasi SPA & Header Keamanan**: `frontend/vercel.json` (menangani rewrite rute ke `/index.html` serta header `X-Content-Type-Options`, `Referrer-Policy`, dan `X-Frame-Options`).
- **Environment Variables**:

```env
VITE_API_MODE=api
VITE_API_BASE_URL=https://<backend-project>.vercel.app/api/v1
VITE_MAX_AUDIO_MB=4
```

- `VITE_MAX_AUDIO_MB=4` menyesuaikan batas ukuran payload HTTP (`4194304` byte) pada Vercel Hobby tier agar file audio tidak memicu `413 Payload Too Large`.