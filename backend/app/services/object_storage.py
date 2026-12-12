from pathlib import Path
from typing import Protocol

import boto3
from botocore.client import BaseClient

from app.core.config import Settings


def _attachment_disposition(key: str) -> str:
    return f'attachment; filename="{Path(key).name}"'


class ObjectStorage(Protocol):
    def put(self, key: str, data: bytes, content_type: str) -> None: ...

    def signed_get_url(self, key: str, expires_seconds: int) -> str: ...

    def delete(self, key: str) -> None: ...


class LocalObjectStorage:
    _root: Path

    def __init__(self, root: Path) -> None:
        self._root = root.resolve()

    def _resolve(self, key: str) -> Path:
        target = (self._root / key).resolve()
        if not target.is_relative_to(self._root):
            raise ValueError(f"Storage key escapes root: {key}")
        return target

    def put(self, key: str, data: bytes, content_type: str) -> None:
        del content_type
        target = self._resolve(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    def signed_get_url(self, key: str, expires_seconds: int) -> str:
        del expires_seconds
        self._resolve(key)
        return f"/api/v1/downloads/{Path(key).name}"

    def delete(self, key: str) -> None:
        self._resolve(key).unlink(missing_ok=True)


class R2ObjectStorage:
    _settings: Settings
    _client: BaseClient

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.r2_endpoint or None,
            aws_access_key_id=settings.r2_access_key_id,
            aws_secret_access_key=settings.r2_secret_access_key,
            region_name="auto",
        )

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self._client.put_object(
            Bucket=self._settings.r2_bucket,
            Key=key,
            Body=data,
            ContentType=content_type,
            ContentDisposition=_attachment_disposition(key),
        )

    def signed_get_url(self, key: str, expires_seconds: int) -> str:
        return self._client.generate_presigned_url(
            "get_object",
            Params={
                "Bucket": self._settings.r2_bucket,
                "Key": key,
                "ResponseContentDisposition": _attachment_disposition(key),
            },
            ExpiresIn=expires_seconds,
        )

    def delete(self, key: str) -> None:
        self._client.delete_object(Bucket=self._settings.r2_bucket, Key=key)
