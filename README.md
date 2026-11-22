# 식품 성분 스캐닝 파이프라인

markdown 미리보기 단축키(mac): cmd + shift + v

기본만 정의. Docker Desktop을 켜고
프로젝트 폴더에서 아래 명령을 실행하면 된다.

```sh
docker compose up --build
```

화면은 <http://localhost:8000>, 서버 상태는 <http://localhost:8000/health>
API 키나 OCR 서버 주소 미정 

테스트는 한 터미널에서 서버를 켜둔 상태에서 다른 터미널로 접속 

```sh
docker compose exec web python -m pip check
docker compose exec web python -m pytest
```
httpx -> httpx2 쓰라는 경고는 무시해도 무방 

## 대략적인 구조

```text
.
├── compose.yaml
├── .env.example
├── codex-project-setup.md
├── README.md
├── web/
│   ├── Dockerfile
│   ├── pyproject.toml
│   ├── app/
│   │   ├── main.py          # 첫 화면과 상태 확인
│   │   ├── config.py        # 설정
│   │   ├── products.py      # 제품 조회
│   │   ├── ocr_client.py    # OCR 서버 연결
│   │   ├── matching.py      # 원재료-알레르기 성분 비교
│   │   ├── pipeline.py      # 전체 흐름을 이어줄 곳
│   │   ├── storage.py       # DB 저장
│   │   └── schemas.py       # 데이터 스키마 정의 
│   ├── static/             # HTML, CSS, JavaScript
│   └── tests/              # 기본 실행 테스트 & 샘플 데이터
└── ocr/
    ├── README.md
    ├── pyproject.toml
    ├── requirements-model.txt
    ├── ocr_model/          # 모델 로딩·추론
    ├── ocr_service/        # OCR 모델 연결 EP.
    └── experiments/        # 실험 보고서와 노트북
```

`web/app`에는 역할별로 파일만 만듦. 실제로 동작하는 부분은 첫 화면과 `/health`,
OCR 실험 방법은 [ocr/README.md](ocr/README.md)에 따로 정리할 예정 

흐름은 바코드로 원재료를 찾고, 없으면 OCR로 넘어가는 식
제품 이름이 나오더라도 원재료가 비어 있으면 OCR이 필요.
OCR 결과는 사용자가 확인하고 수정할 수 있게 한 후에 성분 비교 코드로 넘기면 좋을 듯함.

## Docker 설정과 버전

프로젝트에서 쓰는 기본 이미지는 `web/Dockerfile`의 `python:3.12.16-slim-bookworm`.
같은 Dockerfile을 사용해서 Python 이미지 태그를 맞추면 됨.

`compose.yaml`에는 `image` 대신 `build`를 넣어둠. `web/`의 Dockerfile로 직접 빌드하고,
이미지 이름은 프로젝트명과 서비스명에 따라 `allergen-scanner-web`으로 자동으로 붙는다.(서비스명은 추후 다시 정해도 될 듯하다)

최초 정의한 실행 환경은 아래 표로 정리(추후 수정 필요하면 추가 + 각자 담당할 때 추가로 사용한 라이브러리를 표로 만들어서 적어두면 좋을 듯)

| 항목 | 버전·환경 |
|---|---|
| Docker Desktop | 4.89.0 |
| Docker Engine | 29.7.2 |
| Docker Compose | 5.5.0 |
| Docker 서버 | Linux / arm64 |

**Docker 프로그램 버전까지 똑같이 맞출 필요는 없을 것 같다.** <br>
위 버전은 확인한 환경을 적어둔 것이고, 최소 지원 버전을 정한 건 아님.
각자 환경에서 `docker compose up --build`와 앞의 테스트 명령이 되는지 확인.
Windows 환경에서는 직접 해보지 않아서 확인 필요 

설치된 버전 확인 명령(도커 켜져있어야 함)

```sh
docker version
docker compose version
```

## 개발 환경

웹 패키지는 `web/pyproject.toml`에.
지금은 FastAPI와 Uvicorn, 테스트에 쓰는 HTTPX와 pytest만 있으면 된다.
RapidFuzz나 python-multipart는 성분 비교나 사진 업로드를 붙일 때 추가할 예정 

Docker의 Python은 3.12.16 사용 (버전 호환 안 되면 추후에 변경해야 할 수도)

```sh
cd web
python -m venv .venv
```

mac: `source .venv/bin/activate`
Windows: `.\.venv\Scripts\Activate.ps1`
로 가상환경을 켜고 설치

```sh
python -m pip install -e ".[dev]"
python -m uvicorn app.main:app --reload
```

포트주소를 바꾸려면 `.env`로 복사해서 `WEB_PORT`를 수정.
SQLite는 아직 연결 안 했고, 일단 `/data`에 Docker 볼륨을 잡아둠
DB 파일은 그 안에 두면 될 듯함. 
#### 참고 1
`python -m uvicorn app.main:app --reload` : 도커 없이 로컬에서 실행할 때 사용하는 커맨드<br>
`docker compose --build` : 도커, 웹 서버 같이 켜짐 
#### 참고 2
```sh
source .venv/bin/activate
python -m uvicorn app.main:app --reload
```
로컬에서 빠르게 확인하면서 개발할 때 사용


`docker compose down`은 볼륨을 남김,
`docker compose down -v`는 볼륨도 지움.

웹과 OCR은 가상환경을 따로 쓰려고 함. 기본 Compose에서는 웹만 켜진다.

## 최초 테스트 
- 이미지 빌드와 웹 실행, 첫 화면, `/health` 응답 확인
- `python -m pip check` 통과
- 기본 테스트 2개 통과

테스트 중 HTTPX 사용 중단 예정 경고 무시 가능 
Windows와 OCR 모델 실행은 아직 확인하지 안 함.

### 참고 - FastAPI, Uvicorn 동작 구조

```text
클라이언트 (브라우저) 
     │  ▲
     │  │ [Raw HTTP 요청 / 응답]
     ▼  │
┌──────────────────────────────────────┐
│  파이썬 프로세스 (Python Process)        │
│                                      │
│  ┌──────────────────────────────┐    │
│  │ Uvicorn (ASGI Server)        │    │
│  └──────────────┬───────────────┘    │
│                 │ (파이썬 함수 직접 호출) |
│                 ▼                    │
│  ┌──────────────────────────────┐    │
│  │ FastAPI (ASGI Application)   │    │
│  └──────────────────────────────┘    │
└──────────────────────────────────────┘
```
### 깃허브 사용 
깃 플로우 - <href>[설명](https://inpa.tistory.com/entry/GIT-%E2%9A%A1%EF%B8%8F-github-flow-git-flow-%F0%9F%93%88-%EB%B8%8C%EB%9E%9C%EC%B9%98-%EC%A0%84%EB%9E%B5#git-flow_%EB%B8%8C%EB%9E%9C%EC%B9%98_%EA%B5%AC%EC%A1%B0)

1. feature/web-BE, feature/web-FE, feature/web-OCR 로 branch명 사용
2. merge는 다같이
