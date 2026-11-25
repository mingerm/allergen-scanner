# OCR 실험

식품 표시 이미지의 원재료·알레르기 판독 실험을 모은 곳이다.
모델 서빙 코드(`../ocr_model/`, `../ocr_service/`)와 분리되어 있으며, 서빙 코드는 이 폴더에 의존하지 않는다.

## 구조

```text
experiments/
├── README.md
├── notebooks/   # 보고서의 결과를 만든 Colab 노트북 (Git)
├── reports/     # 실험 결과 보고서 (Git)
│   └── sources/ # 중간 보고서 원문
│
│   # 아래는 로컬 전용이며 Git에서 제외한다.
├── runs/        # 실행 결과 원본 (예측·평가·로그)
├── datasets/    # Colab에 올린 입력 데이터셋
├── downloads/   # Colab에서 내려받은 결과 원본
├── archive/     # 이전 배포 ZIP과 압축 해제본
└── product/     # 원본 데이터·GT, 노트북 생성 스크립트와 테스트
```

Git에는 보고서와 그 보고서를 만든 노트북만 올린다. 데이터셋과 실행 결과 원본은 올리지 않는다.
보고서의 `../runs/…`, `../product/…` 링크는 로컬 전용 폴더를 가리키므로 저장소에서는 열리지 않는다.

## 보고서와 노트북

| 보고서 | 실행 | 노트북 |
|---|---|---|
| [2026-11-09 스모크 테스트](reports/experiment-results-2026-11-09.md) | 이미지 한 장 추론 확인 | 노트북 없음 (`../scripts/smoke_test.py`) |
| [2026-11-16 원본·크롭·Gemini 비교](reports/experiment-results-2026-11-16.md), [중간 보고서](reports/sources/interim-report-2026-11-16.md) | PaddleOCR 원본 | [ingredient_readability](notebooks/ingredient_readability.ipynb), [missing_only](notebooks/ingredient_readability_missing_only.ipynb) (누락 3개 재실행) |
| 〃 | PaddleOCR 크롭 | [cropped](notebooks/ingredient_readability_cropped.ipynb) |
| 〃 | Gemini 원본·크롭 | [gemini_baseline](notebooks/ingredient_readability_gemini_baseline.ipynb), [gemini_cropped](notebooks/ingredient_readability_gemini_cropped.ipynb) |
| [2026-11-19 라벨 문맥 크롭](reports/experiment-results-2026-11-19.md), [크롭 안내](reports/label-context-crops.md) | 라벨 문맥 크롭 71장 | [label_context](notebooks/ingredient_readability_label_context.ipynb) |
| [설정 비교](reports/settings-comparison.md) | 레이아웃·이미지 블록 OCR 설정 | [settings_comparison](notebooks/ingredient_readability_settings_comparison.ipynb) (단일 이미지 진단 노트북은 로컬 전용) |
| [대비·해상도 안내](reports/preprocessing-comparison.md), [2026-11-20 결과](reports/preprocessing-comparison-2026-11-20.md) | 대비·해상도 6장 파일럿 | [preprocessing_comparison](notebooks/ingredient_readability_preprocessing_comparison.ipynb) |
| [2026-11-20 타일 분할 파일럿](reports/tiling-comparison-2026-11-20.md) | 타일 분할 6장 | [tiling_comparison](notebooks/ingredient_readability_tiling_comparison.ipynb) |
| [2026-11-21 타일 분할 71장](reports/tiling-full-comparison-2026-11-21.md) | P0·P4 71장 | [tiling_full](notebooks/ingredient_readability_tiling_full.ipynb) |

모든 노트북은 [colab-drive-packages](notebooks/colab-drive-packages.ipynb)로 Drive에 저장한 가상환경을 복원해 실행한다.
실행 방법은 [노트북 실행 안내](notebooks/README.md)를 본다.
노트북은 실행에 필요한 코드를 모두 담고 있으며, 입력 데이터는 Drive에 따로 준비한다.
Gemini 노트북은 Colab Secrets의 `GEMINI_API_KEY`를 사용한다.

저장된 노트북은 보고서의 결과를 만든 그대로다.
`product/scripts/`의 생성 스크립트로 다시 만들면 공용 작업 코드가 이후에 바뀐 만큼 내용이 달라질 수 있다.
예: 대비·해상도와 타일 파일럿 노트북에는 71장 실행 때 추가한 정체 추적 옵션이 없다.
