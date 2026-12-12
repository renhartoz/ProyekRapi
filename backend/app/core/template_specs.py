from dataclasses import dataclass

from app.schemas.artifacts import ArtifactRequirement
from app.schemas.project import TemplateType


@dataclass(frozen=True)
class SectionSpec:
    section_id: str
    title: str
    guidance: str
    required_artifacts: tuple[ArtifactRequirement, ...] = ()


@dataclass(frozen=True)
class TemplateSpec:
    template_type: TemplateType
    display_name: str
    language: str
    tone: str
    template_filename: str
    sections: tuple[SectionSpec, ...]


TEMPLATE_SPECS: dict[TemplateType, TemplateSpec] = {
    TemplateType.GEMASTIK: TemplateSpec(
        template_type=TemplateType.GEMASTIK,
        display_name="GEMASTIK Proposal",
        language="Indonesian",
        tone="Formal academic competition proposal in Bahasa Indonesia",
        template_filename="gemastik.html",
        sections=(
            SectionSpec(
                section_id="sec_1",
                title="Bab 1: Judul & Ringkasan Eksekutif",
                guidance=(
                    "Sajikan judul karya, ringkasan permasalahan, solusi utama, "
                    "serta nilai kebaruan sistem secara ringkas dan persuasif."
                ),
            ),
            SectionSpec(
                section_id="sec_2",
                title="Bab 2: Latar Belakang & Rumusan Masalah",
                guidance=(
                    "Uraikan konteks permasalahan, urgensi, pihak terdampak, "
                    "serta rumusan masalah yang diselesaikan oleh proyek."
                ),
            ),
            SectionSpec(
                section_id="sec_3",
                title="Bab 3: Solusi & Inovasi Produk",
                guidance=(
                    "Jelaskan konsep solusi, fitur unggulan, alur penggunaan, "
                    "dan aspek inovasi dibandingkan pendekatan yang sudah ada."
                ),
            ),
            SectionSpec(
                section_id="sec_4",
                title="Bab 4: Arsitektur Sistem & Implementasi Teknis",
                guidance=(
                    "Paparkan arsitektur perangkat lunak, tumpukan teknologi, "
                    "integrasi komponen, serta detail implementasi berdasarkan repositori."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="table", label="Tabel tumpukan teknologi"),
                    ArtifactRequirement(kind="mermaid", label="Diagram arsitektur sistem"),
                ),
            ),
            SectionSpec(
                section_id="sec_5",
                title="Bab 5: Dampak, Kelayakan, & Target SDGs",
                guidance=(
                    "Analisis dampak sosial-ekonomi, kelayakan implementasi, "
                    "serta kontribusi terhadap target Sustainable Development Goals."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="table", label="Tabel dampak terukur"),
                    ArtifactRequirement(kind="table", label="Tabel target SDGs"),
                ),
            ),
            SectionSpec(
                section_id="sec_6",
                title="Bab 6: Kesimpulan",
                guidance=("Rangkum capaian sistem, manfaat utama, dan arah pengembangan lanjutan."),
            ),
        ),
    ),
    TemplateType.NASA_SPACE_APPS: TemplateSpec(
        template_type=TemplateType.NASA_SPACE_APPS,
        display_name="NASA Space Apps Pitch",
        language="English",
        tone="Concise global hackathon innovation pitch in English",
        template_filename="nasa_space_apps.html",
        sections=(
            SectionSpec(
                section_id="sec_1",
                title="1. Project Summary & Challenge Addressed",
                guidance=(
                    "Summarize the project mission, the specific challenge addressed, "
                    "and the core problem statement."
                ),
            ),
            SectionSpec(
                section_id="sec_2",
                title="2. Solution Overview & Innovation",
                guidance=(
                    "Describe the proposed solution, key capabilities, user workflow, "
                    "and what makes the approach innovative."
                ),
            ),
            SectionSpec(
                section_id="sec_3",
                title="3. Technical Architecture & Data/Tech Stack",
                guidance=(
                    "Detail the system architecture, data sources, frameworks, APIs, "
                    "and implementation verified from the repository."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="table", label="Data sources table"),
                    ArtifactRequirement(kind="mermaid", label="System architecture diagram"),
                ),
            ),
            SectionSpec(
                section_id="sec_4",
                title="4. Real-World Impact & Scalability",
                guidance=(
                    "Explain measurable real-world benefits, target beneficiaries, "
                    "operational feasibility, and scalability potential."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="table", label="Impact and scale table"),
                ),
            ),
            SectionSpec(
                section_id="sec_5",
                title="5. Future Roadmap",
                guidance=(
                    "Outline near-term milestones, technical improvements, and "
                    "long-term deployment plans."
                ),
            ),
        ),
    ),
    TemplateType.CLIENT_HANDOVER: TemplateSpec(
        template_type=TemplateType.CLIENT_HANDOVER,
        display_name="Client Handover Document",
        language="Indonesian",
        tone="Formal professional B2B/freelance software handover in Bahasa Indonesia",
        template_filename="client_handover.html",
        sections=(
            SectionSpec(
                section_id="sec_1",
                title="1. Ringkasan Proyek & Ruang Lingkup Deliverables",
                guidance=(
                    "Ringkas tujuan proyek, ruang lingkup pekerjaan, serta daftar "
                    "deliverables utama yang diserahkan kepada klien."
                ),
            ),
            SectionSpec(
                section_id="sec_2",
                title="2. Spesifikasi Teknis & Arsitektur Sistem",
                guidance=(
                    "Jelaskan arsitektur sistem, dependensi, basis data, dan "
                    "keputusan teknis utama dalam repositori."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="mermaid", label="Diagram modul"),
                ),
            ),
            SectionSpec(
                section_id="sec_3",
                title="3. Panduan Deployment, Konfigurasi Environment, & Akses",
                guidance=(
                    "Berikan langkah deployment, variabel environment yang dibutuhkan, "
                    "serta prosedur pengelolaan akses tanpa menyertakan rahasia."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="table", label="Tabel variabel environment"),
                ),
            ),
            SectionSpec(
                section_id="sec_4",
                title="4. Struktur Repositori & Daftar Endpoint/Fitur Utama",
                guidance=(
                    "Petakan struktur direktori repositori, modul inti, dan "
                    "daftar endpoint atau fitur utama yang tersedia."
                ),
                required_artifacts=(
                    ArtifactRequirement(kind="table", label="Tabel endpoint"),
                    ArtifactRequirement(kind="table", label="Tabel deployment"),
                ),
            ),
            SectionSpec(
                section_id="sec_5",
                title="5. Catatan Pemeliharaan & Serah Terima",
                guidance=(
                    "Cantumkan prosedur pemeliharaan rutin, batasan yang diketahui, "
                    "dan rekomendasi tindak lanjut setelah serah terima."
                ),
            ),
        ),
    ),
}


def get_template_spec(template_type: TemplateType) -> TemplateSpec:
    return TEMPLATE_SPECS[template_type]
