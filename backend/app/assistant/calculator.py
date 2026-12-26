"""BMO's calculator: exact arithmetic without any model.

Language models get simple sums wrong ("sete vezes oito" came back as 64, 60, 70 and, from the
small local model, 65). This module does the sum itself, so the answer is right online,
offline and in local-only mode:

- ``to_expression`` turns spoken Portuguese ("vinte e cinco vezes três", "raiz quadrada de
  oitenta e um", "15% de 200") into a symbolic expression ("25*3", "sqrt(81)", "15/100*200");
- ``evaluate`` computes a symbolic expression with a small AST walker (never ``eval``): numbers,
  + - * / ** and parentheses, ``sqrt``, exact fractions, and limits on size;
- ``parse_command`` recognizes a sentence that is *only* a sum ("quanto é sete vezes oito?"),
  for the local command router.
"""

from __future__ import annotations

import ast
import math
import re
import unicodedata
from dataclasses import dataclass
from fractions import Fraction

# Results and operands beyond this are "too big" (and keep the walker fast).
MAX_ABS = 10**15
MAX_EXPONENT = 64
MAX_EXPRESSION_CHARS = 200

_UNITS = {
    "zero": 0,
    "um": 1,
    "uma": 1,
    "dois": 2,
    "duas": 2,
    "tres": 3,
    "quatro": 4,
    "cinco": 5,
    "seis": 6,
    "sete": 7,
    "oito": 8,
    "nove": 9,
    "dez": 10,
    "onze": 11,
    "doze": 12,
    "treze": 13,
    "quatorze": 14,
    "catorze": 14,
    "quinze": 15,
    "dezesseis": 16,
    "dezasseis": 16,
    "dezessete": 17,
    "dezassete": 17,
    "dezoito": 18,
    "dezenove": 19,
    "dezanove": 19,
    "vinte": 20,
    "trinta": 30,
    "quarenta": 40,
    "cinquenta": 50,
    "sessenta": 60,
    "setenta": 70,
    "oitenta": 80,
    "noventa": 90,
    "cem": 100,
    "cento": 100,
    "duzentos": 200,
    "duzentas": 200,
    "trezentos": 300,
    "trezentas": 300,
    "quatrocentos": 400,
    "quatrocentas": 400,
    "quinhentos": 500,
    "quinhentas": 500,
    "seiscentos": 600,
    "seiscentas": 600,
    "setecentos": 700,
    "setecentas": 700,
    "oitocentos": 800,
    "oitocentas": 800,
    "novecentos": 900,
    "novecentas": 900,
}
_SCALES = {"mil": 1000, "milhao": 10**6, "milhoes": 10**6}

# Spoken operators, longest first, as they appear after ``fold`` (no accents, lower case).
_OPERATORS: list[tuple[str, str]] = [
    (r"raiz quadrada de", " sqrt "),
    (r"raiz de", " sqrt "),
    (r"divididos? por", " / "),
    (r"elevados? (?:a|ao|à)", " ** "),
    (r"ao quadrado", " ** 2 "),
    (r"ao cubo", " ** 3 "),
    (r"(?:%|por cento) de", " % "),
    (r"vezes", " * "),
    (r"mais", " + "),
    (r"menos", " - "),
    (r"[x×]", " * "),
    (r"÷", " / "),
    (r"\^", " ** "),
]
# Words that may surround a sum without changing it ("quanto é", "calcula", "por favor").
_PREFIX = re.compile(
    r"^(?:e |entao )?(?:(?:me )?(?:diz|fala|responde) )?"
    r"(?:quanto (?:e|da|faz|sao|seria|vai dar|vai ser)|quantos? (?:e|da|sao)|calcula|calcule"
    r"|faz a conta(?: de)?|qual (?:e )?(?:o )?(?:resultado|valor)(?: de| da conta)?|qual e"
    r"|e)?\s*(?:(?:a|o) (?=raiz))?"
)
_SUFFIX = re.compile(r"\s*(?:por favor|pra mim|para mim|ai)?$")
_NAME = re.compile(r"\b(?:bmo|bimo|beemo|pimo|oi|ei|hey)\b")


def fold(text: str) -> str:
    """Lowercase without accents (own copy: ``tools`` imports this module)."""
    norm = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in norm if not unicodedata.combining(c))


class CalcError(Exception):
    """A sum BMO will not do; ``code`` is the tool's error ("division_by_zero", ...)."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Answer:
    value: Fraction | float
    exact: bool

    def spoken(self) -> str:
        """The result as BMO says it: "56", "2,5", "3,33" (comma, no thousands separator)."""
        if isinstance(self.value, Fraction) and self.value.denominator == 1:
            return str(self.value.numerator)
        number = float(self.value)
        if number.is_integer() and abs(number) < MAX_ABS:
            return str(int(number))
        text = f"{number:.2f}".rstrip("0").rstrip(".")
        return text.replace(".", ",")

    @property
    def approximate(self) -> bool:
        """The spoken text rounds the value (10/3 -> "3,33", sqrt(2) -> "1,41")."""
        shown = Fraction(self.spoken().replace(",", "."))
        value = self.value if isinstance(self.value, Fraction) else Fraction(self.value)
        return shown != value


# --- Spoken Portuguese -> symbolic expression -----------------------------------------


def _words_to_numbers(text: str) -> str:
    """Replace each run of number words ("vinte e cinco", "dois mil e dez") by its digits."""
    tokens = text.split()
    out: list[str] = []
    i = 0
    while i < len(tokens):
        if tokens[i] not in _UNITS and tokens[i] not in _SCALES:
            out.append(tokens[i])
            i += 1
            continue
        total, current, j, last_number = 0, 0, i, i
        while j < len(tokens):
            word = tokens[j]
            if word in _UNITS:
                current += _UNITS[word]
                last_number = j
            elif word in _SCALES:
                total += (current or 1) * _SCALES[word]
                current = 0
                last_number = j
            elif (
                word == "e"
                and j + 1 < len(tokens)
                and (tokens[j + 1] in _UNITS or tokens[j + 1] in _SCALES)
            ):
                pass  # "vinte e cinco": the "e" joins parts of one number
            else:
                break
            j += 1
        out.append(str(total + current))
        i = last_number + 1
    return " ".join(out)


def to_expression(text: str) -> str | None:
    """A symbolic expression for spoken arithmetic, or ``None`` if ``text`` is not only a sum.

    ``text`` may still carry "quanto é", BMO's name and punctuation; the result has only
    digits, operators, parentheses and ``sqrt``.
    """
    t = fold(text)
    t = re.sub(r"(\d),(\d)", r"\1.\2", t)  # "2,5" is two and a half
    t = re.sub(r"[?!;:\"']", " ", t)
    t = re.sub(r"(?<!\d)[.,]|[.,](?!\d)", " ", t)
    t = _NAME.sub(" ", t)
    t = re.sub(r"\s+", " ", t).strip()
    t = _SUFFIX.sub("", _PREFIX.sub("", t, count=1)).strip()
    if not t:
        return None
    t = _words_to_numbers(t)
    for pattern, symbol in _OPERATORS:
        t = re.sub(rf"(?<![a-z]){pattern}(?![a-z])", symbol, t)
    t = re.sub(r"\s+", " ", t).strip()
    # "a % de b" is a percentage of b.
    t = re.sub(r"(\d+(?:\.\d+)?) % ", r"\1 / 100 * ", t)
    # "sqrt 81" -> "sqrt(81)" (one number, or a parenthesized group).
    t = re.sub(r"sqrt (\d+(?:\.\d+)?)", r"sqrt(\1)", t)
    if not re.fullmatch(r"[\d.\s+\-*/()]*(?:sqrt\([\d.]+\)[\d.\s+\-*/()]*)*", t):
        return None
    if not re.search(r"\d", t) or not re.search(r"[+\-*/]|sqrt", t):
        return None  # a lone number is not a sum
    return t.replace(" ", "")


# --- Safe evaluation ----------------------------------------------------------------------


def _check(value: Fraction | float) -> Fraction | float:
    if isinstance(value, float) and not math.isfinite(value):
        raise CalcError("too_big")
    if abs(value) > MAX_ABS:
        raise CalcError("too_big")
    return value


def _eval(node: ast.AST) -> Fraction | float:
    if isinstance(node, ast.Expression):
        return _eval(node.body)
    if isinstance(node, ast.Constant) and type(node.value) in (int, float):
        return _check(Fraction(str(node.value)))
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        value = _eval(node.operand)
        return -value if isinstance(node.op, ast.USub) else value
    if isinstance(node, ast.BinOp):
        left, right = _eval(node.left), _eval(node.right)
        if isinstance(node.op, ast.Add):
            return _check(left + right)
        if isinstance(node.op, ast.Sub):
            return _check(left - right)
        if isinstance(node.op, ast.Mult):
            return _check(left * right)
        if isinstance(node.op, ast.Div):
            if right == 0:
                raise CalcError("division_by_zero")
            return _check(left / right)
        if isinstance(node.op, ast.Pow):
            if abs(right) > MAX_EXPONENT:
                raise CalcError("too_big")
            if isinstance(right, Fraction) and right.denominator == 1:
                if left == 0 and right < 0:
                    raise CalcError("division_by_zero")
                if isinstance(left, Fraction):
                    return _check(left ** int(right))
            if left < 0:
                raise CalcError("not_real")
            return _check(float(left) ** float(right))
    if (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "sqrt"
        and len(node.args) == 1
        and not node.keywords
    ):
        value = _eval(node.args[0])
        if value < 0:
            raise CalcError("not_real")
        if isinstance(value, Fraction):
            num, den = math.isqrt(value.numerator), math.isqrt(value.denominator)
            if num * num == value.numerator and den * den == value.denominator:
                return Fraction(num, den)
        return math.sqrt(float(value))
    raise CalcError("not_arithmetic")


def evaluate(expression: str) -> Answer:
    """Compute a symbolic expression ("7*8", "(2+3)/4", "sqrt(81)", "2**10")."""
    expr = expression.strip().replace("×", "*").replace("÷", "/").replace("^", "**")
    expr = re.sub(r"(\d),(\d)", r"\1.\2", expr)
    if not expr or len(expr) > MAX_EXPRESSION_CHARS:
        raise CalcError("not_arithmetic")
    try:
        tree = ast.parse(expr, mode="eval")
    except (SyntaxError, ValueError):
        raise CalcError("not_arithmetic") from None
    value = _eval(tree)
    return Answer(value=value, exact=isinstance(value, Fraction))


def calculate(text: str) -> tuple[str, Answer]:
    """``text`` in words or symbols -> (symbolic expression, answer)."""
    expr = to_expression(text)
    if expr is None:
        expr = text
    return expr, evaluate(expr)


def parse_command(text: str) -> str | None:
    """The expression when ``text`` is only a sum ("BMO, quanto é sete vezes oito?")."""
    if len(text) > MAX_EXPRESSION_CHARS:
        return None
    return to_expression(text)
