"""
원재료와 사용자의 알레르기 목록을 비교

API에서 찾은 원재료와 사용자가 확인한 OCR 결과를 여기서 처리
check(원재료 글자, 알레르기 이름 목록) ->
    {"level": "red" | "yellow" | "green",
     "hits": [{"allergen": "우유", "matched": ["탈지분유"], "type": "contains" | "possible" | "facility"}],
     "coverage": [{"allergen": "우유", "scope": "dictionary" | "name_only" | "unsupported"}],
     "limited": true | false}

- contains: 원재료에 그 성분(또는 그 성분으로 만든 원료)이 있음 -> 빨강
- possible: 들어 있을 수 있음(젤라틴, 크림 등) 또는 OCR 오타로 보이는 단어 -> 노랑
- facility: "같은 제조시설에서…" 안내에만 나옴. matched[0]이 그 문장 -> 노랑
안전 우선: 애매하면 놓치는 쪽보다 한 단계 높게 본다. '무첨가' 같은 부정 표현도 따로 빼지 않는다.

검사 범위(coverage)
- dictionary: 22종. TERMS의 관련 원료 단어까지 찾는다
- name_only: 사용자가 직접 추가한 항목(예: 키위). 그 이름만 찾는다. '키위농축액'은 잡지만
  이름 없이 들어간 원료('혼합과일농축액' 등)는 못 잡는다. 그래서 못 찾아도 '없다'는 뜻이 아니다
- unsupported: 이름으로 쓸 수 없는 값. 비교하지 못함
level은 찾은 근거로만 정한다. 범위가 좁은 항목이 있으면 limited=true로 따로 알려서 화면이 안내하게 한다.
"""
from difflib import SequenceMatcher
import re
import unicodedata

from app.schemas import ALLERGENS, normalize_allergens

# 알레르기별 단어. contains/possible은 원재료에서 찾을 단어, exclude는 그 단어가 들어 있지만 다른 것
# 한 글자 단어(밀, 게, 굴, 잣, 콩, 닭)는 단어 첫머리에 올 때만 찾는다 (예: '밀가루'는 O, '메밀'은 X)
TERMS = {
    "알류": {"contains": ["알류", "계란", "달걀", "난백", "난황", "전란", "메추리알", "오리알", "마요네즈", "에그"],
           "possible": ["난각"]},
    "우유": {"contains": ["우유", "유청", "카제인", "분유", "버터", "치즈", "유당", "생크림", "유크림", "연유", "요구르트",
                        "요거트", "발효유", "가공유", "유단백", "락토", "밀크", "크림치즈"],
           "possible": ["크림"],
           "exclude": ["땅콩버터", "피넛버터", "카카오버터", "코코아버터", "시어버터", "코코넛밀크", "아몬드밀크",
                       "식물성크림", "락토바실러스", "락토바실루스"]},
    "메밀": {"contains": ["메밀"]},
    "땅콩": {"contains": ["땅콩", "피넛", "낙화생"]},
    "대두": {"contains": ["대두", "콩", "두유", "두부", "간장", "된장", "청국장", "대두레시틴", "서리태", "검정콩", "콩기름"],
           "possible": ["레시틴", "고추장"]},
    "밀": {"contains": ["밀", "소맥", "통밀", "우리밀", "글루텐"],
          "possible": ["간장", "고추장"],
          "exclude": ["메밀", "호밀", "밀크", "밀감", "밀랍", "밀납"]},
    "고등어": {"contains": ["고등어"]},
    "게": {"contains": ["게", "꽃게", "게살", "대게", "홍게", "킹크랩", "크랩"],
          "exclude": ["게르마늄", "게랑드"]},
    "새우": {"contains": ["새우", "쉬림프"]},
    "돼지고기": {"contains": ["돼지", "돈육", "돈지", "돈골", "라드", "포크"],
              "possible": ["젤라틴", "베이컨"]},
    "복숭아": {"contains": ["복숭아", "황도", "백도", "피치"]},
    "토마토": {"contains": ["토마토", "케첩", "케찹"]},
    "아황산류": {"contains": ["아황산", "이산화황"]},
    "호두": {"contains": ["호두", "월넛"]},
    "닭고기": {"contains": ["닭", "계육", "치킨"]},
    "쇠고기": {"contains": ["쇠고기", "소고기", "우육", "비프", "우지", "우골"],
            "possible": ["사골"]},
    "오징어": {"contains": ["오징어"]},
    "조개류": {"contains": ["조개", "바지락", "가리비", "대합", "꼬막", "재첩", "키조개", "피조개"]},
    "굴": {"contains": ["굴", "석화"], "exclude": ["굴비"]},
    "전복": {"contains": ["전복"]},
    "홍합": {"contains": ["홍합", "담치"]},
    "잣": {"contains": ["잣"]},
}

# 같은 제조시설·혼입 안내 문장 (원재료가 아니라 주의 문구)
_FACILITY = re.compile(r"제\s*조\s*시\s*설|(?:같은|동일한?)\s*(?:시설|공장|라인)|생\s*산\s*라\s*인|제\s*조\s*라\s*인|혼\s*입")
# 문장 나누기: 줄바꿈, 소수점이 아닌 마침표, '본 제품은'/'이 제품은' 앞
_SENTENCE = re.compile(r"\n|(?<!\d)[.。](?!\d)|(?=(?:본|이)\s*제품은)")
_WORD = re.compile(r"[0-9A-Za-z가-힣]+")
_FUZZY_MIN_SYLLABLES = 3
_FUZZY_RATIO = 0.8


def _pattern(term):
    # 한 글자는 단어 첫머리에서만 (앞이 한글이 아니어야 함)
    if len(term) == 1:
        return re.compile(rf"(?<![가-힣]){term}")
    return re.compile(re.escape(term))


def _compile(spec):
    return {kind: [(t, _pattern(t)) for t in spec.get(kind, [])] for kind in ("contains", "possible")}


_COMPILED = {name: _compile(spec) for name, spec in TERMS.items()}
_HANGUL_OR_WORD = "0-9A-Za-z가-힣"


def _custom_compiled(name):
    """직접 추가한 항목: 이름만 찾는다. 글자 사이 공백은 무시 (OCR이 '키 위'로 읽는 경우)"""
    compact = name.replace(" ", "")
    body = r"\s*".join(re.escape(ch) for ch in compact)
    if len(compact) == 1:
        # 한 글자(예: 배)는 '배합'처럼 다른 단어 첫머리에도 나온다.
        # 그 글자만 단어로 있으면 contains, 단어 첫머리에 있으면 possible
        contains = re.compile(rf"(?<![{_HANGUL_OR_WORD}]){body}(?![{_HANGUL_OR_WORD}])", re.IGNORECASE)
        possible = re.compile(rf"(?<![가-힣]){body}", re.IGNORECASE)
        return {"contains": [(name, contains)], "possible": [(name, possible)]}
    return {"contains": [(name, re.compile(body, re.IGNORECASE))], "possible": []}


def _mask(text, words):
    # 다른 것을 뜻하는 단어는 같은 길이의 공백으로 지워서 위치가 안 바뀌게
    for word in words:
        text = text.replace(word, " " * len(word))
    return text


def _word_at(text, start, end):
    left = start
    while left > 0 and _WORD.fullmatch(text[left - 1]):
        left -= 1
    right = end
    while right < len(text) and _WORD.fullmatch(text[right]):
        right += 1
    return text[left:right]


def _find(text, patterns, original):
    found = []
    for _, pattern in patterns:
        for m in pattern.finditer(text):
            word = _word_at(original, m.start(), m.end())
            if word not in found:
                found.append(word)
    return found


def _jamo(text):
    # 한글 음절을 자모로 풀어서 비교 (OCR 오타는 받침·모음 하나가 틀리는 경우가 많음)
    return unicodedata.normalize("NFD", text)


def _fuzzy(segment, name, already):
    hits = []
    terms = [t for t in TERMS[name]["contains"] if len(t) >= _FUZZY_MIN_SYLLABLES]
    for word in _WORD.findall(segment):
        if word in already or len(word) < _FUZZY_MIN_SYLLABLES:
            continue
        for term in terms:
            size = len(term)
            windows = [word[i:i + size] for i in range(len(word) - size + 1)] or [word]
            if any(SequenceMatcher(None, _jamo(w), _jamo(term)).ratio() >= _FUZZY_RATIO for w in windows):
                hits.append(f"{word}({term}?)")
                break
    return hits


def _scan(segment, name, compiled):
    """한 문장에서 알레르기 하나의 contains·possible 단어"""
    in_dictionary = name in TERMS
    masked = _mask(segment, TERMS[name].get("exclude", [])) if in_dictionary else segment
    contains = _find(masked, compiled["contains"], segment)
    possible = [w for w in _find(masked, compiled["possible"], segment) if w not in contains]
    if in_dictionary:  # OCR 오타 추정은 사전 단어가 있는 22종만
        possible += _fuzzy(masked, name, contains + possible)
    return contains, possible


def check(ingredients, allergens):
    text = unicodedata.normalize("NFC", ingredients or "")
    # 고른 게 없으면 22종 전체 기준 (화면의 '22종 전체 기준'과 같게)
    # 22종 밖의 항목도 빼지 않는다: 이름만 찾고 coverage에 name_only로 남긴다
    targets, wrong = normalize_allergens(allergens) if allergens else (list(ALLERGENS), [])
    coverage = [{"allergen": a, "scope": "dictionary" if a in TERMS else "name_only"} for a in targets]
    coverage += [{"allergen": str(a), "scope": "unsupported"} for a in wrong]

    segments = [s.strip() for s in _SENTENCE.split(text) if s and s.strip()]
    facility_lines = [s for s in segments if _FACILITY.search(s)]
    ingredient_lines = [s for s in segments if not _FACILITY.search(s)]

    hits = []
    for name in targets:
        compiled = _COMPILED[name] if name in TERMS else _custom_compiled(name)
        contains, possible = [], []
        for segment in ingredient_lines:
            c, p = _scan(segment, name, compiled)
            contains += [w for w in c if w not in contains]
            possible += [w for w in p if w not in possible]
        possible = [w for w in possible if w not in contains]
        if contains:
            hits.append({"allergen": name, "matched": contains, "type": "contains"})
            continue  # 확실히 들어 있으면 '들어 있을 수 있음'·시설 안내는 덧붙이지 않음
        if possible:
            hits.append({"allergen": name, "matched": possible, "type": "possible"})
        for line in facility_lines:
            c, _ = _scan(line, name, compiled)
            if c:
                hits.append({"allergen": name, "matched": [line], "type": "facility"})
                break

    if any(h["type"] == "contains" for h in hits):
        level = "red"
    elif hits or any(c["scope"] == "unsupported" for c in coverage):
        level = "yellow"  # 비교하지 못한 항목이 있으면 초록을 주지 않는다
    else:
        level = "green"
    limited = any(c["scope"] != "dictionary" for c in coverage)
    return {"level": level, "hits": hits, "coverage": coverage, "limited": limited}
