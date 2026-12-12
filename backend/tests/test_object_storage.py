from pathlib import Path
from unittest.mock import MagicMock

import pytest

from app.core.auth import CurrentUser
from app.core.config import Settings
from app.schemas.project import ExportBusinessSection, ExportProjectRequest, TemplateType
from app.services.exporter import DocumentExporter
from app.services.object_storage import LocalObjectStorage, R2ObjectStorage
from app.services.storage import SIGNED_URL_EXPIRY_SECONDS, ExportStorage

PDF_CONTENT_TYPE = "application/pdf"
README_CONTENT_TYPE = "text/markdown; charset=utf-8"


def _export_request(job_id: str) -> ExportProjectRequest:
    return ExportProjectRequest(
        job_id=job_id,
        template_type=TemplateType.GEMASTIK,
        project_title="ProyekRapi AI",
        technical_readme="# ProyekRapi AI",
        business_sections=[
            ExportBusinessSection(
                section_id="sec_1",
                title="Bab 1",
                content="Teks final.",
            )
        ],
    )


def test_local_object_storage_stores_under_root_key(tmp_path: Path) -> None:
    storage = LocalObjectStorage(tmp_path / "exports")
    storage.put("user-1/file.pdf", b"%PDF-", PDF_CONTENT_TYPE)
    target = tmp_path / "exports" / "user-1" / "file.pdf"
    assert target.is_file()
    assert target.read_bytes() == b"%PDF-"
    assert storage.signed_get_url("user-1/file.pdf", 600) == "/api/v1/downloads/file.pdf"
    storage.delete("user-1/file.pdf")
    assert not target.exists()


def test_local_object_storage_rejects_escaping_key(tmp_path: Path) -> None:
    storage = LocalObjectStorage(tmp_path / "exports")
    with pytest.raises(ValueError, match="escapes root"):
        storage.put("../escape.pdf", b"x", PDF_CONTENT_TYPE)
    with pytest.raises(ValueError, match="escapes root"):
        storage.signed_get_url("../../etc/passwd", 600)


def test_r2_object_storage_uses_boto3_s3_client(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = Settings(
        _env_file=None,
        r2_bucket="bucket",
        r2_endpoint="https://account.r2.cloudflarestorage.com",
        r2_access_key_id="access-key",
        r2_secret_access_key="secret-key",
    )
    fake_client = MagicMock()
    fake_client.generate_presigned_url.return_value = "https://signed.example.com/object?sig=abc"
    captured: dict[str, object] = {}

    def _fake_client(service_name: str, **kwargs: object) -> MagicMock:
        captured["service_name"] = service_name
        captured.update(kwargs)
        return fake_client

    monkeypatch.setattr("app.services.object_storage.boto3.client", _fake_client)

    storage = R2ObjectStorage(settings)

    assert captured["service_name"] == "s3"
    assert captured["endpoint_url"] == "https://account.r2.cloudflarestorage.com"
    assert captured["aws_access_key_id"] == "access-key"
    assert captured["aws_secret_access_key"] == "secret-key"
    assert captured["region_name"] == "auto"

    storage.put("exports/user-1/file.pdf", b"%PDF-", PDF_CONTENT_TYPE)
    fake_client.put_object.assert_called_once_with(
        Bucket="bucket",
        Key="exports/user-1/file.pdf",
        Body=b"%PDF-",
        ContentType=PDF_CONTENT_TYPE,
        ContentDisposition='attachment; filename="file.pdf"',
    )

    url = storage.signed_get_url("exports/user-1/file.pdf", 600)
    fake_client.generate_presigned_url.assert_called_once_with(
        "get_object",
        Params={
            "Bucket": "bucket",
            "Key": "exports/user-1/file.pdf",
            "ResponseContentDisposition": 'attachment; filename="file.pdf"',
        },
        ExpiresIn=600,
    )
    assert url == "https://signed.example.com/object?sig=abc"

    storage.delete("exports/user-1/file.pdf")
    fake_client.delete_object.assert_called_once_with(
        Bucket="bucket", Key="exports/user-1/file.pdf"
    )


@pytest.mark.asyncio
async def test_export_storage_publish_local_writes_under_user_dir(tmp_path: Path) -> None:
    export_dir = tmp_path / "exports"
    settings = Settings(_env_file=None, export_dir=str(export_dir), export_storage="local")
    storage = ExportStorage(settings=settings, exporter=DocumentExporter(settings=settings))

    user = CurrentUser(id="user-a", clerk_user_id="clerk_user_a")
    urls = await storage.publish(_export_request("job_local1"), user)

    assert urls.pdf_url == "http://localhost:8000/api/v1/downloads/job_local1_proposal.pdf"
    assert urls.readme_url == "http://localhost:8000/api/v1/downloads/job_local1_README.md"
    assert (export_dir / "user-a" / "job_local1_proposal.pdf").is_file()
    assert (export_dir / "user-a" / "job_local1_README.md").is_file()
    assert not (export_dir / "job_local1_proposal.pdf").exists()


@pytest.mark.asyncio
async def test_export_storage_publish_r2_returns_signed_urls(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    settings = Settings(
        _env_file=None,
        export_dir=str(tmp_path / "exports"),
        export_storage="r2",
        r2_bucket="bucket",
        r2_endpoint="https://account.r2.cloudflarestorage.com",
        r2_access_key_id="access-key",
        r2_secret_access_key="secret-key",
    )
    fake_client = MagicMock()
    fake_client.generate_presigned_url.side_effect = lambda *args, **kwargs: (
        f"https://signed.example.com/{kwargs['Params']['Key']}?exp={kwargs['ExpiresIn']}"
    )
    monkeypatch.setattr("app.services.object_storage.boto3.client", lambda *a, **k: fake_client)

    storage = ExportStorage(settings=settings, exporter=DocumentExporter(settings=settings))
    user = CurrentUser(id="user-b", clerk_user_id="clerk_user_b")
    urls = await storage.publish(_export_request("job_r2"), user)

    assert urls.pdf_url == "https://signed.example.com/exports/user-b/job_r2_proposal.pdf?exp=600"
    assert urls.readme_url == "https://signed.example.com/exports/user-b/job_r2_README.md?exp=600"

    put_calls = [call.kwargs for call in fake_client.put_object.call_args_list]
    assert put_calls[0]["Bucket"] == "bucket"
    assert put_calls[0]["Key"] == "exports/user-b/job_r2_proposal.pdf"
    assert put_calls[0]["ContentType"] == PDF_CONTENT_TYPE
    assert put_calls[1]["Key"] == "exports/user-b/job_r2_README.md"
    assert put_calls[1]["ContentType"] == README_CONTENT_TYPE

    presign_calls = [call for call in fake_client.generate_presigned_url.call_args_list]
    assert all(call.args[0] == "get_object" for call in presign_calls)
    assert all(call.kwargs["ExpiresIn"] == SIGNED_URL_EXPIRY_SECONDS for call in presign_calls)
    assert {call.kwargs["Params"]["Key"] for call in presign_calls} == {
        "exports/user-b/job_r2_proposal.pdf",
        "exports/user-b/job_r2_README.md",
    }
