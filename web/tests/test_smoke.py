from fastapi.testclient import TestClient

from app.main import app


def test_health():
    with TestClient(app) as client:
        response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_initial_page_and_static_files():
    with TestClient(app) as client:
        response = client.get("/")
        assert response.status_code == 200
        assert "식품 성분 스캐닝 파이프라인" in response.text
        assert client.get("/static/styles.css").status_code == 200
        assert client.get("/static/app.js").status_code == 200
