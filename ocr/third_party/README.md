# PaddleOCR 공식 소스

`PaddleOCR/`는 [공식 저장소](https://github.com/PaddlePaddle/PaddleOCR)의 로컬 복제본이다.
프로젝트의 `requirements-model.txt`와 맞춰 `v3.7.0` 태그를 사용한다.
확인한 커밋은 `b03f46425e8ff4442b268ce449e3eef758146cd4`다.
복제본은 루트 `.gitignore`로 제외하며, 프로젝트 코드와 별도로 관리한다.

프로젝트 루트에서 다음 명령으로 같은 버전의 소스를 가져올 수 있다.
이미 복제본이 있다면 다시 실행하지 않는다.

```sh
git clone --depth 1 --branch v3.7.0 https://github.com/PaddlePaddle/PaddleOCR.git ocr/third_party/PaddleOCR
git -C ocr/third_party/PaddleOCR rev-parse HEAD
```

소스 저장소와 모델 가중치는 별개다. 모델 가중치는 첫 추론 때 내려받는다.
환경 구성과 스모크 테스트 명령은 [OCR README](../README.md)를 참고한다.
