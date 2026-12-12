from fastapi.testclient import TestClient

from src.main import app


def test_health() -> None:
    client = TestClient(app)
    assert client.get("/health").status_code == 200
