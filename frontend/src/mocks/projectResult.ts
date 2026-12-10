import type { ProjectResult } from '../types'

const mockResult = {
  job_id: 'job_98765abc',
  status: 'COMPLETED',
  overall_confidence: 88.5,
  autonomy_mode: 'NEEDS_INPUT',
  security_report: {
    scanned_files_count: 24,
    safe_files: [
      'README.md',
      'frontend/index.html',
      'frontend/src/main.tsx',
      'frontend/src/App.tsx',
      'frontend/src/types.ts',
      'frontend/src/App.css',
      'frontend/src/services/projectApi.ts',
      'frontend/src/mocks/projectResult.ts',
      'frontend/vite.config.ts',
      'frontend/tsconfig.json',
      'frontend/package.json',
      'frontend/package-lock.json',
      'backend/app/main.py',
      'backend/app/api/projects.py',
      'backend/app/api/export.py',
      'backend/app/services/generator.py',
      'backend/app/services/security_filter.py',
      'backend/app/models/project.py',
      'backend/requirements.txt',
      'docs/architecture.md',
      'docs/template-gemastik.md',
    ],
    blocked_sensitive_files: ['.env', '.env.local', 'config/secret_key.pem'],
  },
  audio_transcript:
    'Aplikasi ini membantu mahasiswa IT mengubah kode GitHub menjadi proposal lomba secara otomatis. Proyek ini mengurangi waktu penyusunan dokumentasi sekaligus membantu tim tetap fokus pada pengembangan produk.',
  outputs: {
    technical_readme:
      '# ProyekRapi AI\n\n## Ringkasan\nProyekRapi AI adalah engine dokumentasi vertikal yang mengubah repositori kode dan konteks bisnis menjadi dua dokumen siap gunakan.\n\n## Tech Stack\n- React.js\n- FastAPI\n- MCP\n- LangChain\n- ChromaDB\n- GroqCloud\n\n## Cara Menjalankan\n```bash\nnpm install\nnpm run dev\n```\n\n## Fitur Utama\n- Pemindaian repositori GitHub\n- Filter keamanan berkas sensitif\n- Generasi README dan proposal\n- Human-in-the-loop review',
    business_sections: [
      {
        section_id: 'sec_1',
        title: 'Bab 1: Latar Belakang & Identifikasi Masalah',
        content:
          'Pengembang perangkat lunak sering mengalami fragmentasi fokus saat harus berhenti menulis kode untuk menyusun proposal, README, atau dokumentasi administratif. ProyekRapi AI menghadirkan alur otomatis yang mengubah konteks teknis menjadi dokumen kompetisi yang terstruktur.',
        confidence_score: 95,
        mode: 'AUTOMATE',
        review_note: null,
        clarification_question: null,
      },
      {
        section_id: 'sec_2',
        title: 'Bab 2: Arsitektur Sistem & Inovasi',
        content:
          'Sistem menggunakan Model Context Protocol untuk mengekstrak struktur repositori, memfilter berkas sensitif, dan menyimpan konteks relevan ke basis vektor. Orkestrator AI kemudian menghasilkan draf teknis dan bisnis secara paralel sambil mempertahankan akurasi sumber.',
        confidence_score: 82,
        mode: 'AUGMENT',
        review_note:
          'Periksa kembali nama library deployment karena tidak ditemukan file konfigurasi Vercel.',
        clarification_question: null,
      },
      {
        section_id: 'sec_3',
        title: 'Bab 3: Dampak dan Target Pengguna',
        content:
          'Dampak dan target pengguna perlu dilengkapi dengan informasi yang lebih spesifik sebelum bagian ini dapat disusun.',
        confidence_score: 64,
        mode: 'NEEDS_INPUT',
        review_note: null,
        clarification_question:
          'Siapa target pengguna utama dan perubahan apa yang diharapkan setelah mereka menggunakan aplikasi?',
      },
    ],
  },
} satisfies ProjectResult

export default mockResult
