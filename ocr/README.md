# OCR 모델 개발 및 서비스

PaddleOCR-VL-1.6의 추론·평가·학습과 웹 연결용 API를 개발하는 디렉터리다.
이미지 한 장을 처리하는 스모크 테스트와 웹 연결용 OCR API 서버(`POST /recognize`)가 준비되어 있다.
본격적인 평가·학습 코드는 아직 구현하지 않았다.
가상환경은 웹이 `web/.venv`, OCR이 `ocr/.venv-ocr`(CPU)이며 GPU는 `ocr/.venv-gpu`로 따로 만든다.
기본 Compose에서는 OCR을 설치하거나 실행하지 않는다.

## 프로젝트 구조

```text
ocr/
├── ocr_service/             # 웹에서 호출하는 HTTP API
│   ├── __init__.py
│   ├── main.py              # 앱 시작, 모델 로딩, /recognize, /health
│   └── schemas.py           # 요청·응답 형식
├── ocr_model/               # HTTP와 독립적인 모델 코드
│   ├── __init__.py
│   ├── predictor.py         # 모델 로딩 및 이미지 추론
│   ├── preprocessing.py     # 이미지 전처리
│   ├── evaluation.py        # 정답 비교 및 정확도·속도 측정
│   └── training/            # 향후 파인튜닝 및 모델 내보내기
│       └── __init__.py
├── configs/                 # 모델 경로·추론·학습 설정
│   ├── serving.yaml         # API 서버의 추론 설정 (실험 기준선 P0, CPU)
│   ├── serving-gpu.yaml     # 로컬 NVIDIA GPU 서빙 (serving.yaml 상속)
│   └── finetuned.example.yaml # 학습한 체크포인트 서빙 예시
├── checkpoints/             # 학습한 체크포인트 (Git 제외)
├── scripts/                 # 추론 실행 진입점
│   ├── serve.py             # 설정·장치 점검 후 API 서버 실행
│   ├── smoke_test.py        # 이미지 한 장으로 모델 로딩·추론 확인
│   └── infer_haccp.py       # HACCP API 이미지 순차 추론
├── tests/                   # 추론·API 검증
│   └── test_serving.py      # 모델 없이 API·전처리·설정 검증
├── third_party/             # 외부 소스 저장소
│   ├── README.md            # 복제할 버전 및 명령
│   └── PaddleOCR/           # 공식 v3.7.0 소스 (Git 제외)
├── experiments/             # 실험 파트 (서빙과 분리)
│   ├── notebooks/           # 보고서의 결과를 만든 Colab 노트북
│   └── reports/             # 실험 결과 보고서
├── output/                  # 로컬 스모크·HACCP 실행 결과 (Git 제외)
├── pyproject.toml
├── requirements-model.txt
└── README.md
```

`ocr/`는 모델 서빙 파트와 실험 파트로 나뉜다.

- **모델 서빙**: `ocr_model/`, `ocr_service/`, `configs/`, `scripts/`, `tests/`와 의존성 파일. 이 문서에서 설명한다.
- **실험**: `experiments/`. 보고서와 그 결과를 만든 노트북만 Git에 올린다.
  데이터셋·실행 결과·이전 배포본은 `experiments/` 아래 로컬 전용 폴더에 둔다.
  자세한 내용은 [`experiments/README.md`](experiments/README.md)를 본다.

`ocr_service`가 `ocr_model`을 호출하며, `ocr_model`은 서비스 패키지에 의존하지 않는다.
서빙 코드는 `experiments/`에 의존하지 않는다.
실행 스크립트는 `scripts/`에 두고, 재사용할 로직은 `ocr_model/`에 구현한다.
노트북에서 검증한 로직도 서빙에서 쓸 때는 모델 패키지로 옮긴다.

최초 프로젝트의 `ocr_service/`, `pyproject.toml`, `requirements-model.txt` 위치를 유지한다.
가상환경과 `third_party/PaddleOCR/`의 설치 경로는 그대로 사용한다.

실험 결과는 [보고서 목록](experiments/README.md#보고서와-노트북)에서 확인한다.
현재 서빙 설정(P0)의 근거는 [71장 타일 분할 비교](experiments/reports/tiling-full-comparison-2026-11-21.md)다.

## 최소 스모크 테스트

`scripts/smoke_test.py`는 PaddleOCR-VL-1.6 모델을 불러와 로컬 이미지 한 장을 추론하고,
원래 모델 결과를 JSON과 Markdown으로 저장한다. 정답 비교나 성능 평가는 하지 않는다.
성공은 추론 결과 1개를 받아 저장했다는 뜻이며, 인식 정확도를 보장하지 않는다.

공식 소스는 `third_party/PaddleOCR/`에 복제한다. 다른 환경에서 시작할 때는
[복제 명령](third_party/README.md)을 먼저 실행한다.

프로젝트는 Python 3.10~3.12를 사용한다. 아래처럼 Python 3.12로 `.venv-ocr`를 만든다.
가상환경 폴더 이름을 나중에 바꾸면 내부 스크립트의 경로가 깨지므로, 이름을 바꿀 때는 새로 만든다.
다음 명령은 프로젝트 루트에서 시작하는 macOS CPU용 예시다.

```sh
cd ocr
python3.12 -m venv .venv-ocr
source .venv-ocr/bin/activate
python -m pip install paddlepaddle==3.2.1 -i https://www.paddlepaddle.org.cn/packages/stable/cpu/
python -m pip install -e './third_party/PaddleOCR[doc-parser]'
python -m pip install -r requirements-model.txt
python -m pip check

# 모델 다운로드 없이 사용법 확인
python scripts/smoke_test.py --help

# 공식 저장소에 포함된 샘플 이미지로 추론
python scripts/smoke_test.py third_party/PaddleOCR/tests/test_files/textline.png --device cpu
```

자체 이미지로 확인하려면 `data/raw/label.jpg`처럼 파일을 준비한 뒤
`python scripts/smoke_test.py data/raw/label.jpg --device cpu`로 실행한다.

스크립트는 패키지 로딩 → 모델 로딩 → 이미지 추론 → 결과 저장의 시작·완료 시각과 단계별 소요 시간을 출력한다.
오래 걸리는 단계는 15초마다 경과 시간과 `아직 반환되지 않음`을 출력한다.
이 로그는 대기 상태 표시이며, 추론 진행률이나 GPU가 정상 연산 중이라는 보장은 아니다.
네이티브 코드가 Python 스레드 실행을 막으면 주기 로그도 지연될 수 있다.
표와 여러 문단이 있는 이미지는 한 줄짜리 공식 샘플보다 CPU 추론이 오래 걸릴 수 있다.
`[3/4] 이미지 추론 시작` 이후 로그가 없다는 사실만으로 정지를 판단하지 않는다.

진행이 의심되면 같은 명령에 `--debug`를 붙여 60초마다 모든 작업 스레드의 위치를 확인한다.
진단 출력의 `Timeout (0:01:00)!`은 주기적인 스택 출력 알림이며, 오류나 실행 시간 제한이 아니다.
메인 스레드의 `queue_vlm.get()`은 작업 결과를 기다리는 위치다. 다른 스레드가
`generate`, `greedy_search`, `linear` 등의 연산을 수행하는지와 프로세스 CPU 사용량을 함께 확인한다.

```sh
python scripts/smoke_test.py data/raw/label.jpg --device cpu --debug
```

위 환경 설정 명령은 복제한 소스를 editable 모드로 설치한 뒤 `requirements-model.txt`의 버전 조건을 적용한다.
이미 설치된 소스의 버전이 `3.7.0`이면 그대로 사용한다. 소스 복제 없이 배포 패키지만
사용하려면 editable 설치를 생략하고 `requirements-model.txt`만 설치해도 된다.
`protobuf>=7.36.1,<8`은 `sentencepiece 0.2.3` 모델 로딩 시 확인한 런타임 버전 충돌을 방지한다.
CPU용 PaddlePaddle과 GPU용 PaddlePaddle은 같은 환경에 함께 설치하지 않는다.

기본 결과 경로는 실행 위치와 관계없이 `ocr/output/smoke/`이며 Git에서 제외된다.
다른 경로는 `--output output/my-smoke`로 지정할 수 있다.
첫 실행에는 모델 다운로드와 네트워크 연결이 필요하고 CPU 추론에는 시간이 걸릴 수 있다.
모델은 기본적으로 `~/.paddlex/official_models/`에 캐시되어 다음 실행에서 재사용된다.
설치·모델 로딩·추론·저장에 실패하면 0이 아닌 종료 코드로 끝난다.

2026-11-08에 macOS Apple Silicon, Python 3.12.2, PaddlePaddle 3.2.1,
PaddleOCR 3.7.0, PaddleX 3.7.2, Protobuf 7.36.2 환경에서 공식 샘플
`tests/test_files/textline.png`의 CPU 추론과 JSON·Markdown 저장을 확인했다.
`pip check`, 도움말 출력, 존재하지 않는 파일·지원하지 않는 확장자의 입력 거부도 확인했다.
이는 설치 및 실행 확인이며 실제 원재료명 이미지의 성능 평가는 아니다.

Apple Silicon 설정은 [공식 안내](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/PaddleOCR-VL-Apple-Silicon.html),
추론 및 결과 저장 API는 [PaddleOCR-VL 안내](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/PaddleOCR-VL.html)를 따른다.

## 데이터와 실험 산출물

### HACCP API JSON의 이미지 추론

`scripts/infer_haccp.py`는 API 응답 JSON에서 `imgurl2`를 읽어 이미지를 다운로드한 뒤
PaddleOCR-VL-1.6으로 순차 추론한다. JSON 텍스트를 OCR에 넣지는 않는다.
`body.item`, `body.items.item`, 배열 및 최상위 `response` 래퍼를 지원하며,
품목보고번호와 URL이 같은 항목은 한 번만 처리한다. URL 없는 항목은 건너뛴다.
`rawmtrl`, `allergy`는 원본 메타데이터로 저장할 뿐 OCR 입력이나 정답으로 자동 적용하지 않는다.

Colab에서는 이 저장소의 `scripts/infer_haccp.py`와 `scripts/smoke_test.py`를 Drive의
`ocr/scripts/`에 두고 다음 셀을 실행한다. 새 런타임은 먼저 패키지 환경을 복원한다.

```bash
%%bash
set -e
cd "/content/drive/MyDrive/OSS project/ocr"
export FLAGS_allocator_strategy=naive_best_fit
/content/ocr-gpu-v2/bin/python -I -u scripts/infer_haccp.py \
  data/raw/haccp --device gpu:0 --limit 3
```

기본값은 메타 이미지(`imgurl2`) 3개다. `--image-field imgurl1`로 제품 이미지를 선택하거나,
`--limit 0`으로 저장된 모든 JSON의 이미지를 처리한다. URL은 생략되지 않은 전체 주소여야 한다.
`--download-only`를 붙이면 모델을 로딩하지 않고 이미지만 받아 내용을 확인할 수 있다.
모델은 실행당 한 번만 로딩하므로 두 번째 이미지부터 재사용한다. 진행 로그는 15초 간격이며,
내부 연산의 실제 진행률을 표시하는 것은 아니다.

결과는 `output/haccp/<실행 ID>/<제품 ID>/`에 저장한다.
`input.png`는 OCR 입력 이미지, `source.json`은 제품의 원본 API 정보이며,
OCR 결과 JSON·Markdown은 모델 API가 정한 파일명으로 저장된다.
실행 폴더의 `summary.json`에는 제품별 성공·실패 상태와 추론 소요 시간을 기록한다.
이미지 다운로드나 개별 추론에 실패하면 기록 후 다음 제품을 처리하고, 하나라도 실패하면 종료 코드는 1이다.
모델 로딩에 실패하면 실행을 중단한다. 다운로드에는 60초 소켓 타임아웃이 있지만
OCR 추론에는 강제 시간 제한이 없다. 재실행 시 새 결과 폴더를 만들며 이전 결과를 자동 재사용하지 않는다.

실제 Colab GPU와 HACCP 이미지 서버에서의 실행은 아직 검증하지 않았다.

- 코드와 설정은 Git으로 관리한다.
- 입력 이미지와 데이터(`data/`)는 Git에서 제외한다. 필요할 때 로컬에 만들어 쓴다.
  실험 데이터셋과 실행 결과는 `experiments/`의 로컬 전용 폴더에 둔다.
- 제품 단위로 학습·검증·테스트 데이터를 나누어 비슷한 사진이 서로 다른 분할에 섞이지 않게 한다.
- 평가 결과에는 모델·패키지 버전, 전처리 설정, 데이터 분할, 실행 장비,
  문자 오류율(CER), 주요 키워드 누락률, 처리 시간을 기록한다.

먼저 사전학습 모델의 이미지 한 장 추론과 평가를 구현한 뒤 API에 연결한다.
파인튜닝이 필요하면 `ocr_model/training/`에 학습 코드를 추가하고,
학습 환경은 별도 가상환경이나 컨테이너로 분리할 수 있다.

## 웹과 주고받을 내용

이미지는 `POST /recognize`에 `multipart/form-data`로 보내고, 필드 이름은 `file`이다.
성공하면 `200 application/json`으로 아래 형식을 돌려준다.

```json
{"text": "밀가루(밀:미국산), 설탕, 대두유\n대두, 밀 함유"}
```

`text`는 모델이 읽은 블록을 [`ocr_model/postprocess.py`](ocr_model/postprocess.py)로 정리한 글자다.

- 표(HTML)는 행마다 `항목: 값` 한 줄로 바꾸고, 모델이 같은 말을 반복한 꼬리는 한 번으로 줄인다.
- `원재료명`(또는 `원재료명 및 함량`) 표시가 있으면 그 뒤부터 다음 표시 항목(내용량, 영양정보, 보관방법 등) 전까지만 남긴다.
  다른 곳에 있는 알레르기 안내(`… 함유`, `같은 제조시설 …`) 줄은 뒤에 붙인다.
- 표시를 찾지 못하면 정리한 사진 전체의 글자를 돌려준다. 원재료 외의 글자가 섞일 수 있으므로 사용자 확인이 필요하다.
- 설정 파일의 `postprocess`(`ingredients_only`, `collapse_repeats`)로 끌 수 있다. 원본 글자는 서버 로그의 글자 수로만 남긴다.

| 상태 | 언제 | 응답 |
|---|---|---|
| 200 | 추론 완료. 읽은 글자가 없으면 `text`가 빈 문자열 | `{"text": "..."}` |
| 422 | `file` 필드 없음, 이미지가 아님, 업로드 20MB 초과, 6400만 픽셀 초과 | `{"detail": "..."}` |
| 503 | 모델 로딩 실패 또는 추론 실패 | `{"detail": "..."}` |

웹(`web/app/ocr_client.py`)은 이 글자를 사용자가 확인·수정하게 한 다음 성분 비교에 넘긴다.
OCR의 422는 웹 `/api/ocr`도 422(사진 문제)로 돌려주고, 연결 실패·시간 초과·503·빈 글자는 `check_needed`(확인 필요)로 돌려준다.
`GET /health`는 모델이 준비되면 `200 {"status": "ok"}`, 아니면 `503 {"status": "unavailable"}`이다.

이건 우리 쪽에서 쓰는 형식이라 PaddleOCR의 기본 API와는 다르다.
`ocr_service/main.py`가 모델 결과의 블록을 위에서 아래 순서로 정리해 이 형식으로 바꾼다.

### API 서버 실행

기본 Compose에서는 OCR을 실행하지 않으므로, 호스트의 OCR 가상환경에서 띄운다.
위 [스모크 테스트](#최소-스모크-테스트)와 같은 환경에 `requirements-model.txt`를 설치하면
서버용 패키지(FastAPI, Uvicorn, python-multipart)도 같이 설치된다.

```sh
cd ocr
source .venv-ocr/bin/activate
python -m pip install -r requirements-model.txt
python scripts/serve.py                      # configs/serving.yaml (CPU)
```

`scripts/serve.py`는 설정 파일을 읽고 장치를 점검한 뒤 Uvicorn으로 서버를 띄운다.
`--check`를 붙이면 모델을 올리지 않고 설정·장치만 점검하고 끝난다.
`uvicorn ocr_service.main:app --host 0.0.0.0 --port 8001`로 직접 띄워도 되며,
이때는 아래 환경변수로 설정을 고른다.

서버 시작 때 모델을 한 번 로딩하고(첫 실행은 다운로드 포함) 요청마다 재사용한다.
로딩이 끝나기 전에는 연결을 받지 않는다. 로딩에 실패해도 서버는 떠 있고 503을 돌려준다.
추론은 한 번에 하나씩 처리하며, 동시에 온 요청은 앞 요청이 끝날 때까지 기다린다.

```sh
curl http://localhost:8001/health
curl -X POST http://localhost:8001/recognize -F "file=@label.jpg"
```

Compose의 웹 컨테이너에서 호스트에 띄운 OCR 서버를 부를 때는 루트 `.env`에 아래를 넣는다.
`compose.yaml`에 `extra_hosts`가 있어 Linux Docker Engine에서도 `host.docker.internal`이 호스트를 가리킨다.

```
OCR_BASE_URL=http://host.docker.internal:8001
OCR_TIMEOUT_SECONDS=300
```

웹의 OCR 시간 제한(`OCR_TIMEOUT_SECONDS`, 기본 300초)은 추론 시간보다 길어야 하고,
프론트의 `OCR_TIMEOUT_MS`(330초)는 그보다 길어야 서버가 먼저 '확인 필요'를 돌려준다.

추론 설정은 [`configs/serving.yaml`](configs/serving.yaml)이다. 실험 기준선(P0, `B_image_ocr`)과 같다.
레이아웃 검출과 이미지 블록 OCR은 켜고, 문서 펼침·방향 보정은 끈다.
`use_queues=false`, 블록당 `max_new_tokens=2048`, `min_pixels=112896`, `max_pixels=1003520`이며,
`FLAGS_allocator_strategy=naive_best_fit`을 이미 지정한 값이 없을 때만 적용한다.
업로드 이미지는 EXIF 회전을 적용해 디코딩하고, 크기 조정은 모델에 맡긴다.

| `serve.py` 옵션 | 환경변수 | 기본값 | 내용 |
|---|---|---|---|
| `--config` | `OCR_CONFIG` | `configs/serving.yaml` | 추론 설정 파일 |
| `--device` | `OCR_DEVICE` | 설정 파일의 `device` | `cpu`, `gpu:0` 등 |
| `--checkpoint` | `OCR_CHECKPOINT` | 설정 파일의 `models.vl_rec_model_dir` | 인식 VLM 체크포인트 디렉터리 |
| `--host`, `--port` | `OCR_HOST`, `OCR_PORT` | `0.0.0.0`, `8001` | `serve.py`에서만 사용 |
| | `OCR_MAX_UPLOAD_BYTES` | `20971520` (20MB) | 업로드 크기 제한 |

옵션·환경변수가 설정 파일보다 우선한다.
설정 파일에 알 수 없는 키가 있거나 체크포인트 디렉터리가 잘못되면 서버 시작을 중단한다.

### 설정 파일

```yaml
base: serving.yaml       # 상속할 설정 (이 파일 기준 상대 경로). 적은 값만 덮어쓴다
device: gpu:0
env: {FLAGS_allocator_strategy: naive_best_fit}   # paddle import 전에 적용
models:                  # 가중치 위치. null이면 공식 모델
  vl_rec_model_dir: ../checkpoints/run-1
  layout_detection_model_dir: null
pipeline: {...}          # PaddleOCRVL(...) 생성 인자
predict: {...}           # pipeline.predict(...) 인자 (max_new_tokens, min_pixels 등)
```

- `pipeline`, `predict`에는 PaddleOCRVL이 받는 인자를 그대로 적는다
  ([인자 목록](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/PaddleOCR-VL.html)).
  예를 들어 vLLM 서버로 추론하려면 `pipeline`에 `vl_rec_backend: vllm-server`, `vl_rec_server_url`을 넣는다.
- `base`를 쓰면 딕셔너리는 키 단위로 합쳐지고, 나머지 값은 자식 파일 값으로 바뀐다.
- `models`의 상대 경로는 그 값을 적은 설정 파일 기준이고, `--checkpoint`는 현재 디렉터리 기준이다.
- JSON 설정 파일도 그대로 읽는다.

### 로컬 GPU에서 실행

NVIDIA GPU와 드라이버가 있는 Linux·Windows PC를 기준으로 한다. macOS는 CUDA를 지원하지 않는다.
CPU용과 GPU용 PaddlePaddle은 한 환경에 함께 설치하지 않으므로 GPU 전용 환경을 따로 만든다.

```sh
cd ocr
nvidia-smi                                   # 드라이버와 지원 CUDA 버전 확인
python3.12 -m venv .venv-gpu
source .venv-gpu/bin/activate                # Windows: .\.venv-gpu\Scripts\Activate.ps1
# CUDA 12.6 예시. 드라이버에 맞는 주소는 PaddlePaddle 설치 안내를 따른다.
python -m pip install paddlepaddle-gpu==3.2.1 -i https://www.paddlepaddle.org.cn/packages/stable/cu126/
python -m pip install -r requirements-model.txt
python -m pip check

python scripts/serve.py --config configs/serving-gpu.yaml --check   # GPU 인식 확인
python scripts/serve.py --config configs/serving-gpu.yaml
```

`--check`는 PaddlePaddle이 CUDA 빌드인지, 요청한 GPU 번호가 있는지 확인하고
`장치: gpu:0 (<GPU 이름>, CUDA <버전>)`을 출력한다. 쓸 수 없으면 원인을 출력하고 종료 코드 1로 끝난다.
GPU가 여러 개면 `--device gpu:1` 또는 `CUDA_VISIBLE_DEVICES`로 고른다.
모델은 하나만 올리므로 워커는 1개이며, 추론은 요청 순서대로 하나씩 처리한다.

웹을 연결할 때는 루트 `.env`의 `OCR_TIMEOUT_SECONDS`를 추론 시간보다 길게 잡는다
(T4 GPU 기준 한 장 평균 약 60초). 기본값 15초로는 시간 초과가 난다.

### 학습한 체크포인트 사용

현재 파인튜닝은 인식 VLM(PaddleOCR-VL-1.6-0.9B)만 지원된다(레이아웃 모델은 공식 모델 사용).
체크포인트 디렉터리는 공식 모델 디렉터리(`~/.paddlex/official_models/PaddleOCR-VL-1.6/`)와
같은 구성이어야 하며, 특히 PaddleX가 모델 이름을 읽는 `inference.yml`이 있어야 한다.
학습 결과에 없으면 공식 모델 디렉터리에서 `inference.yml`과 tokenizer·processor 파일을 복사한다.

```sh
# 한 번만 바꿔 볼 때
python scripts/serve.py --config configs/serving-gpu.yaml --checkpoint checkpoints/run-1

# 계속 쓸 설정으로 남길 때
cp configs/finetuned.example.yaml configs/finetuned.yaml   # vl_rec_model_dir만 수정
python scripts/serve.py --config configs/finetuned.yaml
```

`ocr/checkpoints/`와 `configs/finetuned.yaml`은 Git에서 제외한다.
서버 시작 로그의 `모델:` 줄에서 실제로 쓰는 체크포인트 경로를 확인할 수 있다.

테스트는 모델 없이 가짜 추론기로 API·전처리·설정을 확인한다. `pytest`와 `httpx`가 필요하다.

```sh
python -m pip install "pytest>=8.3,<10" "httpx>=0.28,<0.29"
python -m pytest tests
```

실제 모델을 CPU에 올려 `/health`, `/recognize`, `serve.py --check`까지 확인하는 테스트는
시간이 걸려 기본으로 건너뛴다. 공식 샘플 이미지가 필요하다(`OCR_TEST_IMAGE`로 변경 가능).

```sh
OCR_RUN_MODEL_TESTS=1 python -m pytest tests/test_cpu_model.py -v -s
```

2026-11-21에 macOS Apple Silicon `.venv-ocr`(Python 3.12.2, PaddlePaddle 3.2.1 CPU)에서
테스트 23개 통과와 실제 모델 서버의 `/health`, 공식 샘플 `textline.png`의 `/recognize` 200 응답,
텍스트 파일의 422 응답을 확인했다. 원재료 이미지의 성능이나 GPU 서빙은 이 확인에 포함되지 않는다.

## CPU에서 해본다면

아래는 x64 CPU와 Python 3.12 기준으로 적어둔 명령이다. 아직 직접 실행해보지는 않았다.
Apple Silicon은 [별도 안내](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PaddleOCR-VL-Apple-Silicon.en.md)를 보고 환경을 맞추면 될 것 같다.

```sh
cd ocr
python3.12 -m venv .venv-ocr
source .venv-ocr/bin/activate
python -m pip install paddlepaddle==3.2.1 -i https://www.paddlepaddle.org.cn/packages/stable/cpu/
python -m pip install -r requirements-model.txt
python -m pip check
paddleocr doc_parser --pipeline_version v1.6 --device cpu --input label.jpg --save_path output
```

Windows PowerShell에서는 `py -3.12 -m venv .venv-ocr`로 환경을 만들고
`.\.venv-ocr\Scripts\Activate.ps1`로 켜면 된다. 패키지가 해당 환경을 지원하는지는 설치하면서 확인해봐야 한다.
첫 실행 때 모델이 내려받아질 수 있고, CPU에서는 시간이나 메모리가 얼마나 드는지도 같이 보면 좋겠다.

## Colab에서 해본다면

런타임마다 패키지를 다시 설치하지 않으려면
[Google Drive 저장·복원 노트북](experiments/notebooks/colab-drive-packages.ipynb)을 사용한다.
정상 동작한 격리 환경을 한 번 압축 보관하고, 호환되는 새 런타임에서 같은 경로로 복원하는 방식이다.

GPU 런타임을 켜고 `!nvidia-smi`, `!python --version`으로 환경부터 보면 될 것 같다.
저장소를 가져와 `ocr/`로 이동한 뒤, 아래처럼 별도 환경에서 실험하는 방식이다.
이쪽도 아직 실행해보지는 않았다.

```python
!python -m venv /content/ocr-venv
!/content/ocr-venv/bin/python -m pip install paddlepaddle-gpu==3.2.1 -i https://www.paddlepaddle.org.cn/packages/stable/cu126/
!/content/ocr-venv/bin/python -m pip install -r requirements-model.txt
!/content/ocr-venv/bin/python -m pip check
!/content/ocr-venv/bin/paddleocr doc_parser --pipeline_version v1.6 --device gpu:0 --input label.jpg --save_path output
```

위 명령은 CUDA 12.6 예시다. 할당된 환경이 다르면
[PaddlePaddle 설치 안내](https://www.paddlepaddle.org.cn/install/quick)에 맞춰 바꾸면 된다.
Python 버전도 맞지 않으면 별도 3.12 환경이 필요할 수 있다.
CPU용과 GPU용 PaddlePaddle은 같은 환경에 같이 설치하지 않는 게 좋겠다.
T4에서는 vLLM보다 위 직접 추론 방식부터 확인해볼 생각이다.

실험이 되면 패키지 버전, GPU와 CUDA, 실행 시간, 원문과 OCR 결과 정도를 같이 남겨두면 좋겠다.
`requirements-model.txt`에는 직접 쓸 패키지만 적어두었으니, 환경이 정해지면 그때 전체 버전을 고정하면 될 것 같다.
충돌이 나면 버전 조건을 보고 맞추는 쪽으로 하고, `--no-deps`로 건너뛰지는 않으려고 한다.

참고한 문서: [PaddleOCR-VL 안내](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PaddleOCR-VL.en.md),
[PaddleOCR 3.7.0](https://pypi.org/project/paddleocr/3.7.0/).
