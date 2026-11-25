"""모델이 돌려준 블록을 웹에 보낼 글자로 정리한다.

PaddleOCR-VL은 사진 전체의 영역(제목·표·홍보 문구 등)을 읽으므로, 웹이 원재료 목록으로 쓰기 좋게
1. 표(HTML)를 "항목: 값" 줄로 바꾸고, 2. 수식(LaTeX) 표기(`\\(`, `^{*}`, 글자 그대로의 `\\n` 등)를 걷어내고,
3. 모델이 같은 말을 반복한 꼬리를 한 번으로 줄이고, 4. 줄 끝에 붙은 "밀, 우유 함유"를 따로 떼어 내고,
5. `원재료명` 표시가 있으면 그 부분부터 다음 표시 항목(내용량, 영양정보 등) 전까지만 남긴다.
   이때 다른 곳에 있는 알레르기 안내("대두, 밀 함유", "같은 제조시설") 줄은 판정에 필요하므로 뒤에 붙인다.
표시를 찾지 못하면 정리한 전체 글자를 그대로 돌려준다. 원본은 OCRResult.raw_text에 남는다.
"""
from __future__ import annotations

from html.parser import HTMLParser
import re
from typing import Iterable, Mapping

# 내용이 없거나 원재료와 무관한 레이아웃 블록
SKIP_LABELS = {"image", "chart", "seal", "formula", "number", "vision_footnote"}

# 같은 2~30자 단위가 6번 이상 연속 반복되면 생성 반복으로 본다.
_REPEAT = re.compile(r"(.{2,30}?)\1{5,}", re.DOTALL)

# "원재료명", "원재료명 및 함량", "원재료 및 함량" (글자 사이 공백 허용)
_INGREDIENT_LABEL = re.compile(r"원\s*재\s*료\s*(?:명\s*(?:및\s*함\s*량)?|및\s*함\s*량)\s*[:：]?\s*")

# 원재료 다음에 오는 표시 항목. 알레르기 함유·제조시설 안내는 원재료 쪽에 남긴다.
_NEXT_FIELD = re.compile(
    r"^\s*(?:제\s*품\s*명|식\s*품\s*(?:의\s*)?유\s*형|(?:총\s*)?내\s*용\s*량|중\s*량|영\s*양\s*(?:정\s*보|성\s*분)"
    r"|보\s*관\s*(?:방\s*법|조\s*건)|소\s*비\s*기\s*한|유\s*통\s*기\s*한|품\s*목\s*보\s*고\s*번\s*호"
    r"|제\s*조\s*(?:원|사|일)|판\s*매\s*원|수\s*입\s*원|유\s*통\s*전\s*문\s*판\s*매\s*원|소\s*재\s*지"
    r"|포\s*장\s*재\s*질|반\s*품|교\s*환|부\s*정\s*[·ㆍ]?\s*불\s*량|고\s*객\s*상\s*담|열\s*량|나\s*트\s*륨)"
)


# 웹(parseLabelText)이 안내 문구로 분류하는 기준과 같다.
_ALLERGY_NOTE = re.compile(r"제조\s*시설|혼입|함유\s*$")

# 원재료 줄 끝에 띄어쓰기로 이어 붙은 "밀,우유,대두 함유" (쉼표로만 이어지면 원재료와 구분이 안 돼 두지 않는다)
_ALLERGY_TAIL = re.compile(r"(?<![,，·ㆍ\s])\s+((?:[가-힣]{1,8}\s*[,，·ㆍ]\s*)*[가-힣]{1,8}\s*함유)\s*$")

# 모델이 각주·기호를 수식으로 읽을 때 나오는 LaTeX 표기
_LATEX_LINEBREAK = re.compile(r"\\\\|\\newline\b|\\n(?![a-zA-Z])")     # \\, \newline, 글자 그대로의 \n
_LATEX_SCRIPT = re.compile(r"[\^_]\{([^{}]*)\}")                        # ^{*} -> *
_LATEX_COMMAND_ARG = re.compile(r"\\[a-zA-Z]+\s*\{([^{}]*)\}")          # \text{가} -> 가
_LATEX_SYMBOLS = {r"\cdot": "·", r"\times": "×", r"\sim": "~", r"\%": "%", r"\&": "&", r"\#": "#", r"\_": "_"}
_LATEX_LEFTOVER = re.compile(r"\\[()\[\]]|\\[a-zA-Z]+|\$")              # \( \) \[ \] \quad $


class _TableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[str]] = []
        self._cell: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self.rows.append([])
        elif tag in ("td", "th"):
            if not self.rows:
                self.rows.append([])
            self._cell = []

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self._cell is not None:
            self.rows[-1].append(" ".join("".join(self._cell).split()))
            self._cell = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)


def table_to_text(html: str) -> str:
    """<table>을 행마다 "첫 칸: 나머지 칸" 한 줄로 바꾼다. 표가 아니면 그대로 둔다."""
    if "<t" not in html:
        return html
    parser = _TableParser()
    parser.feed(html)
    parser.close()
    lines = []
    for row in parser.rows:
        cells = [c for c in row if c]
        if len(cells) == 1:
            lines.append(cells[0])
        elif cells:
            lines.append(f"{cells[0]}: {' '.join(cells[1:])}")
    return "\n".join(lines) if lines else re.sub(r"<[^>]+>", " ", html).strip()


def collapse_repetition(text: str) -> str:
    """'뒤의 뒤에 뒤의 뒤에 …'처럼 반복된 부분을 한 번으로 줄인다."""
    return _REPEAT.sub(lambda m: m.group(1), text)


def strip_latex(text: str) -> str:
    """'\\(^{*}이 제품은…\\n^{*}본 제품은…\\)' 같은 수식 표기를 보통 글자와 줄바꿈으로 바꾼다."""
    if "\\" not in text and "^{" not in text and "_{" not in text and "$" not in text:
        return text
    text = _LATEX_LINEBREAK.sub("\n", text)
    for _ in range(3):  # ^{\text{*}}처럼 겹친 표기
        text = _LATEX_COMMAND_ARG.sub(r"\1", _LATEX_SCRIPT.sub(r"\1", text))
    for command, symbol in _LATEX_SYMBOLS.items():
        text = text.replace(command, symbol)
    text = _LATEX_LEFTOVER.sub(" ", text)
    return "\n".join(" ".join(line.split()) for line in text.splitlines())


def split_allergy_tail(line: str) -> list[str]:
    """'…허니버터시즈닝 밀,우유,대두 함유' -> ['…허니버터시즈닝', '밀,우유,대두 함유']"""
    match = _ALLERGY_TAIL.search(line)
    if not match or not line[:match.start()].strip():
        return [line]
    return [line[:match.start()].strip(), match.group(1)] 


def _lines(blocks: Iterable[Mapping], collapse: bool) -> list[str]:
    lines = []
    for block in blocks:
        if block.get("block_label") in SKIP_LABELS:
            continue
        content = block.get("block_content") or ""
        if block.get("block_label") == "table" or "<table" in content:
            content = table_to_text(content)
        content = strip_latex(content)
        if collapse:
            content = collapse_repetition(content)
        for line in content.splitlines():
            lines.extend(split_allergy_tail(line.strip()))
    return [line for line in lines if line]


def _section_span(lines: list[str]) -> tuple[int, int, list[str]] | None:
    """(시작 줄, 끝 줄(미포함), 원재료 줄들). 표시가 없거나 내용이 비면 None."""
    for start, line in enumerate(lines):
        match = _INGREDIENT_LABEL.search(line)
        if match:
            break
    else:
        return None
    section = []
    first = line[match.end():].strip()
    if first:
        section.append(first)
    end = start + 1
    while end < len(lines) and not (_NEXT_FIELD.match(lines[end]) or _INGREDIENT_LABEL.match(lines[end])):
        section.append(lines[end])
        end += 1
    return (start, end, section) if section else None


def ingredient_section(lines: list[str]) -> list[str] | None:
    """원재료명 표시부터 다음 표시 항목 전까지의 줄. 표시가 없거나 내용이 비면 None."""
    span = _section_span(lines)
    return span[2] if span else None


def to_text(blocks: Iterable[Mapping], ingredients_only: bool = True, collapse_repeats: bool = True) -> str:
    lines = _lines(blocks, collapse_repeats)
    span = _section_span(lines) if ingredients_only else None
    if span:
        start, end, section = span
        # 원재료 부분 밖에 있는 알레르기 안내만 뒤에 붙인다 (같은 줄이 두 번 들어가지 않게 위치로 거른다)
        outside = lines[:start] + lines[end:]
        notes = [line for line in outside if _ALLERGY_NOTE.search(line) and line not in section]
        lines = section + list(dict.fromkeys(notes))
    return "\n".join(lines)
