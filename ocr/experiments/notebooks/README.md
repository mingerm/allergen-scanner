# Colab 원재료·알레르기 포함 여부 실험

[`ingredient_readability.ipynb`](ingredient_readability.ipynb)는 Drive에 보관한 가상환경을 복원해 PaddleOCR-VL 1.6을 실행하고, 정답 성분 포함률과 누락 목록을 Drive에 저장.

## 실행 준비

1. 기존 [`colab-drive-packages.ipynb`](colab-drive-packages.ipynb)의 1·2번 셀로 정상 동작하는 가상환경을 한 번 저장. 기본 저장 위치는 `MyDrive/ocr-package-cache/paddleocr-v1/`이며 `manifest.json`, `environment.tar.gz`, `requirements.freeze.txt`가 필요.
2. Drive의 `MyDrive/Product/` 아래에 `Golden data/experiment/ready.json`과 JSON이 가리키는 이미지를 준비.
3. **이 폴더의 노트북을 Colab에서 열고 GPU 런타임을 선택.**
4. 첫 설정 셀에서 `ENV`, `BASE_PYTHON`, `SNAPSHOT`을 저장 당시 값에 맞춤. 기본 `ENV`는 `/content/ocr-gpu-v2`입니다. 데이터 위치가 다르면 `PROJECT_ROOT`를 바꾼다.
5. 셀 순서대로 실행

패키지를 매번 설치하지 않는다. 압축본을 로컬에 복원하고 Python·ABI·OS, SHA-256, `pip check`, 저장 당시 패키지 목록을 검사합니다. 이미 있는 가상환경은 덮어쓰지 않는다. 호환성 검사에 실패하면 기존 설치 셀로 환경을 다시 만들고 새 이름으로 저장해야 한다. 노트북 커널에는 PaddleOCR을 import하지 않으며, 복원된 환경의 `bin/python -I -u`로 OCR 프로세스를 실행한다.

환경 검사 실패 시 하위 Python의 표준 출력·오류를 셀에서 확인한다. 실행 경로와 패키지 버전, paddle import → PaddleOCRVL import → 버전 선택 지원 → 장치 연산 단계를 표시하며, 전체 검사 로그는 `WORK_DIR / 'environment-probe.log'`에도 기록한다.

저장본에는 PaddleOCR-VL 1.6을 지원하는 PaddleOCR·PaddleX 및 선택한 장치에 맞는 PaddlePaddle이 필요. 실제 설치 버전을 결과에 기록. 
**`PaddleOCRVL(pipeline_version="v1.6", ...)`로 PaddleOCR-VL 1.6을 사용.** `SNAPSHOT`은 실제 Drive 저장 폴더 이름으로 맞추며, 모델 버전과 별개.

## 저장 결과와 재개

결과는 `Product/colab_runs/<RUN_NAME>/` 아래에 저장.

| 경로 | 내용 |
|---|---|
| `predictions/*.json` | 이미지마다 저장하는 판독 텍스트, 블록 원문·라벨·좌표, 오류, 처리 시간, 이미지 해시 |
| `run_config.json` | OCR 설정, 선택 이미지와 해시, 데이터·평가 목록 해시, 패키지 버전, 저장본 정보 |
| `selected_samples.json` | 실행에 선택한 상품과 원본 GT |
| `evaluation_targets.json` | OCR 실행 준비 시점의 평가 목록 |
| `requirements.freeze.txt` | 복원한 환경의 패키지 목록 |
| `run_status.json` | 실행 중·중단·OCR 완료·평가 완료 상태 |
| `ocr_execution.json` | 이번 실행의 재사용·실제 추론·빈 판독·오류·미처리 수 |
| `ocr.log` | 모델 로딩과 추론의 표준 출력·오류 전체 |
| `evaluations/<시각-식별자>/summary.json` | 전체 및 정상 실행 기준의 micro/macro recall과 성공·오류 수 |
| `evaluations/<시각-식별자>/evaluation.json` | 상품별 발견·누락 성분과 포함률 |
| `evaluations/<시각-식별자>/evaluation.csv` | 판독 텍스트·오류·성분별 평가를 담은 UTF-8 BOM CSV |
| `evaluations/<시각-식별자>/ocr_results.json` | 해당 평가 시점에 사용한 판독 결과 전체 |
| `evaluations/<시각-식별자>/evaluation_targets.json` | 해당 평가에서 실제 사용한 성분 목록 |
| `evaluations/<시각-식별자>/metadata.json` | 평가 시각, 실행·평가 목록 해시, 저장된 판독 수 |
| `latest_evaluation.json` | 가장 최근 저장을 완료한 평가 폴더 경로 |

런타임이 끊기면 같은 설정과 **이전 `RUN_NAME`**으로 다시 실행. 텍스트가 있는 성공 결과는 재사용하고 빈 판독·오류·미처리 이미지는 다시 판독. 전부 재사용한 경우 실제 추론 0건임을 표시.
모델 로딩 오류는 첫 이미지에서 기록하고 즉시 중단하며, 전부 오류 또는 빈 판독인 실행도 실패로 표시. 데이터·이미지·평가 목록·OCR 코드·환경·선택 범위가 바뀌면 새 이름을 사용해야 함.

## 평가 범위

정답의 **개별 성분 포함 여부**만 계산. 원재료는 복합원재료 내부 성분까지 포함하고 함량·원산지는 제외. 알레르기는 GT의 `allergens` 필드에 명시된 함유 및 동일 제조시설 안내 성분만 사용하며, 원재료에서 추론하지 않는다. 빈 값과 `알수없음`은 평가하지 않습니다. 코코넛도 포함.

GT에서 규칙으로 추출한 목록은 노트북에서 확인·수정할 수 있다. 원문 오기나 구분자 누락을 완전히 교정하는 파서는 아님. 한글 NFC·공백·구두점·영문 대소문자를 정리해 비교하고, 한 글자 성분에는 단어 경계를 적용. 두 글자 이상은 정규화된 부분 문자열로 찾습니다. 동의어·유사도 추론은 하지 않는다.

`recall = 발견한 정답 성분 수 / 전체 정답 성분 수`, `all_included = 모든 정답 성분 포함`입니다. 추가 판독된 성분에는 벌점이 없음. 오류·미처리는 전체 실행 기준 포함률에서는 누락으로 집계하며, 정상 실행 기준 포함률을 별도로 표시. OCR에는 대상 이미지만 주고 GT·상품명·성분 목록은 전달하지 않는다. 텍스트가 원재료 영역 안에 있는지 검증하는 영역 평가가 아니며, 포장 버전 차이도 누락으로 나타날 수 있다.

로컬 검증은 임시 가상환경과 가짜 OCR 모듈을 사용해 복원·저장·재개·평가 내보내기를 확인. 실제 Colab GPU와 모델 추론 성능은 별도 실행이 필요.

## `Unknown argument: pipeline_version` 복구

이 오류는 복원한 PaddleOCR API가 해당 인자를 지원하지 않는다는 뜻이다. 모델 생성 단계의 오류이므로 해당 이미지를 판독한 결과가 아니다. `pipeline_version`을 삭제해 다른 기본 모델로 실행하지 말고, 기존 가상환경을 지원 버전으로 갱신해 새 스냅샷을 만들어야 한다.

아래는 정상 실행 때마다 수행하는 설치 셀이 아니라, 이전 저장본을 갱신할 때 한 번 실행하는 명령이다. 현재 Colab 가상환경을 변경하며 Drive의 이전 압축본은 변경하지 않는다.

```python
subprocess.run([
    PYTHON, '-I', '-m', 'pip', 'install', '--upgrade',
    'paddleocr[doc-parser]==3.7.0',
], check=True)
subprocess.run([PYTHON, '-I', '-m', 'pip', 'check'], check=True)
```

패키지 검사에 성공한 뒤 실제 이미지 한 장의 추론을 확인. 이 명령도 가상환경의 Python을 사용.

```python
image_path = str(resolve_path(PROJECT_ROOT, samples[0]['input']['image']))
code = '''
import sys
from paddleocr import PaddleOCRVL
pipeline = PaddleOCRVL(pipeline_version='v1.6', device='gpu:0',
                       use_doc_orientation_classify=False, use_doc_unwarping=False)
for result in pipeline.predict(input=sys.argv[1]):
    result.print()
'''
run_with_progress([PYTHON, '-I', '-u', '-c', code, image_path], 'VL 1.6 한 장 확인')
```

검사·추론에 성공하면 기존 `colab-drive-packages.ipynb`의 1·2번 셀에서 `SNAPSHOT='paddleocr-vl16-3.7.0'` 등 **새 이름**으로 환경을 저장. 그 뒤 이 노트북도 같은 `SNAPSHOT`과 새 `RUN_NAME`으로 실행. 업데이트 직후 이전 저장본을 대상으로 복원 검사 셀을 다시 실행하면 패키지 목록 불일치로 중단하는 것이 정상. 의존성 검사나 실제 모델 실행에 실패하면 그 오류를 먼저 해결한 뒤 저장.

## 크롭 전후 비교 실험

- [`ingredient_readability_cropped.ipynb`](ingredient_readability_cropped.ipynb): 기존 PaddleOCR-VL 1.6 노트북의 환경 복원·OCR 설정·worker·평가 코드를 유지. `SNAPSHOT`, `ENV`, `BASE_PYTHON`, `DEVICE`는 원본 성공 실행과 같은 값으로 지정.
- [`ingredient_readability_gemini_cropped.ipynb`](ingredient_readability_gemini_cropped.ipynb): 실제 Gemini baseline에서 사용한 `gemini-3.8-flash`, `google-genai==2.12.1`, temperature=0, max_output_tokens=16384 및 기존 전사 프롬프트·재시도 설정을 사용. Colab Secrets에 `GEMINI_API_KEY`를 등록.

Drive의 `MyDrive/Product/Golden data/`에 원본과 crop 파일을 같은 폴더 구조로 업로드하고 위에서 아래로 실행. 기본 대상은 기존 `ready.json`의 71개이며 사용자 제외 상품은 유지. `sample_id`와 GT는 그대로 두고 입력 이미지만 바꾼다. 크롭에 안 보이는 정답 성분도 누락으로 집계하므로 같은 분모로 전후 비교할 수 있다.

파일명은 `<원본 stem>_crop.<확장자>` 또는 `<원본 파일명>_crop.<확장자>`를 지원합니다. 예: `35191_60_s_4_crop.jpg`, `15825_00_s_16.jpg_crop.png`. PNG/JPG/JPEG/WEBP/BMP/TIF/TIFF를 인식한다. 후보가 없거나 둘 이상이면 추론 전에 중단한다. 원본으로 대체하거나 대상을 자동 제외하지 않는다.

2026-11-16 재검증: 추가된 `35522_00_m_13_crop.png`를 포함하여 사용자 확정 GT 기준 71개 모두 원본/crop이 일대일로 연결(과자 19, 디저트 13, 면류 29, 음료 10). 두 크롭 노트북은 ready.json 전체의 sample_id·상품명·GT·평가 대상 여부를 해시로 검사. Drive에도 현재 `Golden data/experiment/ready.json`을 업로드 필요. GT를 변경하면 원본 baseline도 같은 GT로 재평가한 뒤 검사 기준을 갱신.

결과는 `colab_runs/paddleocr-vl16-crop-.../` 또는 `colab_runs/gemini-crop-.../`에 별도 저장. `crop_manifest.json` 및 `run_config.json`에 원본/crop 경로와 SHA-256을 기록. 중단 후에는 같은 `RUN_NAME`을 사용하되, 이미지나 설정이 달라졌다면 새 이름을 사용. 이전 baseline 예측 캐시는 크롭 실험에 사용하지 않는다. 평가 CSV의 `sample_id`로 기존 baseline 결과와 연결.
