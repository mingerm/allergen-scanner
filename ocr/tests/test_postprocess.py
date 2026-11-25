"""OCR 결과 후처리. 블록 예시는 실제 모델 출력(output/smoke)의 형태를 따른다."""
from ocr_model.postprocess import (collapse_repetition, ingredient_section, split_allergy_tail, strip_latex,
                                   table_to_text, to_text)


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


# 원재료 칸 끝에 알레르기 표시가 붙어 있고, 아래 각주를 모델이 수식(LaTeX)으로 읽은 실제 사진의 모양
CHURROS_PHOTO = [
    block("table", "<table><tr><td>제품명</td><td>뽀로로 츄러스 초코크림</td></tr>"
                   "<tr><td>원재료명</td><td>팜유(말레이시아산),쌀가루(국내산),설탕,밀가루,유청분말,"
                   "레시틴(대두/유화제),허니버터시즈닝 밀,우유,대두 함유</td></tr>"
                   "<tr><td>포장재질</td><td>폴리프로필렌(내면)</td></tr></table>"),
    block("text", r"\(^{*}이제품은 새우,토마토,계란을 사용한 제품과 같은 제조시설에서 제조하고 있습니다.\n"
                  r"^{*}본제품은 공정거래위원회 고시 소비자분쟁 해결기준에 의거 교환 또는 보상 받을 수 있습니다.\n"
                  r"^{*}소비자상담실: 02-563-1007 ^{*}부정불량식품신고는 국번없이 1399\)"),
]


def test_latex_markup_is_removed():
    assert strip_latex(r"\(^{*}이 제품은\n^{*}본 제품은\)") == "*이 제품은\n*본 제품은"
    assert strip_latex(r"$\text{나트륨} 5\%$ \\ 다음 줄") == "나트륨 5%\n다음 줄"
    assert strip_latex("밀가루(밀:미국산), 설탕") == "밀가루(밀:미국산), 설탕"


def test_allergy_tail_is_split_from_ingredient_line():
    assert split_allergy_tail("레시틴(대두),허니버터시즈닝 밀,우유,대두 함유") == ["레시틴(대두),허니버터시즈닝", "밀,우유,대두 함유"]
    assert split_allergy_tail("대두, 밀 함유") == ["대두, 밀 함유"]       # 줄 전체가 안내면 그대로
    assert split_allergy_tail("밀가루, 설탕") == ["밀가루, 설탕"]


def test_latex_footnote_photo_returns_clean_ingredients_once():
    text = to_text(CHURROS_PHOTO)
    assert text == ("팜유(말레이시아산),쌀가루(국내산),설탕,밀가루,유청분말,레시틴(대두/유화제),허니버터시즈닝\n"
                    "밀,우유,대두 함유\n"
                    "*이제품은 새우,토마토,계란을 사용한 제품과 같은 제조시설에서 제조하고 있습니다.")
    assert "\\" not in text and "^{" not in text
