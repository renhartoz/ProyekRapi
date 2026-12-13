# Technical Integration & Collaboration Guide

**Tujuan:** Menjadi kontrak kerja tunggal antara **Role 1 & 2 (Backend/AI)** dan **Role 3 (Frontend)** agar pengembangan berjalan paralel tanpa menunggu satu sama lain (*zero-blocking*).

## 1. Aturan Dasar Kolaborasi

* **Base URL Lokal (Backend):** `http://localhost:8000/api/v1`

* **Base URL Lokal (Frontend):** `http://localhost:3000`

* **CORS Policy:** Backend wajib mengizinkan origin `http://localhost:3000` dan seluruh metode (`GET`, `POST`, `PATCH`, `PUT`, `OPTIONS`).

* **Format Data:** Gunakan `multipart/form-data` untuk endpoint yang menerima file audio, dan `application/json` untuk seluruh respons serta endpoint ekspor.

* **Strategi Paralel (Mocking):** Selama Backend masih menyelesaikan pipeline MCP/RAG, Frontend **wajib** membangun UI menggunakan contoh JSON respons di Bagian 2 dokumen ini sebagai *mock data*.

## 2. Kontrak API (API Contract)

### Kontrak Async Proyek & Job (Phase 2)

Alur async: klien membuat proyek (`202 Accepted`), memantau job, lalu mengambil detail proyek setelah selesai. Seluruh endpoint proyek/job/draft/ekspor wajib menyertakan header `Authorization: Bearer <Clerk JWT>` (kecuali `AUTH_MODE=dev`) dan hanya mengembalikan data milik pengguna yang terautentikasi.

#### A. Buat Proyek Async

* **Method & URL:** `POST /api/v1/projects`
* **Content-Type:** `application/json`
* **Header opsional:** `Idempotency-Key: <string>` — kirim nilai unik per percobaan pembuatan. Replay dengan key yang sama mengembalikan job yang sudah ada (202) tanpa membuat proyek baru atau menambah pemakaian kuota.

```
{
  "repo_url": "https://github.com/user/repo",
  "template_type": "GEMASTIK",
  "text_notes": "Catatan tambahan",
  "allowed_folders": "src,app",
  "metrics": {
    "target_users": "UMKM kuliner di kota tier-2",
    "problem": "Pencatatan stok masih manual.",
    "solution": "Aplikasi inventaris ringan berbasis web.",
    "impact_metrics": [
      { "value": 25, "unit": "%", "source": "survei awal 12 responden" },
      { "value": 10, "unit": "juta", "source": "asumsi" }
    ],
    "competitors": ["Stokku", "CatatStok"],
    "assumptions": ["Biaya server belum divalidasi."]
  }
}
```

`repo_url`, `template_type`, dan `text_notes` (tidak boleh kosong) wajib; `allowed_folders` default string kosong. `metrics` opsional dan disimpan sebagai `business_metrics` pada proyek; nilai ini **bukan** fakta terverifikasi. Batas: `target_users` 2.000 karakter, `problem`/`solution` 4.000, maksimal 50 impact metric/kompetitor/asumsi, `value >= 0` dan finite, `unit` 1–64 karakter, `source` opsional maksimal 500 karakter, kompetitor 300 karakter, asumsi 1.000 karakter. Nilai negatif, `NaN`/`Infinity`, atau teks melebihi batas dibalas `422` validasi.

*Response detail* (`GET /api/v1/projects/{id}`) menambahkan `business_metrics` (objek yang sama atau `null`). Field `metrics` yang sudah ada tetap berisi telemetri operasional (`overall_confidence`, `autonomy_mode`, `duration_ms`) dan tidak dicampur dengan metrik pengguna.

**Response Sukses (`202 Accepted`):**

```
{
  "job_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "project_id": "123e4567-e89b-12d3-a456-426614174000",
  "status": "QUEUED"
}
```

`202` berarti proyek dan job sudah tercatat; respons **tidak** menunggu pipeline selesai. `text_notes` wajib berisi teks (belum ada input audio di alur async); nilai kosong mengembalikan `400 MISSING_CONTEXT` sebelum kuota dipakai atau job di-dispatch. Deduplikasi hanya memakai `Idempotency-Key`; replay key yang sama mengembalikan job yang sama, dan job `QUEUED` yang belum pernah ter-dispatch akan dikirim ulang. Bila dispatch ke worker gagal, backend menandai job `FAILED` non-retryable, mengembalikan kuota, dan merespons `503 INTERNAL_SERVER_ERROR` dengan pesan aman. Kegagalan async terminal (`retryable=false`, termasuk `JOB_TIMEOUT`) juga mengembalikan unit proyek dengan menghapus tepat satu `usage_event_id` yang tersimpan di `job.payload`; refund bersifat idempoten sehingga percobaan ulang tidak memotong kuota dua kali. Kegagalan transien yang masih akan di-retry tidak me-refund agar retry yang sukses tidak menjadi gratis. Setiap job dibatasi `JOB_MAX_SECONDS` (default `180`); Inngest diberi timeout sedikit lebih panjang sebagai jaring pengaman, dan checkpoint per-tahap penuh belum diimplementasikan. Di development/test job dijalankan in-process; di production event `proyekrapi/job.requested` dikirim ke Inngest dan `INNGEST_EVENT_KEY` serta `INNGEST_SIGNING_KEY` wajib diisi.

#### B. Status Job

* **Method & URL:** `GET /api/v1/jobs/{job_id}`

**Response Sukses (`200 OK`):**

```
{
  "job_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "project_id": "123e4567-e89b-12d3-a456-426614174000",
  "status": "RUNNING",
  "step": "GENERATING_SECTIONS",
  "progress": 60,
  "error_code": null,
  "message": null,
  "result_available": false
}
```

* `status`: `QUEUED`, `RUNNING`, `COMPLETED`, atau `FAILED`.
* `step`: `QUEUED`, `SCANNING`, `TRANSCRIBING`, `FILTERING`, `EMBEDDING`, `RETRIEVING`, `GENERATING_README`, `GENERATING_SECTIONS`, `VERIFYING`, `PERSISTING`, `COMPLETED`, atau `FAILED`. Urutan ini mengikuti eksekusi pipeline: `TRANSCRIBING` hanya muncul bila ada audio dan berjalan bersamaan dengan ekstraksi repositori sebelum `FILTERING`.
* `progress`: bilangan bulat `0`–`100`.
* `error_code`/`message`: terisi saat `status` `FAILED`. Kegagalan yang tidak dapat diulang (4xx deterministik atau batas waktu) memakai `retryable=false`; `JOB_TIMEOUT` menandai job yang melewati `JOB_MAX_SECONDS` (default 180 detik).
* `result_available`: `true` bila hasil proyek sudah dapat diambil melalui detail proyek.
* Job berstatus terminal (`COMPLETED`/`FAILED`) tidak berubah lagi; polling boleh dihentikan.
* Status/step tak dikenal di database dikoersi ke `QUEUED` dan dicatat sebagai warning log agar data lama tidak memutus polling.

#### C. Daftar & Detail Proyek

* **Method & URL:** `GET /api/v1/projects?page=1&page_size=20`

`page_size` menerima nilai `1`–`100`. Klien riwayat saat ini meminta halaman pertama dengan `page_size=100` agar sebagian besar proyek tetap terlihat; pemuatan bertahap (load-more) untuk proyek ke-101 dan seterusnya belum dijadwalkan. Baris cache yang tidak muncul pada halaman pertama tetap dipertahankan sebagai halaman tambahan selama `total` server lebih besar dari jumlah item yang dikembalikan.

```
{
  "items": [
    {
      "id": "123e4567-e89b-12d3-a456-426614174000",
      "title": "ProyekRapi AI",
      "repo_url": "https://github.com/user/repo",
      "template_type": "GEMASTIK",
      "status": "COMPLETED",
      "updated_at": "2026-12-12T12:00:00Z",
      "job_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7"
    }
  ],
  "total": 1
}
```

`job_id` adalah id job terbaru untuk proyek tersebut (atau `null` bila belum ada). Klien memakainya untuk melanjutkan polling ketika halaman dimuat ulang: bila baris riwayat berstatus `QUEUED`/`RUNNING` dan `job_id` tersedia, panggil `GET /api/v1/jobs/{job_id}` sampai terminal, tampilkan progres, lalu ambil detail proyek. Baris tanpa `job_id` yang belum selesai tidak boleh langsung dibuka sebagai workspace.

* **Method & URL:** `GET /api/v1/projects/{project_id}`

```
{
  "summary": {
    "id": "123e4567-e89b-12d3-a456-426614174000",
    "title": "ProyekRapi AI",
    "repo_url": "https://github.com/user/repo",
    "template_type": "GEMASTIK",
    "status": "COMPLETED",
    "updated_at": "2026-12-12T12:00:00Z"
  },
  "result": {
    "job_id": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    "status": "COMPLETED",
    "overall_confidence": 88.5,
    "autonomy_mode": "AUGMENT",
    "security_report": {
      "scanned_files_count": 24,
      "blocked_sensitive_files": [".env"],
      "safe_files": ["src/main.py", "package.json"]
    },
    "audio_transcript": "Transkrip contoh",
    "outputs": {
      "technical_readme": "# ProyekRapi AI",
      "business_sections": []
    }
  },
  "section_drafts": { "sec_1": "Draf bagian" },
  "section_versions": { "sec_1": 2 },
  "readme_draft": "# ProyekRapi AI",
  "readme_version": 4,
  "metrics": { "duration_ms": 9000 },
  "business_metrics": {
    "target_users": "UMKM kuliner",
    "problem": "Pencatatan stok manual.",
    "solution": "Aplikasi inventaris.",
    "impact_metrics": [{ "value": 25, "unit": "%", "source": "asumsi" }],
    "competitors": ["Stokku"],
    "assumptions": ["Biaya server belum divalidasi."]
  }
}
```

`readme_draft` mengembalikan draf README yang tersimpan; bila belum pernah disimpan, nilainya jatuh ke `result.outputs.technical_readme`. `readme_version` adalah versi optimistis untuk `PATCH` README berikutnya (default `0`).

`section_versions` berisi versi draf yang sedang tersimpan di server untuk setiap `section_id`. Klien wajib menyemainya saat membuka proyek (atau dari cache detail) dan memakai versi tersebut pada setiap `PATCH` draf, lalu memperbaruinya dari respons simpan. Bila server membalas `409`, klien mengambil detail terbaru untuk membaca versi baru, memperbarui versi bagian yang konflik saja, lalu mencoba menyimpan sekali lagi tanpa membuang teks yang sedang diketik pengguna. Bila percobaan kedua tetap konflik, tampilkan pemberitahuan aman dan pertahankan teks editor.

Selama job belum selesai atau bila proyek belum memiliki hasil, detail proyek membalas `409 CONFLICT`. Job/proyek milik pengguna lain atau yang tidak ada membalas `404 NOT_FOUND` (tidak membocorkan keberadaan resource).

#### D. Simpan Draf Bagian

* **Method & URL:** `PATCH /api/v1/projects/{project_id}/sections/{section_id}`
* **Content-Type:** `application/json`

```
{ "content": "Teks final setelah disunting", "version": 2 }
```

`version` adalah versi draf yang dipegang klien. Bila versi di server sudah berubah, backend mengembalikan `409` dengan envelope error standar (`CONFLICT`) dan klien harus memuat ulang draf terbaru.

**Response Sukses (`200 OK`):**

```
{ "section_id": "sec_1", "content": "Teks final setelah disunting", "version": 3 }
```

Server menyimpan konten lalu menaikkan `version` sebanyak satu; respons berisi versi baru yang harus dipakai klien untuk penyimpanan berikutnya. `section_id` yang tidak ada pada proyek membalas `404 NOT_FOUND`; hanya versi yang sudah usang yang membalas `409 CONFLICT`.

#### E. Simpan Draf README

* **Method & URL:** `PATCH /api/v1/projects/{project_id}/readme`
* **Content-Type:** `application/json`

```
{ "content": "# README teknis terbaru", "version": 4 }
```

`version` adalah `readme_version` yang dipegang klien. Backend memperbarui secara kondisional dan menaikkan `readme_version` satu langkah; versi usang membalas `409 CONFLICT`. Proyek milik pengguna lain atau tidak ada membalas `404 NOT_FOUND`.

**Response Sukses (`200 OK`):**

```
{ "content": "# README teknis terbaru", "version": 5 }
```

Frontend menyemai versi README dari detail proyek (atau cache detail), menyimpan otomatis dengan debounce, dan saat menerima `409` memuat detail sekali untuk mengambil versi terbaru, mempertahankan teks pengguna, lalu mencoba sekali lagi.

#### F. Ekspor Proyek

* **Method & URL:** `POST /api/v1/projects/{project_id}/exports`
* **Content-Type:** `application/json`

**Response Sukses (`200 OK`):**

```
{
  "download_urls": {
    "pdf_url": "http://localhost:8000/api/v1/downloads/7c9e6679-7425-40de-944b-e07fc1f90ae7_proposal.pdf",
    "readme_url": "http://localhost:8000/api/v1/downloads/7c9e6679-7425-40de-944b-e07fc1f90ae7_README.md"
  }
}
```

Aturan penyimpanan (`local`, `r2`, `vercel_blob`) sama dengan endpoint ekspor lama. Ekspor async tetap dibatasi rate limit dan mengonsumsi kuota ekspor bulanan seperti endpoint lama. Bila hasil proyek belum tersedia, endpoint membalas `409 CONFLICT`; proyek milik pengguna lain atau yang tidak ada membalas `404 NOT_FOUND`.

### Endpoint 1: Generate Dokumen Ganda (Legacy Sinkron)

Memulai pemindaian repositori, transkripsi audio, dan generasi draf awal.

Endpoint ini dipertahankan untuk satu rilis selama migrasi ke alur async. Endpoint tetap mengonsumsi kuota dan **tidak** membuat job async; frontend baru wajib memakai `POST /api/v1/projects`. Karena tidak memiliki `project_id`/`job_id` tersimpan, endpoint legacy tidak mengindeks chunk ke vector store; pengambilan konteks RAG hanya tersedia pada alur async.

* **Method & URL:** `POST /api/v1/projects/generate`

* **Content-Type:** `multipart/form-data`

**Request Payload (Form Fields):**

| Field | Tipe | Wajib | Keterangan | 
| ----- | ----- | ----- | ----- | 
| `repo_url` | `string` | Ya | URL repositori GitHub (misal: `https://github.com/user/repo`) | 
| `template_type` | `string` | Ya | Pilihan enum: `GEMASTIK`, `NASA_SPACE_APPS`, `CLIENT_HANDOVER` | 
| `audio_file` | `file` | Opsional\* | File audio `.mp3`, `.wav`, atau `.m4a` (maks. 25MB) | 
| `text_notes` | `string` | Opsional\* | Catatan teks manual (*wajib isi salah satu: audio atau teks*) | 
| `allowed_folders` | `string` | Opsional | Daftar folder dipisah koma (misal: `src,app`) untuk isolasi izin | 

**Response Sukses (`200 OK`):**

```
{
  "job_id": "job_98765abc",
  "status": "COMPLETED",
  "overall_confidence": 88.5,
  "autonomy_mode": "AUGMENT",
  "security_report": {
    "scanned_files_count": 24,
    "blocked_sensitive_files": [".env", ".env.local", "config/secret_key.pem"],
    "safe_files": ["src/main.py", "package.json"]
  },
  "audio_transcript": "Aplikasi ini membantu mahasiswa IT mengubah kode GitHub menjadi proposal lomba secara otomatis...",
  "outputs": {
    "technical_readme": "# ProyekRapi AI\n\n## Tech Stack\n- FastAPI\n- Next.js...",
    "business_sections": [
      {
        "section_id": "sec_1",
        "title": "Bab 1: Latar Belakang & Identifikasi Masalah",
        "content": "Pengembang perangkat lunak sering mengalami fragmentasi fokus...",
        "confidence_score": 95.0,
        "mode": "AUTOMATE",
        "review_note": null
      },
      {
        "section_id": "sec_2",
        "title": "Bab 2: Arsitektur Sistem & Inovasi",
        "content": "Sistem menggunakan protokol MCP untuk menarik dependensi...",
        "confidence_score": 82.0,
        "mode": "AUGMENT",
        "review_note": "Periksa kembali nama library deployment karena tidak ditemukan file konfigurasi Vercel."
      }
    ]
  }
}

```

### Endpoint 2: Export Dokumen Final (PDF & Markdown)

Mengirimkan draf yang sudah ditinjau/disunting pengguna di Frontend untuk dikompilasi menjadi berkas siap unduh.

* **Method & URL:** `POST /api/v1/projects/export`

* **Content-Type:** `application/json`

**Request Body:**

```
{
  "job_id": "job_98765abc",
  "template_type": "GEMASTIK",
  "project_title": "ProyekRapi AI",
  "technical_readme": "# ProyekRapi AI\n...",
  "business_sections": [
    {
      "section_id": "sec_1",
      "title": "Bab 1: Latar Belakang & Identifikasi Masalah",
      "content": "Teks final setelah disunting pengguna..."
    }
  ]
}

```

**Response Sukses (`200 OK`):**

```
{
  "download_urls": {
    "pdf_url": "http://localhost:8000/api/v1/downloads/job_98765abc_proposal.pdf",
    "readme_url": "http://localhost:8000/api/v1/downloads/job_98765abc_README.md"
  }
}

```

Nilai `pdf_url` dan `readme_url` bergantung pada `EXPORT_STORAGE`:

* `local`: mengembalikan `/api/v1/downloads/{filename}`. Berkas disimpan di bawah direktori pengguna yang terautentikasi (`EXPORT_DIR/{user_id}/`) dan hanya dapat diunduh oleh pengguna yang sama.
* `r2`: mengembalikan *signed URL* Cloudflare R2 (kedaluwarsa 600 detik) untuk key `exports/{user_id}/{filename}`.
* `vercel_blob`: mengembalikan URL HTTPS Vercel Blob yang persisten (dipertahankan sementara selama jendela migrasi ke R2).

### Endpoint 3: Informasi Pengguna Terautentikasi

Mengembalikan profil pengguna yang sedang login. Wajib menyertakan header `Authorization: Bearer <Clerk JWT>` kecuali pada `AUTH_MODE=dev`.

* **Method & URL:** `GET /api/v1/me`

**Response Sukses (`200 OK`):**

```
{
  "id": "123e4567-e89b-12d3-a456-426614174000",
  "clerk_user_id": "user_2abc123",
  "email": "pengguna@email.com",
  "name": "Pengguna ProyekRapi",
  "plan": "free"
}
```

Pada `AUTH_MODE=dev`, endpoint ini mengembalikan pengguna lokal deterministik (`clerk_user_id: "dev_user"`) tanpa header autentikasi.

### Endpoint 4: Kuota & Entitlement Pengguna

Mengembalikan plan aktif, batas periode berjalan, dan sisa kuota proyek/ekspor pengguna yang sedang login. Wajib menyertakan header `Authorization: Bearer <Clerk JWT>` kecuali pada `AUTH_MODE=dev`.

* **Method & URL:** `GET /api/v1/usage`

**Response Sukses (`200 OK`):**

```
{
  "plan": "free",
  "period_start": "2026-12-01T00:00:00Z",
  "period_end": "2027-01-01T00:00:00Z",
  "projects": { "used": 0, "limit": 3, "remaining": 3 },
  "exports": { "used": 0, "limit": 10, "remaining": 10 }
}
```

* `plan`: `free`, `pro`, atau `project_pack`.
* `period_start`/`period_end`: batas periode kalender UTC berjalan (awal/akhir bulan).
* `projects`/`exports`: pemakaian (`used`), batas (`limit`), dan sisa kuota (`remaining`) pada periode berjalan. Kuota `free`/`pro` dihitung bulanan; `project_pack` bersifat satu kali (1 proyek, 3 ekspor) dan tidak reset bulanan.

Pada `AUTH_MODE=dev` tanpa database, endpoint ini tetap mengembalikan plan default (`free`) dengan pemakaian nol.

### Standar Error Response (Semua Endpoint)

Jika terjadi kegagalan, Backend wajib mengembalikan format seragam agar Frontend dapat menampilkan *toast/alert* yang jelas:

```
{
  "error_code": "INVALID_REPO_URL",
  "message": "Repositori tidak ditemukan atau bersifat privat tanpa token akses."
}

```

*Kode Error Baku:* `INVALID_REPO_URL` (400), `MISSING_CONTEXT` (400), `INVALID_INPUT` (400), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMIT_EXCEEDED` (429), `RATE_LIMITER_UNAVAILABLE` (503), `UNAUTHORIZED` (401), `INTERNAL_SERVER_ERROR` (500).

## Production Access & Health

**Autentikasi:** Setiap endpoint proyek/ekspor wajib menyertakan header `Authorization: Bearer <Clerk JWT>`. Token diterbitkan oleh Clerk dan divalidasi backend terhadap issuer, JWKS, dan `azp` yang dikonfigurasi. Endpoint publik yang tidak memerlukan autentikasi: `/`, `/api/v1/health`, `/api/v1/health/vector`, dan webhook.

**Konfigurasi environment:**

| Variabel | Nilai Lokal | Keterangan |
| ----- | ----- | ----- |
| `ENVIRONMENT` | `development` | `development`, `test`, atau `production`. Pada `production`, backend gagal menyala (*fail-fast*) bila ada kunci wajib yang kosong, `AUTH_MODE` bukan `clerk`, `EXPORT_STORAGE` bukan `r2`, `VECTOR_STORE` bukan `postgres`, `EMBEDDING_PROVIDER` bukan `gemini`, atau `CORS_ORIGINS` kosong/`http://localhost:3000`. |
| `AUTH_MODE` | `dev` | `dev` untuk melewati autentikasi Clerk di lokal, `clerk` untuk produksi. |
| `DATABASE_URL` | *(kosong)* | URL Neon untuk runtime: `postgresql+asyncpg://user:pass@host/db?ssl=require`. asyncpg memakai parameter `ssl`, bukan `sslmode`; backend menerjemahkan `sslmode` lama ke `ssl` dan mempertahankan parameter query lain. |
| `DATABASE_DIRECT_URL` | *(kosong)* | URL Neon langsung (non-pooled) untuk `alembic upgrade head`: `postgresql://user:pass@host/db?sslmode=require`. Alembic memakai driver sinkron psycopg 3. |
| `VECTOR_STORE` | `postgres` | `postgres` atau `chroma`. `postgres` menyimpan embedding di tabel `document_chunks` (pgvector, `vector(768)`); `chroma` hanya untuk lokal. `postgres` **wajib** dipasangkan dengan `EMBEDDING_PROVIDER=vercel_gateway` (Qwen3-Embedding-8B via Vercel AI Gateway, 4096 dimensi dipotong dan dinormalisasi ke 768) atau `gemini`; kombinasi `postgres` + `chroma_onnx` ditolak saat `build_vector_store`/startup karena dimensinya tidak cocok. Pada `ENVIRONMENT=production`, `VECTOR_STORE` wajib `postgres` dan `EMBEDDING_PROVIDER` wajib `vercel_gateway` atau `gemini`. Query pgvector mengambil kandidat berlebih (`top_k * 8`, maksimum 200) lalu memotong ke `top_k` agar chunk job lain tidak menghabiskan hasil. |
| `EXPORT_STORAGE` | `local` | `local`, `r2`, atau `vercel_blob`. Mode `r2` memakai kunci `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, dan `R2_ENDPOINT`; mode `local` menyimpan ke `EXPORT_DIR` per direktori pengguna. Pada `ENVIRONMENT=production`, wajib `r2` — mode `local` dan `vercel_blob` membuat backend gagal menyala (*fail-fast*). |
| `SENTRY_DSN` | *(kosong)* | DSN Sentry opsional. Saat kosong, backend dan frontend tidak menginisialisasi Sentry. |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.1` | Sampel performance Sentry (0.0–1.0). |

**Rate limit & kuota:** `POST /api/v1/projects/generate` dibatasi 10 request/60 detik per pengguna dan `POST /api/v1/projects/export` 20 request/60 detik per pengguna. Setelah generate/export sukses, pemakaian kuota bulanan (free: 3 proyek/10 ekspor; pro: `MONTHLY_PROJECT_LIMIT`/`MONTHLY_EXPORT_LIMIT`; project_pack: 1 proyek/3 ekspor) dicatat. Melebihi bucket atau kuota mengembalikan `429 RATE_LIMIT_EXCEEDED`. Di dev/test tanpa `RATE_LIMIT_ENABLED=true` dan Upstash, rate limit dilewati.

**Health check (`GET /api/v1/health`):** Mengembalikan status proses tanpa menghubungi layanan eksternal.

```
{
  "status": "ok",
  "checks": {
    "config": "ok",
    "database": "configured",
    "storage": "configured",
    "auth": "clerk"
  }
}
```

* `status`: `ok` bila seluruh konfigurasi wajib tersedia, `degraded` bila ada yang belum dikonfigurasi.
* `config`: `ok` atau `missing` (ada kunci wajib yang kosong).
* `database`: `configured` bila `DATABASE_URL` diisi, selain itu `not_configured`.
* `storage`: `configured` bila memakai penyimpanan selain lokal (R2/Vercel Blob), selain itu `local`.
* `auth`: `clerk` atau `dev`.

**Health check vector (`GET /api/v1/health/vector`):** Publik, tidak memerlukan autentikasi, dan tidak pernah mengembalikan kredensial. Endpoint menghitung jumlah chunk pada backend vektor aktif dan mengukur latensi probe.

```
{
  "status": "ok",
  "backend": "postgres",
  "dimension": 768,
  "chunk_count": 128,
  "latency_ms": 4
}
```

* `status`: `ok` bila backend dapat dijangkau, `error` bila tidak.
* `backend`: `postgres` atau `chroma`.
* `dimension`: `768` untuk pgvector; `768` untuk Gemini/`384` untuk ONNX pada Chroma.
* `chunk_count`: jumlah baris `document_chunks` (Postgres) atau jumlah chunk Chroma.
* `latency_ms`: durasi probe dalam milidetik.
* Saat gagal, respons tetap memakai bentuk di atas dengan `status: "error"`, `chunk_count: 0`, dan `code: "VECTOR_STORE_UNAVAILABLE"`; detail exception dan koneksi tidak diekspos.

**Security headers, request ID & observability:**

* Setiap respons backend menyertakan header keamanan: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, dan `Content-Security-Policy`. Pada `ENVIRONMENT=production`, header `Strict-Transport-Security: max-age=31536000; includeSubDomains` juga dikirim.
* Setiap respons menyertakan `X-Request-ID`. Backend memakai nilai masuk bila valid (maks. 128 karakter, `[A-Za-z0-9._:-]`), selain itu membuat UUID baru. Request ID hanya muncul di header — tidak ditambahkan ke body error, sehingga envelope `{error_code, message}` tetap tidak berubah.
* Log request terstruktur (JSON) mencatat `request_id`, `method`, `path`, `status`, dan `duration_ms`. Header otorisasi, API key, payload audio, dan isi repositori tidak pernah dicatat; kunci sensitif di-redact.

**CSP & asal API (frontend):** CSP frontend (`frontend/vercel.json`) mengizinkan `'self'`, `http://localhost:8000`, `https://*.clerk.accounts.dev`, `https://fonts.googleapis.com` (stylesheet) dan `https://fonts.gstatic.com` (font Geist/Geist Mono). Pada deployment produksi, ganti placeholder `https://<API_ORIGIN>` pada `connect-src` dengan asal backend yang sebenarnya (bagian origin dari `VITE_API_BASE_URL`, mis. `https://proyekrapi-backend.vercel.app`). Tanpa penggantian ini, panggilan `fetch` lintas-origin ke backend akan diblokir CSP.

## Document Intelligence & Artefak (Phase 3)

### Fakta repositori deterministik

Setiap job membangun *fact pack* dari data yang sudah diambil pipeline (tree, commit terbaru, manifest, dan berkas aman) dan menyimpannya di `projects.facts` (migration `0006`). Sumbernya:

- bahasa utama, topik, jumlah berkas, ringkasan direktori, dan hitungan bahasa;
- tech stack dari `package.json`, `pyproject.toml`, `requirements.txt`, `go.mod`, `Cargo.toml`, `composer.json`, `Gemfile`, `pom.xml`;
- endpoint server yang terdeteksi dari dekorator FastAPI/Flask dan registrasi `app`/`router`/`server`/`fastify` (panggilan klien seperti `api.get(...)` diabaikan);
- berkas tes, framework tes, deployment/CI, nama variabel environment, dan commit terbaru;
- hitungan berkas aman/diblokir.

Manifest yang hilang atau rusak menghasilkan nilai kosong, bukan error. Fakta dikirim ke prompt sebagai blok berlabel **untrusted reference data** dan model diminta mengabaikan instruksi di dalamnya. Jangan memperlakukan teks repositori sebagai instruksi.

### Metrik bisnis pengguna

Metrik berasal dari formulir "Fakta & metrik" (langkah 04), disimpan di `projects.business_metrics` (migration `0007`), dan dikirim ke prompt sebagai blok terpisah **USER-PROVIDED METRICS (unverified)**. Setiap impact metric wajib punya `value` dan `unit`; `source` opsional (kosong diperlakukan sebagai user-provided). UI memberi label "User-provided" atau "Asumsi". Metrik tidak pernah digabung ke fact pack dan tidak boleh disebut sebagai fakta terverifikasi.

### Kontrak artefak per template

| Template | Bagian | Artefak wajib |
| ----- | ----- | ----- |
| `GEMASTIK` | Bab 4 | Tabel tumpukan teknologi, diagram Mermaid arsitektur sistem |
| `GEMASTIK` | Bab 5 | Tabel dampak terukur, tabel target SDGs |
| `NASA_SPACE_APPS` | Section 3 | Data sources table, system architecture diagram |
| `NASA_SPACE_APPS` | Section 4 | Impact and scale table |
| `CLIENT_HANDOVER` | Bagian 2 | Diagram Mermaid modul |
| `CLIENT_HANDOVER` | Bagian 3 | Tabel variabel environment |
| `CLIENT_HANDOVER` | Bagian 4 | Tabel endpoint, tabel deployment |

Tabel harus GFM valid (baris header + baris delimiter `| --- | --- |`). Diagram harus berupa fenced block dengan info string `mermaid` dan header yang dikenal (`flowchart`, `graph`, `sequenceDiagram`, `classDiagram`, `stateDiagram`, `erDiagram`, `journey`, `gantt`, `pie`, `mindmap`, `timeline`, `gitGraph`). Jangan memakai HTML mentah atau markdown di dalam diagram.

### Validasi dan penurunan mode

Setelah generasi, backend memvalidasi setiap bagian:

- artefak wajib ada dan valid secara struktural;
- klaim persentase (`40%`) dan mata uang (`Rp`, `$`, `USD`, `IDR`, `EUR`, `SGD`) harus cocok dengan metrik pengguna; bilangan bulat biasa tanpa satuan (termasuk tahun) tidak divalidasi; blok kode diabaikan.

Validasi angka berlaku untuk bagian bisnis (yang memiliki mode otonomi). README teknis tetap disertakan dalam ekspor, tetapi tidak memiliki mode `AUTOMATE`/`AUGMENT`, sehingga klaim angka di README tidak menurunkan mode; tinjau README secara manual sebelum ekspor.

Bila validasi gagal, isi bagian **tidak** dihapus atau ditulis ulang. Mode bagian diturunkan ke `AUGMENT` (mode `NEEDS_INPUT` dipertahankan), `review_note` diberi alasan yang bisa dibaca pengguna, dan mode agregat dihitung ulang. Bagian yang gagal tidak boleh tetap `AUTOMATE`.

### Pratinjau workspace

Editor dokumen punya tombol **Sunting / Pratinjau**. Pratinjau memakai `react-markdown` + `remark-gfm`, merender tabel GFM, dan memuat `mermaid` secara dinamis hanya saat ada blok diagram. HTML mentah diabaikan; tautan hanya `http`/`https`/`mailto` absolut (selain itu menjadi teks); gambar hanya `https`; diagram yang gagal dirender menampilkan sumbernya. Tidak ada `dangerouslySetInnerHTML`.

### Ekspor PDF

Saat ekspor, blok Mermaid diubah menjadi PNG melalui `mmdc` + Chromium lalu disematkan sebagai data URI. Hasil render di-cache berdasarkan hash sumber. Bila `mmdc` tidak tersedia, timeout, atau gagal, PDF tetap dibuat dan menampilkan blok kode Mermaid yang aman beserta catatan; ekspor tidak gagal karena diagram. Konfigurasi: `MERMAID_RENDER_ENABLED` (default `true`), `MERMAID_CLI_PATH` (default `mmdc`), `MERMAID_RENDER_TIMEOUT_SECONDS` (default `20`). Image Docker backend menyertakan Node.js, Chromium, dan `@mermaid-js/mermaid-cli`, sehingga ukurannya bertambah signifikan.

## Billing & Langganan (Phase 4)

### Paket dan harga

Harga dan kuota dimiliki server, bukan klien:

| Paket | Harga | Kuota | Penagihan |
| ----- | ----- | ----- | ----- |
| `free` | Rp0 | 3 proyek / 10 ekspor per bulan | — |
| `project_pack` | Rp29.000 | 1 proyek / 3 ekspor, tanpa reset bulanan | invoice sekali bayar |
| `pro` | Rp99.000 | 20 proyek / 100 ekspor per bulan | invoice bulanan atau subscription |
| `internal` | tidak dijual | tak terbatas, tanpa kedaluwarsa | allowlist manual |

`internal` hanya diberikan lewat `INTERNAL_CLERK_USER_IDS` atau `INTERNAL_EMAILS` (atau kolom `users.plan`), tidak muncul di katalog, dan tidak bisa dibeli.

### Endpoint

- `GET /api/v1/billing/plans` — katalog publik, paket aktif, dan `subscriptions_enabled`.
- `GET /api/v1/billing/status` — paket, sumber, status, akhir periode, pemakaian, dan 10 invoice terakhir.
- `POST /api/v1/billing/checkout` — body `{plan, mode}` + header `Idempotency-Key`. Harga dipilih server; replay key yang sama mengembalikan invoice yang sama.
- `POST /api/v1/billing/cancel` — membatalkan perpanjangan subscription pada akhir periode.
- `POST /api/v1/webhooks/xendit` — publik; wajib header `x-callback-token`.

`mode=invoice` memakai invoice Xendit (QRIS, VA, e-wallet, kartu). `mode=subscription` hanya untuk `pro` dan hanya aktif bila `XENDIT_SUBSCRIPTIONS_ENABLED=true`; alurnya memakai Payment Session `SUBSCRIPTION` dengan `api-version: 2026-01-01`.

### Webhook dan entitlement

- Token dibandingkan constant-time; token salah → `401 INVALID_WEBHOOK`.
- Event disimpan di `payment_events` dengan indeks unik `(provider, provider_event_id)`; duplikat dibalas `200` tanpa memberi entitlement lagi.
- Invoice `PAID` hanya memberi akses bila nominal cocok. `EXPIRED`/`FAILED` tidak memberi akses.
- `project_pack` aktif tanpa kedaluwarsa; `pro` diperpanjang satu bulan dari `max(now, current_period_end)`.
- Subscription: `recurring_plan.activated`/`recurring.cycle.succeeded` memperpanjang; `cycle.failed` menjadi `past_due` (akses tetap sampai akhir periode); inaktivasi menjadi `canceled`.
- Setelah `current_period_end` lewat, pembacaan entitlement berikutnya menurunkan pengguna ke `free`.

### Sandbox Xendit

1. Buat akun Xendit dan gunakan **test mode**; salin secret key test.
2. Isi `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, dan `BILLING_ENABLED=true` di backend.
3. Set webhook invoice ke `https://<backend>/api/v1/webhooks/xendit` dan isi token verifikasi yang sama.
4. Jalankan `cd backend && uv run python scripts/billing_smoke.py --amount 29000` untuk membuat invoice sandbox, lalu bayar lewat simulator/test channel.
5. Set `XENDIT_INVOICE_DURATION_SECONDS` sesuai kebutuhan (default 7 hari). Tidak ada invoice tanpa batas waktu; perpanjangan otomatis hanya lewat subscription bertoken.

### Produksi

`BILLING_ENABLED=true` di production mewajibkan `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN`, URL redirect non-localhost, dan harga positif; backend gagal menyala bila salah satu hilang. Kartu/token tidak pernah disimpan; checkout memakai halaman Xendit. Endpoint checkout dibatasi 5 permintaan/60 detik per pengguna.

### Retensi dan penghapusan data

Ekspor PDF/Markdown disimpan maksimal `EXPORT_RETENTION_DAYS` (default 30) lalu dibersihkan oleh `backend/scripts/cleanup_exports.py`. Audio tidak pernah disimpan. Saat akun Clerk dihapus, webhook `POST /api/v1/webhooks/clerk` (diverifikasi dengan `CLERK_WEBHOOK_SECRET`) menghapus proyek, job, draf, chunk, usage, dan berkas ekspor, membatalkan serta membersihkan subscription, lalu menganonimkan baris pengguna; invoice/payment event tetap untuk catatan akuntansi tanpa PII. Detail ada di `.docs/privacy-retention.md`; prosedur insiden ada di `.docs/incident-runbook.md`.

## 3. Panduan Implementasi UI Berdasarkan Guardrails (Untuk Role 3)

Agar fitur **Hybrid Guardrails** terlihat menonjol saat demo:

1. **Badge Keamanan (`security_report`):** Tampilkan kotak hijau/biru di panel kiri yang menuliskan: *"Aman: X berkas sensitif (`.env`, dll.) otomatis diblokir sebelum pemrosesan AI."*

2. **Visualisasi Confidence Score (`business_sections`):**

   * Jika `mode === "AUTOMATE"` (`> 90%`): Tampilkan badge hijau **"Terverifikasi Otomatis"**.

   * Jika `mode === "AUGMENT"` (`70% - 90%`): Beri border kuning pada *textarea* bagian tersebut dan tampilkan pesan dari `review_note` sebagai panduan revisi pengguna.

3. **Klarifikasi di mode API:** tombol **"Kirim klarifikasi & generate ulang"** dinonaktifkan dan diganti pemberitahuan bahwa regenerasi akan menjadi pekerjaan asinkron pada fase berikutnya. Frontend mode API **tidak** boleh memanggil endpoint legacy `POST /projects/generate` untuk regenerasi; pengguna menyunting draf langsung. Alur demo/mock tetap menampilkan pesan demo dan tidak memanggil backend.

## 4. Checklist Integrasi (Milestone Sinkronisasi)

* \[ \] **Hari 1:** Role 1 & 2 menyiapkan *mock endpoint* FastAPI yang mengembalikan JSON statis sesuai Bagian 2 agar Role 3 bisa langsung menghubungkan `fetch`/`axios`.

* \[ \] **Hari 2:** Role 1 & 2 mengganti *mock endpoint* dengan pipeline nyata (MCP + Security Filter + Groq STT + RAG). Role 3 menyelesaikan *Split-Screen Editor*.

* \[ \] **Hari 3:** Pengujian *end-to-end* bersama menggunakan 1 repositori GitHub nyata + 1 file audio wawancara untuk memverifikasi ekspor PDF dan `README.md`.