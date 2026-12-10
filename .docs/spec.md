# Product Specification: ProyekRapi AI
**Versi:** 1.0 (MVP / Hackathon Ready)  
**Cakupan:** Unified Code-to-Pitch Engine (Web Application + MCP & RAG Pipeline)

---

## 1. Ringkasan Eksekutif
**ProyekRapi AI** adalah sistem otomasi vertikal yang mengubah repositori kode sumber (GitHub) dan konteks bisnis tidak terstruktur (memo suara atau catatan teks) menjadi dua luaran dokumen resmi secara paralel: **Dokumentasi Teknis (`README.md`)** dan **Dokumen Bisnis/Kompetisi (`PDF`)**.

Sistem ini dirancang untuk menghilangkan beban *context switching*, mencegah diskualifikasi akibat kesalahan format administratif, serta menjamin keamanan data repositori melalui isolasi berkas sensitif.

---

## 2. Ruang Lingkup Arsitektur & Pembagian Kepemilikan

### A. Domain AI & Backend (Role 1 & 2 — Single Owner)
Bertanggung jawab atas seluruh pemrosesan data, keamanan, orkestrasi LLM, dan kompilasi dokumen:
1. **MCP Host & GitHub Extractor:** Server Python **FastAPI** yang berkomunikasi dengan **GitHub MCP Server (`FastMCP` + `httpx`)** untuk menarik pohon direktori, `package.json`/`requirements.txt`, konfigurasi *deployment*, dan kode sumber.
2. **Security Filter Layer:** Lapisan penyaring wajib sebelum data masuk ke *vector database* atau LLM. Memblokir mutlak berkas `.env`, `.gitignore`, kunci privat (`*.pem`, `*.key`), serta direktori di luar izin pengguna.
3. **Multimodal & RAG Engine:**
   - **Audio Processing:** Transkripsi memo suara menggunakan **GroqCloud (`whisper-large-v3-turbo`)**.
   - **Chunking & Vector Store:** Pemecahan kode dengan **LangChain** (`RecursiveCharacterTextSplitter`) dan penyimpanan lokal di **ChromaDB** menggunakan embedding lokal (`nomic-embed-text` via Ollama) atau Gemini Embedding.
4. **LLM Orchestrator & Hybrid Guardrails:**
   - **Core Synthesizer:** `openai/gpt-oss-120b` atau `qwen/qwen3.8-27b` (GroqCloud) untuk menghasilkan draf teknis dan bisnis.
   - **Guardrail & Confidence Router:** `openai/gpt-oss-20b` (GroqCloud) untuk mengevaluasi tingkat keyakinan (*confidence score*):
     - **Score > 90% (`AUTOMATE`):** Dokumen dinyatakan valid penuh dan langsung siap ekspor.
     - **Score 70% – 90% (`AUGMENT`):** Sistem menandai bagian spesifik yang membutuhkan tinjauan manusia (*Human-in-the-Loop*) di antarmuka Frontend.
     - **Score < 70% (`NEEDS_INPUT`):** Sistem meminta klarifikasi tambahan dari pengguna.
5. **Document Exporter:** Mesin kompilasi deterministik untuk menghasilkan berkas `README.md` dan `Proposal.pdf` sesuai templat baku (GEMASTIK, NASA Space Apps, atau Client Handover).

### B. Domain Frontend & UX (Role 3 — Dedicated Owner)
Bertanggung jawab atas antarmuka web berbasis **Next.js (React) + Tailwind CSS**:
1. **Halaman Input & Konfigurasi:** Formulir tautan GitHub, pemilihan templat dokumen, opsi pembatasan folder (opsional), serta komponen unggah/rekam memo suara (`.mp3`/`.wav`/`.m4a`).
2. **Status Progress Tracker:** Indikator visual tahapan pemrosesan (*Scanning Repo -> Filtering Security -> Transcribing Audio -> Generating Docs*).
3. **Split-Screen Workspace (Augment Mode):**
   - **Panel Kiri:** Ringkasan konteks yang diekstrak (daftar file aman yang dipindai, daftar file sensitif yang diblokir sebagai bukti keamanan, dan transkrip audio).
   - **Panel Kanan:** Editor draf dokumen dengan *tab* **Technical (`README.md`)** dan **Business (`Proposal`)**. Bagian dengan status `AUGMENT` (70–90%) harus disorot warna kuning (*highlight*) agar pengguna mudah meninjau dan menyuntingnya.
4. **One-Click Export:** Tombol unduh langsung untuk berkas `.md` dan `.pdf`.

---

## 3. Alur Pengguna (End-to-End User Flow)
1. Pengguna membuka aplikasi web dan memasukkan **URL Repositori GitHub** (publik atau dengan token akses).
2. Pengguna memilih **Target Templat** (misal: `GEMASTIK`, `NASA_SPACE_APPS`, atau `CLIENT_HANDOVER`).
3. Pengguna mengunggah **Memo Suara** (atau mengisi catatan teks singkat) mengenai tujuan dan dampak proyek.
4. Pengguna menekan tombol **"Generate Documents"**.
5. Backend memproses permintaan dan mengembalikan respons JSON berisi draf dokumen, laporan keamanan, dan *confidence score* per bagian.
6. Jika terdapat bagian berstatus `AUGMENT`, pengguna melakukan penyuntingan cepat di *Split-Screen Editor*.
7. Pengguna menekan tombol **"Export PDF & Markdown"** untuk mengunduh hasil akhir.

---

## 4. Kebutuhan Non-Fungsional (NFR)
- **Keamanan Data:** Berkas `.env` dan *secret keys* tidak boleh pernah tersimpan di ChromaDB atau terkirim ke API eksternal.
- **Performa MVP:** Waktu proses total dari *submit* hingga draf tampil di layar ditargetkan di bawah **45 detik** untuk repositori ukuran kecil-menengah (< 50 file kode).
- **Kepatuhan Format:** PDF luaran harus memiliki margin konsisten, struktur bab sesuai templat, dan bebas dari simbol *Markdown* mentah yang bocor.