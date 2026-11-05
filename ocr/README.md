# OCR 실험 메모

PaddleOCR-VL-1.6을 여기서 따로 실험해보려고 한다.
아직 모델이나 서버 코드는 없고, 웹과 어떻게 연결할지와 실행 방법만 적어두었다.
웹은 `web/.venv`, OCR은 `ocr/.venv`로 나눠 쓰면 될 것 같다.
기본 Compose에서는 OCR을 설치하거나 실행하지 않는다.

## 웹과 주고받을 내용

이미지는 `POST /recognize`에 `multipart/form-data`로 보내고, 필드 이름은 `file`로 두려고 한다.
응답은 `200 application/json`으로 아래 정도면 될 것 같다.

```json
{"text": "인식된 원재료명"}
```

이미지가 잘못됐으면 422, 모델이나 서버를 쓸 수 없으면 503을 돌려주는 식으로 생각 중이다.
웹에서는 이 글자를 사용자가 확인하고 수정한 다음 성분 비교에 넘기면 좋겠다.
연결이 안 되거나 읽어온 글자가 없으면 '확인 필요'로 보여주면 될 듯하다.

서버가 생기면 아래처럼 요청해볼 수 있다.

```sh
curl -X POST http://localhost:8001/recognize -F "file=@label.jpg"
```

이건 우리 쪽에서 쓰려는 형식이라 PaddleOCR의 기본 API와는 다를 수 있다.
`ocr_service/main.py`에서 결과를 이 형식으로 바꿔주면 될 것 같다.
Docker Desktop에서 호스트에 띄운 OCR 서버를 연결할 때는 루트 `.env`에
`OCR_BASE_URL=http://host.docker.internal:8001`을 넣으면 된다. 아직 웹의 호출 코드는 없다.

## CPU에서 해본다면

아래는 x64 CPU와 Python 3.12 기준으로 적어둔 명령이다. 아직 직접 실행해보지는 않았다.
Apple Silicon은 [별도 안내](https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/pipeline_usage/PaddleOCR-VL-Apple-Silicon.en.md)를 보고 환경을 맞추면 될 것 같다.

```sh
cd ocr
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install paddlepaddle==3.2.1 -i https://www.paddlepaddle.org.cn/packages/stable/cpu/
python -m pip install -r requirements-model.txt
python -m pip check
paddleocr doc_parser --pipeline_version v1.6 --device cpu --input label.jpg --save_path output
```

Windows PowerShell에서는 `py -3.12 -m venv .venv`로 환경을 만들고
`.\.venv\Scripts\Activate.ps1`로 켜면 된다. 패키지가 해당 환경을 지원하는지는 설치하면서 확인해봐야 한다.
첫 실행 때 모델이 내려받아질 수 있고, CPU에서는 시간이나 메모리가 얼마나 드는지도 같이 보면 좋겠다.

## Colab에서 해본다면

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
