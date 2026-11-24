"""OCR 결과 후처리. 블록 예시는 실제 모델 출력(output/smoke)의 형태를 따른다."""
from ocr_model.postprocess import collapse_repetition, ingredient_section, table_to_text, to_text


def block(label, content):
    return {"block_label": label, "block_content": content}


LABEL_PHOTO = [
    block("header", "(1) 곧이 뒤에 떠나는 " + "뒤의 뒤에 " * 40),
    block("text", "RICE SNACK"),
    block("doc_title", "동물친구들 퍼핑스낵"),
    block("image", ""),
    block("table", "<table><tr><td>제품명</td><td>동물친구들 퍼핑스낵</td><td>내용량 30g</td></tr>"
                   "<tr><td>원재료명</td><td>스낵쌀 [소맥분(미국산), 쌀가루(국산), 대두유], 태움용융소금</td></tr>"
                   "<tr><td>보관방법</td><td>직사광선을 피해 보관</td></tr></table>"),
    block("text", "대두, 밀 함유"),
]


def test_table_becomes_field_lines():
    assert table_to_text("<table><tr><th>원재료명</th><td> 밀가루,  설탕 </td></tr><tr><td>단독</td></tr></table>") \
        == "원재료명: 밀가루, 설탕\n단독"
    assert table_to_text("그냥 글자") == "그냥 글자"


def test_repetition_is_collapsed_but_normal_lists_are_kept():
    assert collapse_repetition("앞 " + "뒤의 뒤에 " * 30 + "끝") == "앞 뒤의 뒤에 끝"
    normal = "밀가루, 설탕, 소금, 대두유, 우유, 계란, 버터, 효모"
    assert collapse_repetition(normal) == normal


def test_ingredient_section_stops_at_next_field_and_keeps_allergy_notes():
    lines = ["제품명: 과자", "원재료명 및 함량: 밀가루(밀:미국산), 설탕", "우유, 대두 함유",
             "같은 제조시설에서 땅콩을 사용", "내용량: 30g", "원재료 관련 문구"]
    assert ingredient_section(lines) == ["밀가루(밀:미국산), 설탕", "우유, 대두 함유", "같은 제조시설에서 땅콩을 사용"]
    assert ingredient_section(["원 재 료 명", "밀가루", "영양정보 100g"]) == ["밀가루"]
    assert ingredient_section(["원재료를 엄선했습니다"]) is None  # '원재료명' 표시가 아님


def test_label_photo_returns_only_ingredients():
    # 원재료 부분 + 다른 곳에 있던 알레르기 안내
    assert to_text(LABEL_PHOTO) == "스낵쌀 [소맥분(미국산), 쌀가루(국산), 대두유], 태움용융소금\n대두, 밀 함유"


def test_without_label_returns_cleaned_full_text():
    blocks = [block("doc_title", "과자"), block("image", ""), block("text", "밀가루, 설탕\n\n대두 함유")]
    assert to_text(blocks) == "과자\n밀가루, 설탕\n대두 함유"


def test_options_can_disable_extraction_and_collapse():
    text = to_text(LABEL_PHOTO, ingredients_only=False, collapse_repeats=False)
    assert "제품명: 동물친구들 퍼핑스낵 내용량 30g" in text and "뒤의 뒤에 " * 39 in text
    assert "<table>" not in text
