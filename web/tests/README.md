# 테스트
지금은 서버가 켜지는지만 확인 

```sh
docker compose exec web python -m pytest
```

프론트 판정 로직(`static/js`)은 Node 내장 테스트로 확인 (패키지 설치 없음, Node 18 이상)

```sh
node --test tests/js/
```

로컬에 node가 있으면 pytest의 `test_프론트_JS`가 이것도 같이 돌린다 (없으면 건너뜀)

`fixtures/products.json`에는 원재료가 있는 제품과 없는 제품 예시 하나씩 넣음 
실제 제품 정보는 아니고, 나중에 분기를 확인할 때 사용 
`fixtures/ocr_response.json`은 OCR에서 돌려줄 응답 예시 

### 테스트 필요 케이스

- 원재료가 있으면 OCR을 부르지 않고 바로 비교하는지
- 제품명만 있고 원재료가 없거나 공백이면 OCR로 넘어가는지
- OCR을 못 쓰는 경우 화면에 '확인 필요'가 나오는지
- OCR 결과를 사용자가 확인하고 수정한 뒤 비교하는지