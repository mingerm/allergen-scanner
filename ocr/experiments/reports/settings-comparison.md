# PaddleOCR-VL 설정 비교

[ingredient_readability_settings_comparison.ipynb](../notebooks/ingredient_readability_settings_comparison.ipynb)를 Colab에서 연다.
기존 `label-context-71.zip`을 풀어 둔 Drive 데이터와 기존 PaddleOCR 가상환경 저장본을 그대로 사용한다.
실행 코드는 노트북에 포함되어 있어 별도 스크립트를 업로드할 필요가 없다.

## 워밍업 지연 후 재실행

2026-11-20 후속 확인: 메모리 할당 전략 변경 후 세 번 모두 반환됐지만,
사용자가 `2021.04.14`와 `210 g (220 kcal)`의 반복 전사를 확인했다.
기존 반복 검사는 한글로 시작하는 단위만 찾았고, 진단 통과 조건에는 반복 여부가 없었다.
따라서 이전 `repetition_count=0`이나 `single_image_checks_passed=true`를 품질 통과로 해석하면 안 된다.
현재 기본 단계는 **`DIAGNOSTIC_STAGE='layout'`**로, 동일한 크롭에서 B와 C를 한 번씩 비교한다.
큐 끔·2048토큰·`naive_best_fit`은 고정하고 C만 레이아웃 검출 없이 `prompt_label='ocr'`로 읽는다.
원본 이미지·크롭·GT·반복된 전사 원문은 보존한다. 두 조건 모두 반복되면 전체 71장 실험을 보류한다.

반복 검사 `unicode-whitespace-v2`는 별도의 정규화된 복사본에서 공백 차이를 제거하고,
숫자·영문·한글을 포함하는 1~512자 단위가 4회 이상 이어지며 총 100자 이상인 경우를 블록별로 표시한다.
반복 단위·횟수·블록 번호를 남기며, 장식 기호만의 반복은 제외한다.
검출 실패 가능성과 실제 인쇄 내용의 반복 가능성이 있으므로 원본 대조가 필요하다.
기존 상세 보고서의 과거 반복 집계는 수정하지 않는다. 새 비교표에는 검사 버전을 기록한다.
현재 로컬 Paddle 경로는 `repetition_penalty`를 무시하므로 이를 변경하는 실험은 추가하지 않았다.
근거: [PaddleX 3.7 로컬 추론 코드](https://github.com/PaddlePaddle/PaddleX/blob/release/3.7/paddlex/inference/models/doc_vlm/predictor.py).

1. Colab의 실행을 중단하고 세션을 다시 시작한다. GPU 런타임을 유지하며 Drive 데이터·패키지 저장본·기존 A 결과는 보존한다.
2. 단일 이미지 진단 노트북(`ingredient_readability_settings_diagnostic.ipynb`, 로컬 전용)을 업로드하고 위에서부터 실행한다.
   기본 `layout` 단계에서는 B/C를 비교한다. 이전 시간 초과를 재검사할 때만 `DIAGNOSTIC_STAGE='allocator'`를 선택한다.
   `allocator`는 `55701_30_s_24`에 큐 끔·2048토큰 상한을 유지하고
   `FLAGS_allocator_strategy=naive_best_fit`만 변경해 매번 새 프로세스로 3회 확인한다. 한 번 실패하면 즉시 중단한다.
   별도 워밍업은 없고, 조건당 추론 300초·모델 로딩 180초를 넘으면 해당 프로세스를 종료한다.
   추론 제한은 정상 처리 시간의 보장이나 고장 판정 기준이 아니라 재현 대기의 상한이다.
3. `diagnostic_decision.json`에서 각 조건의 실행 완료와 반복 탐지를 구분한다.
   `runtime_checks_passed`는 실행 완료이며 `single_image_checks_passed`는 반복 검사까지 통과한 값이다.
   `allocator`는 3회 모두 이 검사를 통과해야 한다. 그래도 실제 원재료·알레르기 누락이나 잘림은 원본과 대조해야 한다.
   반복 문제가 해결되고 전사를 확인한 뒤 최신 설정 비교 노트북으로 12장 파일럿을 실행한다.
   기본값은 `SAMPLE_MODE='pilot'`, `WARMUP=False`, `USE_QUEUES=False`, `MAX_NEW_TOKENS=2048`,
   `ALLOCATOR_STRATEGY='naive_best_fit'`이다.
   진단의 상한을 변경했다면 비교 노트북에도 같은 값을 적용한다. 단일 이미지의 성공만으로 전체 성능을 판단하지 않는다.
4. 새 `RUN_NAME`에서 A/B/C를 모두 실행한다. 이전 A 결과는 보존하지만 새 공통 정책의 비교표에 재사용하지 않는다.
5. 파일럿의 누락·반복·실행 시간을 확인하고 새 실행명과 `SAMPLE_MODE='all'`로 71장 실험을 시작한다.

진단에서 한 번이라도 시간 초과·오류·빈 판독이 나오면 전체 실험을 시작하기 전에
`diagnostic_summary.json`, `ocr.log`, `ocr.watchdog.json`, `stacks.log`, `gpu_before.json`을 확인한다.
스레드 추적은 Python의 대기 위치를 보여주며 GPU 내부 정지 원인까지 확정하지는 않는다.
큐 끔/토큰 상한은 진단 및 재실행용 정책이다. 원인이 확인되었거나 정확도가 개선된 것으로 간주하지 않는다.
생성 상한은 블록별로 적용되어 긴 전사를 잘라낼 수 있다. 상한을 바꾸면 모든 조건에 똑같이 적용해 새로 비교한다.

공식 참고: [내부 큐와 생성 토큰 설정](https://www.paddleocr.ai/main/en/version3.x/pipeline_usage/PaddleOCR-VL.html).

2026-11-20에 제공된 로그에서 큐 끔과 큐 끔+2048토큰 조건 모두 300초에 도달했고,
각 종료 직전 T4의 GPU 사용률은 0%, 사용 메모리는 10083/15360 MiB였다.
이 두 시점의 수치만으로 전체 300초 동안 GPU가 유휴 상태였거나 메모리가 부족했다고 단정할 수는 없다.
[PaddleOCR 사용자 보고 #17693](https://github.com/PaddlePaddle/PaddleOCR/issues/17693)에 유사 정지와
메모리 할당 전략 변경의 완화 사례가 있다. 같은 패키지 조합의 보고도 있지만 이번 T4의 원인은 아직 확인되지 않았다.
`naive_best_fit`은 GPU 메모리를 미리 확보하므로 메모리 사용량이 달라질 수 있다.
환경 변수는 Paddle import 전에 하위 프로세스에 전달하고, probe·각 추론·suite 설정에 요청값과 실제 플래그를 기록한다.
이전 큐/토큰 진단이 필요하면 `DIAGNOSTIC_STAGE='queues'`를 선택한다. 실패한 이전 실험은 덮어쓰지 않는다.

## 첫 실행

1. GPU 런타임을 선택한다.
2. `PROJECT_ROOT`를 `ready.json`과 `images/`가 있는 폴더로 맞춘다. 기본은 `/content/drive/MyDrive/label-context-71`이다.
3. 저장본에 맞게 `ENV`, `SNAPSHOT`, `BASE_PYTHON`을 지정한다.
4. 기본 `SAMPLE_MODE='pilot'`로 A/B/C를 실행한다. 12개 고정 표본은 이전 빈 판독 2개, 반복 6개, 영역 누락 2개, 정상 비교 2개다.
5. 전체 검증은 `SAMPLE_MODE='all'`로 바꾸고 새 `RUN_NAME`으로 실행한다.

| 조건 | 레이아웃 | 이미지 영역 OCR | 펼침 | 방향 |
|---|---|---|---|---|
| A_layout | True | False | False | False |
| B_image_ocr | True | True | False | False |
| C_whole_crop | False | 적용 안 됨 | False | False |

C는 `prompt_label='ocr'`를 `predict()`에 전달한다. GT·상품명은 모델 입력에 전달하지 않는다.
모델은 조건마다 별도 프로세스에서 로딩하며, 선택한 이미지 순서는 모든 조건에서 같다.
A도 현재 환경에서 새로 실행해 비교한다.

## 후속 실험

A/B/C 결과를 확인한 뒤 `FOLLOWUP_BASE`를 `A_layout`, `B_image_ocr`, `C_whole_crop` 중 하나로 정한다.
`INCLUDE_UNWARPING=True`이면 해당 기준에서 문서 펼침만 켠 조건을 추가한다.
`INCLUDE_ORIENTATION=True`이면 해당 기준에서 방향 보정만 켠 조건을 추가한다.
둘 다 켜면 두 개의 별도 조건을 추가하며, 한 조건에서 두 기능을 함께 켜지는 않는다.

같은 입력·환경·실행 옵션이면 기존 `RUN_NAME`을 지정해 재실행한다. A/B/C 결과는 재사용하고 추가 조건만 실행한다.
빈 판독과 오류도 관측 결과로 보존하므로 자동으로 재시도하지 않는다. 다시 측정하려면 새 `RUN_NAME`을 사용한다.
입력·GT·패키지·GPU 정보·워밍업·진단 저장 옵션·작업 코드·시간 제한이 바뀌면 같은 실행명으로 이어가지 못하도록 검사한다.
초기 가상환경 복원/모델 로딩 실패는 중단하며, 개별 이미지 오류는 결과에 남긴다.
이미지 추론은 기본 600초, 모델 로딩은 180초, 진단 이미지 저장은 120초로 제한한다.
제한 초과 시 전체 비교를 중단하고 완료된 결과를 보존한다. 미완료 이미지는 빈 판독이나 완료 결과로 계산하지 않는다.
같은 설정의 중단 실행은 이어갈 수 있지만 반복해서 시간 초과되면 원인을 확인한 뒤 새 정책으로 실험한다.

## 출력

```text
label-context-71/colab_runs/settings-vl16-<실행 ID>/
├── suite_config.json            # 입력·GT·GPU·패키지·작업 코드 해시
├── selected_samples.json
├── evaluation_targets.json
├── selected_conditions.json
├── requirements.freeze.txt
├── comparison.csv
├── comparison.json
├── report.md
└── conditions/<조건>/
    ├── run_config.json
    ├── run_status.json
    ├── ocr-<ID>.log
    ├── ocr-<ID>.watchdog.json  # 종료 상태·제한 초과 단계·해당 GPU 상태
    ├── ocr-<ID>-stacks.log    # 60초마다 Python 스레드 추적
    ├── ocr_execution.json
    ├── predictions/<해시>.json
    ├── diagnostics/<해시>/      # 원시 결과·레이아웃 표시·전처리 이미지
    ├── summary.json
    ├── evaluation.json
    └── evaluation.csv
```

`processed.png`는 펼침/회전 뒤의 실제 이미지이며, 레이아웃/전처리 시각화도 함께 저장한다.
마지막 셀의 `INSPECT_SAMPLE_ID`를 바꾸면 같은 상품의 조건별 전사와 진단 이미지를 확인할 수 있다.
진단 이미지 저장 실패는 OCR 실패와 분리해 집계한다.

비교표는 원재료·알레르기 micro/macro, 모든 성분 포함 상품 수, 기준 대비 변화(%p), 오류·빈 판독·반복 출력 수,
평균·중앙값 시간을 포함한다. 후속 조건의 변화량은 선택한 `FOLLOWUP_BASE`와 비교한다.
모델 로딩·결과 저장 시간은 이미지별 시간에서 제외한다. 기본 워밍업은 꺼져 있어 첫 추론에는 초기 실행 비용이 포함될 수 있다.
`WARMUP=True`로 실험하면 워밍업은 별도 계측하며 동일한 추론 시간 제한을 적용한다.
이어 실행할 때는 기존 이미지별 측정값을 그대로 사용한다.

파일럿은 진단용 표본이므로 71개 전체 성능을 대표하지 않는다. 현재 GT의 검수 상태를 유지하며
기존 노트북과 같은 성분 포함률을 평가한다.

## 로컬 검증

노트북 문법, 실행 코드 내장, A/B/C·후속 조건의 설정 차이, 시간 측정 범위,
빈 판독·오류 재사용 및 해시 불일치 차단을 오프라인 테스트로 검증했다.
실제 데이터 71개의 해시와 파일럿 12개 로딩도 확인했다.
저장된 출력을 테스트 입력으로 사용해 5개 조건의 평가·CSV·Markdown 생성 경로를 검증했으며,
이는 새 설정의 실제 추론 결과가 아니다. 제공된 Colab 로그에서 A의 12장 완료와 B의 워밍업 지연을 확인했으며,
이후 추가한 시간 제한·큐 끔·생성 상한 설정의 실제 Colab GPU 추론은 로컬에서 실행하지 않았다.

```sh
python3 -B -m unittest discover -s ocr/experiments/product/tests -v
```

작업 코드 수정 후 노트북을 재생성하려면 저장소 루트에서 다음 명령을 사용한다.

```sh
python3 -B ocr/experiments/product/scripts/build_settings_notebook.py
python3 -B ocr/experiments/product/scripts/build_settings_diagnostic_notebook.py
```
