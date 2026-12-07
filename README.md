# 식품 성분 스캐닝 파이프라인 (Allergen Scanner)

식품 바코드나 원재료 표시 사진으로 원재료를 확인하고, 사용자가 등록한 알레르기 유발 성분이 들어 있는지 판정하는 웹 서비스입니다.

- **바코드 조회**: 식품안전나라 공공 API(C005 → C002·C006)로 제품과 원재료를 찾습니다.
- **OCR 대체 경로**: 원재료 정보가 없으면 원재료 표시 사진을 OCR(PaddleOCR-VL)로 읽고, 사용자가 결과를 확인·수정한 뒤 판정합니다.
- **알레르기 판정**: 식품 알레르기 표시 대상 22종과 사용자가 직접 추가한 항목을 기준으로 위험도를 `red` / `yellow` / `green`으로 나눕니다.

## 목차

- [시스템 구성](#시스템-구성)
- [빠른 시작](#빠른-시작)
- [환경 변수](#환경-변수)
- [로컬 개발](#로컬-개발)
- [테스트](#테스트)
- [API](#api)
- [프로젝트 구조](#프로젝트-구조)
- [판정 기준](#판정-기준)
- [기여 방법](#기여-방법)
- [팀원](#팀원)

## 시스템 구성

```text
+--------------+         +--------------------------------+         +-------------------------+
| Browser      |  HTTP   | web (FastAPI, Docker)          |  HTTP   | Food Safety Korea API   |
| static/ SPA  | <-----> | :8000                          | ------> |                         |
+--------------+         |                                |         +-------------------------+
                         | +-- pipeline: lookup/decision  |         +-------------------------+
                         | +-- matching: ingredients      |  HTTP   | ocr (FastAPI, host)     |
                         | `-- storage: SQLite            | ------> | :8001 / PaddleOCR-VL    |
                         +--------------------------------+         +-------------------------+
```

`Food Safety Korea API`는 식품안전나라 Open API입니다. `pipeline`은 조회·판정 흐름, `matching`은 성분 비교, `storage`는 SQLite 저장을 담당합니다.

처리 흐름은 다음과 같습니다.

1. `POST /api/scan`: 바코드로 제품을 조회합니다. 원재료가 있으면 바로 판정 결과를 반환합니다.
2. 제품이 없거나 원재료가 비어 있으면 `need_ocr`와 그 이유(`not_found`, `no_ingredients`, `api_error`)를 반환합니다.
3. `POST /api/ocr`: 원재료 표시 사진을 OCR 서버로 보내고, 정리된 원재료 글자를 반환합니다. 이 단계에서는 판정하지 않습니다.
4. `POST /api/confirm`: 사용자가 확인·수정한 원재료로 판정하고, 같은 바코드를 다시 조회할 때 쓸 수 있도록 저장합니다.

OCR로 읽은 원재료는 일부 줄을 놓쳤을 수 있으므로, 검출 결과가 없어도 `green` 대신 `yellow`로 표시합니다.

## 빠른 시작

**요구 사항**: Docker Desktop (Docker Engine, Docker Compose 포함)

```sh
cp .env.example .env      # 필요한 값만 채운다 (아래 '환경 변수' 참고)
docker compose up --build
```

| 주소 | 내용 |
|---|---|
| <http://localhost:8000> | 웹 화면 |
| <http://localhost:8000/health> | 상태 확인 |
| <http://localhost:8000/docs> | API 문서 (Swagger UI) |

종료할 때는 아래 명령을 씁니다.

```sh
docker compose down       # 컨테이너만 삭제 (SQLite 볼륨 유지)
docker compose down -v    # 볼륨까지 삭제
```

> `.env`나 `compose.yaml`을 고친 뒤에는 `docker compose up --build`로 컨테이너를 다시 만들어야 합니다.
> 이미 실행 중인 컨테이너에는 바뀐 환경 변수가 적용되지 않습니다.

### OCR 서버 연결

기본 Compose 구성은 웹 서버만 실행합니다. OCR 서버는 호스트에서 별도의 가상환경으로 실행합니다. 설치 방법과 GPU 설정은 [ocr/README.md](ocr/README.md)를 참고하세요.

```sh
cd ocr
source .venv-ocr/bin/activate
python scripts/serve.py                  # CPU, configs/serving.yaml
# python scripts/serve.py --config configs/serving-gpu.yaml   # GPU
```

그다음 `.env`에 OCR 서버 주소를 지정합니다. 컨테이너 안에서 `localhost`는 컨테이너 자신을 가리키므로 `host.docker.internal`을 사용합니다.

```sh
OCR_BASE_URL=http://host.docker.internal:8001
```

## 환경 변수

루트의 `.env`에 지정하면 `compose.yaml`이 읽어 컨테이너에 전달합니다. `.env`는 Git에 포함하지 않습니다. API 키 등 비밀 값을 `compose.yaml`에 직접 적지 마세요.

| 변수 | 기본값 | 설명 |
|---|---|---|
| `WEB_PORT` | `8000` | 호스트에 공개할 웹 포트 |
| `FOOD_SAFETY_API_KEY` | `sample` | 식품안전나라 API 키. `sample` 키로는 한 번에 5건까지만 조회됨 |
| `OCR_BASE_URL` | (없음) | OCR 서버 주소. 비어 있으면 OCR 요청이 '확인 필요'로 응답 |
| `OCR_TIMEOUT_SECONDS` | `300` | OCR 응답 대기 시간(초). 추론 시간보다 길고 프론트 제한(`OCR_TIMEOUT_MS`, 330초)보다 짧게 설정 |
| `OCR_MAX_UPLOAD_BYTES` | `20971520` | 업로드 사진 크기 제한 (OCR 서버와 같은 20MB) |
| `DATABASE_PATH` | `/data/app.sqlite3` (Docker) | SQLite 파일 경로. 로컬 실행 시 `web/data/app.sqlite3` |

## 로컬 개발

Docker 없이 웹 서버를 실행할 때 쓰는 방법입니다. Python 3.12를 기준으로 합니다(Docker 이미지: `python:3.12.16-slim-bookworm`).

```sh
cd web
python -m venv .venv
source .venv/bin/activate                # Windows: .\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
python -m uvicorn app.main:app --reload
```

웹(`web/.venv`)과 OCR(`ocr/.venv-ocr`, `ocr/.venv-gpu`)은 의존성이 크게 다르므로 가상환경을 따로 사용합니다.

## 테스트

```sh
# 컨테이너 안에서 (서버 실행 중)
docker compose exec web python -m pip check
docker compose exec web python -m pytest

# 로컬
cd web && python -m pytest                     # 백엔드 + (Node가 있으면) 프론트 JS
node --test web/tests/js/                      # 프론트 판정 로직만 (Node 18 이상)
python -m pytest ocr/tests/test_postprocess.py # OCR 결과 후처리
```

- `httpx` 대신 `httpx2`를 쓰라는 `StarletteDeprecationWarning`은 무시해도 됩니다.
- 테스트 구성과 확인하는 경우는 [web/tests/README.md](web/tests/README.md)를 참고하세요.

## API

| 메서드 | 경로 | 설명 |
|---|---|---|
| `GET` | `/health` | 상태 확인 |
| `GET` | `/api/allergens` | 알레르기 표시 대상 22종 목록 |
| `GET` | `/api/users/{uid}` | 사용자 알레르기 목록 조회 |
| `PUT` | `/api/users/{uid}` | 사용자 알레르기 목록 저장 (최대 30개, 22종 밖의 항목 허용) |
| `POST` | `/api/scan` | 바코드로 조회 후 판정, 또는 `need_ocr` 반환 |
| `POST` | `/api/ocr` | 원재료 사진(`multipart/form-data`, `file`) → 원재료 글자 |
| `POST` | `/api/confirm` | 사용자가 확인한 원재료로 판정하고 저장 |

요청과 응답 스키마는 서버 실행 후 `/docs`에서 확인할 수 있습니다. OCR 서버 API(`/health`, `/recognize`)는 [ocr/README.md](ocr/README.md)에 정리되어 있습니다.

## 프로젝트 구조

```text
.
├── compose.yaml              # 웹 서비스 구성 (OCR 서버는 호스트에서 별도 실행)
├── .env.example              # 환경 변수 예시
├── web/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── app/
│   │   ├── main.py           # FastAPI 앱, 라우팅
│   │   ├── config.py         # 환경 변수
│   │   ├── pipeline.py       # 조회 → OCR → 확인 → 판정 흐름
│   │   ├── products.py       # 식품안전나라 API 조회
│   │   ├── ocr_client.py     # OCR 서버 호출
│   │   ├── matching.py       # 원재료-알레르기 성분 비교
│   │   ├── storage.py        # SQLite (사용자 알레르기, 확인된 제품)
│   │   └── schemas.py        # 요청 스키마, 알레르기 22종
│   ├── static/               # 프론트엔드 (HTML, CSS, JavaScript)
│   └── tests/                # pytest, Node 테스트, 픽스처
└── ocr/
    ├── README.md
    ├── configs/              # 추론 설정 (CPU, GPU, 파인튜닝)
    ├── ocr_model/            # 모델 로딩, 추론, 결과 후처리
    ├── ocr_service/          # OCR API 서버
    ├── scripts/              # 서버 실행, 스모크 테스트, 일괄 추론
    ├── tests/
    └── experiments/          # 실험 보고서, 노트북
```

## 판정 기준

| 등급 | 조건 |
|---|---|
| `red` | 원재료에 해당 성분이나 그 성분으로 만든 원료가 있음 (`contains`) |
| `yellow` | 들어 있을 가능성이 있는 원료, OCR 오타로 보이는 단어, 같은 제조시설 안내만 있음 (`possible`, `facility`) / OCR로 읽은 원재료에서 검출 없음 |
| `green` | 공공 API의 원재료에서 검출 없음 |

- 판단이 애매하면 위험을 놓치지 않도록 한 단계 높은 등급으로 판정합니다.
- 22종은 관련 원료 단어까지 사전으로 찾습니다(`dictionary`). 사용자가 추가한 항목은 이름만 찾으므로(`name_only`) 검출되지 않았다고 해서 들어 있지 않다는 뜻은 아닙니다. 이 경우 응답의 `limited: true`로 화면에 안내합니다.
- 자세한 규칙은 [web/app/matching.py](web/app/matching.py)의 모듈 설명을 참고하세요.

> 이 서비스의 판정은 참고용입니다. 알레르기가 있다면 반드시 제품 포장의 표시 사항을 직접 확인하세요.

## 기여 방법

브랜치 전략은 [Git Flow](https://inpa.tistory.com/entry/GIT-%E2%9A%A1%EF%B8%8F-github-flow-git-flow-%F0%9F%93%88-%EB%B8%8C%EB%9E%9C%EC%B9%98-%EC%A0%84%EB%9E%B5#git-flow_%EB%B8%8C%EB%9E%9C%EC%B9%98_%EA%B5%AC%EC%A1%B0)를 따릅니다.

- 작업 브랜치는 `develop`에서 만들고, 이름은 `feature/web-BE`, `feature/web-FE`, `feature/web-OCR`처럼 짓습니다.
- 기능 브랜치는 `develop`으로 Pull Request를 만들고, 팀원 모두가 확인한 뒤 병합합니다.
- 배포할 시점에 `develop`을 `main`으로 병합합니다. `main`에는 직접 커밋하지 않습니다.
- 작성자 기록이 남도록 **Create a merge commit**으로 병합합니다. Squash merge를 하면 여러 사람의 커밋이 병합한 사람 한 명의 커밋으로 합쳐집니다.
- PR을 올리기 전에 [테스트](#테스트)가 모두 통과하는지 확인합니다.

### 확인된 실행 환경

아래는 동작을 확인한 환경이며, 최소 지원 버전을 뜻하지는 않습니다. Windows 환경은 아직 확인하지 않았습니다.

| 항목 | 버전 |
|---|---|
| Docker Desktop | 4.89.0 |
| Docker Engine | 29.7.2 |
| Docker Compose | 5.5.0 |
| Docker 서버 | Linux / arm64 |
| Python (웹 이미지) | 3.12.16 |

```sh
docker version
docker compose version
```

## 팀원

| 이름  | 역할 |
|---|---|
|김민균 | ocr experiments & eval|
|박선웅 | front-end| 
|송규혁 | back-end|
