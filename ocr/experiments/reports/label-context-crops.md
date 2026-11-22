# 수정 GT와 라벨 문맥 크롭 71개

원재료명, 알레르기 함유 표시, 동일 제조시설·혼입 가능 문구를 함께 담는 연속 사각형 크롭이다. 원본 이미지에서 라벨 영역을 직접 확인해 좌표를 지정했다. GT에는 좌표가 없으므로 자동 텍스트 매칭으로 만든 영역이 아니다. 영양정보·주의사항이 사이에 있으면 함께 남기며, 원형 뚜껑은 문구가 둘레에 있어 뚜껑 전체를 포함한다. 같은 상품 두 개가 함께 촬영된 경우 분리·합성하지 않고 필요한 라벨들을 한 사각형에 담았다.

원본 픽셀을 그대로 자른 PNG이며 확대, 보정, 회전, 글자 생성, 영역 합성을 하지 않는다. 원본과 기존 `_crop` 파일은 변경하지 않는다. 원본에서 가려지거나 흐린 글자는 크롭으로 복구되지 않는다.

## 저장 위치 (저장소 루트 기준)

- 수정 GT: `ocr/artifacts/reports/gt-label-review/samples_71_corrected.csv`
- 재현 좌표: `ocr/experiments/product/configs/label_context_crops.json`
- 생성 데이터: `ocr/artifacts/datasets/label-context-71/`
- Colab ZIP: `ocr/experiments/product/bundles/label-context-71.zip`
- 노트북: `ocr/experiments/product/colab/ingredient_readability_label_context.ipynb`

생성 데이터와 ZIP 내부의 구성:

```text
label-context-71/
├── images/                         # 원본 해상도의 새 PNG 71개
├── previews/                       # 육안 확인용 축소 모음 6장
├── ready.json                      # 새 이미지 경로 + 수정 GT + 검수 상태
├── samples_71_corrected.csv         # 입력 GT의 바이트 그대로 복사
├── crop_manifest.json              # 원본 경로·크기·SHA-256·xyxy 좌표
├── ingredient_readability_label_context.ipynb
└── README.md
```

`ready.json`의 `ground_truth`는 CSV의 `ingredients`, `allergens` 그대로다. 이전 GT의 `ingredient_union`이나 성분 목록은 승계하지 않는다. 빈 필드는 평가하지 않으며, `reviewed_uncertain`, `partial_visible`, `review_note`를 그대로 보존한다. 부분 판독 GT도 실행 대상에 포함하며 결과 해석 시 검수 상태를 확인해야 한다.

## Colab 사용

1. `label-context-71.zip`을 Drive에 올리고 압축을 풀어 `MyDrive/label-context-71/ready.json`과 `images/`가 있게 한다.
2. 새 노트북을 Colab에서 연다. GPU 런타임을 선택한다.
3. `PROJECT_ROOT`를 압축을 푼 디렉터리로 설정한다. 기본값은 `/content/drive/MyDrive/label-context-71`이다.
4. 기존 `colab-drive-packages.ipynb`로 저장한 PaddleOCR 환경의 `SNAPSHOT`, `ENV`, `BASE_PYTHON`을 지정한다. 이 노트북은 기존과 동일하게 저장 환경을 복원하며 처음부터 패키지를 설치하는 노트북은 아니다.
5. 위에서 아래로 실행한다. 먼저 데이터 해시·GT·이미지와 미리보기를 검사하고, 환경 복원 후 새 크롭 PNG만 모델에 전달한다. GT·상품명·검수 메모는 모델 입력에 넣지 않는다.
6. 결과는 `label-context-71/colab_runs/label-context-vl16-<실행 ID>/`에 저장한다. 기존과 같은 성분 포함률 평가이며 문장 전체 일치율이 아니다.

기존 데이터나 예전 ZIP의 `ready.json`을 이 데이터와 섞지 않는다. 노트북이 CSV와 manifest, 각 이미지의 해시 및 GT 일치를 검사한다. 실제 Colab GPU 추론은 로컬 생성 검증과 별도로 실행해야 한다.

## 다시 생성

Pillow가 설치된 Python으로 저장소 루트에서 실행한다. 기존 출력은 덮어쓰지 않으므로 재생성 시 새 경로를 지정한다.

```sh
ocr/.venv-smoke/bin/python ocr/experiments/product/scripts/build_label_context_dataset.py \
  --output ocr/artifacts/datasets/label-context-71-v2 \
  --zip ocr/experiments/product/bundles/label-context-71-v2.zip
```

좌표는 원본 기준 `[left, top, right, bottom]`이며 오른쪽·아래 끝은 제외한다. GT 또는 원본이 바뀌면 해시 검증에서 중단한다. 변경된 자료를 확인한 뒤 좌표와 해당 해시를 갱신해야 한다.

## 검증 결과

원본 71개의 SHA-256 보존, PNG 71개와 원본 지정 영역의 픽셀 일치,
수정 GT 문자열 일치, 노트북 코드 문법 및 데이터 로딩·평가 목록 생성,
기존 테스트 4개와 ZIP CRC 검증을 통과했다. 노트북의 화면 표시는 로컬 검증에서 생략했다.
실제 Colab GPU 추론은 실행하지 않았다.

빈 필드를 제외한 평가 대상은 원재료 70개, 알레르기 68개다.
검수 상태는 `reviewed` 31개, `reviewed_uncertain` 31개, `partial_visible` 9개이며
이를 일괄적으로 확정 정답으로 간주하지 않는다. 검증 집계는 데이터의 `verification.json`에 있다.
