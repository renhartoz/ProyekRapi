# ProyekRapi AI - Frontend

Frontend prototype ProyekRapi AI dibuat dengan React, TypeScript, Vite, dan Tailwind CSS. Tailwind digunakan untuk reset dan pola layout bersama; `src/App.css` tetap menangani tema, animasi, dan efek visual khusus agar tampilan yang ada tetap terjaga. Saat backend belum tersedia, aplikasi memakai data mock dari `src/mocks/projectResult.ts`.

## Menjalankan aplikasi

```sh
npm install
npm run dev
```

Frontend lokal berjalan di `http://localhost:3000`, sesuai origin CORS pada `guide.md`.

## Menghubungkan backend

Salin `.env.example` menjadi `.env.local`, lalu atur:

```env
VITE_API_MODE=api
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

Jalankan ulang Vite setelah mengubah environment. Mode `mock` tetap menjadi default jika `VITE_API_MODE` tidak diset ke `api`.

## Pemeriksaan

```sh
npm run lint
npm run typecheck
npm run build
```

Generate memakai `multipart/form-data` sesuai kontrak `/projects/generate`; jawaban `NEEDS_INPUT` dikirim ke `/projects/{job_id}/clarifications`; ekspor mengirim JSON ke `/projects/export` dan mengunduh PDF serta Markdown. Rekaman browser dikonversi ke WAV sebelum dikirim. Backend perlu mengaktifkan CORS untuk `http://localhost:3000`.

Pilihan tema tersimpan di browser. Perubahan profil, termasuk foto, hanya tersedia selama sesi prototype.