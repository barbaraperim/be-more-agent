"""BMO's calculator: exact arithmetic without any model.

Language models get simple sums wrong ("sete vezes oito" came back as 64, 60, 70 and, from the
small local model, 65). This module does the sum itself, so the answer is right online,
offline and in local-only mode:

- ``to_expression`` turns spoken Portuguese ("vinte e cinco vezes três", "raiz quadrada de
  oitenta e um", "15% de 200") into a symbolic expression ("25*3", "sqrt(81)", "15/100*200");
- ``evaluate`` computes a symbolic expression with a small AST walker (never ``eval``, no names,
  no calls but ``sqrt``, nothing outside this module): numbers, + - * / ** and parentheses,
  ``sqrt``, exact fractions;
- ``parse_command`` recognizes a sentence that is *only* a sum ("quanto é sete vezes oito?"),
  for the local command router.

Limits (docs/assistant.md, "The calculator's limits"). A small *value* can hide a huge
*fraction*: ``((1+1/999999)**64)**64`` is about 1.004 with an 81 640-bit numerator, and one
more ``**64`` takes minutes on the event loop. So, besides the size of any result, the shape of
the expression (length, numbers and operations, depth) is checked before anything is computed,
and every fraction's numerator and denominator are kept under ``MAX_BITS``. A power is checked
*before* it runs (its exponent, the bits it would produce, the size a float result would
reach); every other operation has operands already under the limits, so it is cheap, and its
result is checked. Any failure is a ``CalcError`` with a code BMO explains; nothing else
escapes ``evaluate``.
"""

from __future__ import annotations

import ast
import logging
import math
import re
import unicodedata
from dataclasses import dataclass
from fractions import Fraction

log = logging.getLogger(__name__)

# The limits (why each one: docs/assistant.md, "The calculator's limits").
MAX_EXPRESSION_CHARS = 200  # the tool's own argument limit; a spoken sum is far shorter
MAX_NODES = 64  # numbers and operations together: a sum of up to 32 numbers
MAX_OPERATIONS = 40  # + - * / ** sqrt and signs (signs add operations, not numbers)
MAX_DEPTH = 32  # nesting (a sum of n numbers is n deep; signs and roots add one each)
MAX_ABS = 10**15  # any value, intermediate or final
MAX_BITS = 4096  # a fraction's numerator and denominator (about 1 233 digits each)
MAX_EXPONENT = 64  # |exponent| of a power
MAX_LITERAL_EXPONENT = 100  # the written exponent of a number ("1e5")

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
    (r"% de", " % "),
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
        if text == "-0":  # -0.001 rounds to zero: never "menos zero"
            text = "0"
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
    # "por cento" first: "cento" alone is a number ("cento e vinte"), and was read as 100.
    t = re.sub(r"(?<![a-z])por cento(?![a-z])", "%", t)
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

Number = Fraction | float
_UNARY = (ast.UAdd, ast.USub)
_BINARY = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)
_DECIMAL = re.compile(r"(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?")


def _too_big() -> CalcError:
    return CalcError("too_big")


def _inspect(tree: ast.Expression) -> None:
    """The expression's shape, before any arithmetic: only numbers, signs, + - * / **,
    parentheses and ``sqrt(x)``; and not too many of them, nor too deeply nested. Walked with
    a list, not recursion, so a deep tree cannot exhaust the stack here."""
    nodes = operations = 0
    stack: list[tuple[ast.AST, int]] = [(tree.body, 1)]
    while stack:
        node, depth = stack.pop()
        nodes += 1
        if nodes > MAX_NODES or depth > MAX_DEPTH:
            raise _too_big()
        if isinstance(node, ast.Constant):
            if type(node.value) not in (int, float):  # never bool, str, complex, None
                raise CalcError("not_arithmetic")
            continue
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, _UNARY):
            stack.append((node.operand, depth + 1))
        elif isinstance(node, ast.BinOp) and isinstance(node.op, _BINARY):
            stack.append((node.left, depth + 1))
            stack.append((node.right, depth + 1))
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id == "sqrt"
            and len(node.args) == 1
            and not node.keywords
        ):
            stack.append((node.args[0], depth + 1))
        else:
            raise CalcError("not_arithmetic")
        operations += 1
        if operations > MAX_OPERATIONS:
            raise _too_big()


def _check(value: Number) -> Number:
    """Every value, as it is made: finite, not too big, a fraction not too complex."""
    if isinstance(value, float):
        if not math.isfinite(value):
            raise _too_big()
    elif value.numerator.bit_length() > MAX_BITS or value.denominator.bit_length() > MAX_BITS:
        raise _too_big()
    if abs(value) > MAX_ABS:
        raise _too_big()
    return value


def _literal(node: ast.Constant, source: str) -> Number:
    """A number as written. A decimal comes from its text, so it stays exact ("0.1" is 1/10,
    and every digit of a long one counts), with its written exponent checked first."""
    value = node.value
    if type(value) is int:
        return _check(Fraction(value))
    text = (ast.get_source_segment(source, node) or "").replace("_", "").lower()
    match = _DECIMAL.fullmatch(text)
    if match is None or not (match.group(1) or match.group(2)):
        if not math.isfinite(value):  # no text to read (never expected): the float itself
            raise _too_big()
        return _check(Fraction(repr(value)))
    if abs(int(match.group(3) or 0)) > MAX_LITERAL_EXPONENT:
        raise _too_big()  # "1e999", "1e-999999999": refused before building it
    return _check(Fraction(text))


def _power(base: Number, exponent: Number) -> Number:
    """``base ** exponent``, with its cost estimated before it runs."""
    if abs(exponent) > MAX_EXPONENT:
        raise _too_big()
    if base == 0 and exponent < 0:
        raise CalcError("division_by_zero")  # 0 ** -1 is 1 / 0
    whole = isinstance(exponent, Fraction) and exponent.denominator == 1
    if whole and isinstance(base, Fraction):
        n = int(exponent)
        size = max(base.numerator.bit_length(), base.denominator.bit_length())
        if size * abs(n) > MAX_BITS:
            raise _too_big()  # the exact power would hold too many digits
        return _check(base**n)
    if base < 0 and not whole:
        raise CalcError("not_real")  # (-8) ** 0.5: no real answer
    b, e = float(base), float(exponent)
    if b != 0 and e * math.log10(abs(b)) > math.log10(MAX_ABS) + 1:
        raise _too_big()  # a float result this big would overflow, or be refused anyway
    return _check(b**e)


def _sqrt(value: Number) -> Number:
    if value < 0:
        raise CalcError("not_real")
    if isinstance(value, Fraction):
        num, den = math.isqrt(value.numerator), math.isqrt(value.denominator)
        if num * num == value.numerator and den * den == value.denominator:
            return _check(Fraction(num, den))
    return _check(math.sqrt(float(value)))


def _eval(node: ast.AST, source: str) -> Number:
    """The value of a tree ``_inspect`` accepted (its depth bounds this recursion). Operands
    are already under the limits, so + - * / are cheap; a power is checked before it runs."""
    if isinstance(node, ast.Constant):
        return _literal(node, source)
    if isinstance(node, ast.UnaryOp):
        value = _eval(node.operand, source)
        return -value if isinstance(node.op, ast.USub) else value
    if isinstance(node, ast.BinOp):
        left, right = _eval(node.left, source), _eval(node.right, source)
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
        return _power(left, right)
    if isinstance(node, ast.Call):
        return _sqrt(_eval(node.args[0], source))
    raise CalcError("not_arithmetic")  # pragma: no cover - _inspect let nothing else through


def _evaluate(expression: str) -> Answer:
    expr = expression.strip().replace("×", "*").replace("÷", "/").replace("^", "**")
    expr = re.sub(r"(\d),(\d)", r"\1.\2", expr)
    if not expr:
        raise CalcError("not_arithmetic")
    try:
        tree = ast.parse(expr, mode="eval")
        _inspect(tree)
        value = _eval(tree.body, expr)
    except CalcError:
        raise
    except (SyntaxError, ValueError, TypeError) as exc:  # malformed: "7 *", a null byte...
        log.debug("calculator: not arithmetic (%s)", type(exc).__name__)
        raise CalcError("not_arithmetic") from None
    except ZeroDivisionError:
        raise CalcError("division_by_zero") from None
    except (OverflowError, MemoryError, RecursionError) as exc:  # never expected: the limits
        log.warning("calculator: refused after %s", type(exc).__name__)
        raise _too_big() from None
    return Answer(value=value, exact=isinstance(value, Fraction))


def evaluate(expression: str) -> Answer:
    """Compute a symbolic expression ("7*8", "(2+3)/4", "sqrt(81)", "2**10"). Raises only
    ``CalcError``."""
    if len(expression.strip()) > MAX_EXPRESSION_CHARS:
        raise _too_big()
    return _evaluate(expression)


def calculate(text: str) -> tuple[str, Answer]:
    """``text`` in words or symbols -> (symbolic expression, answer). Raises only
    ``CalcError``."""
    if len(text.strip()) > MAX_EXPRESSION_CHARS:
        raise _too_big()
    expr = to_expression(text)
    if expr is None:
        expr = text
    return expr, _evaluate(expr)


def parse_command(text: str) -> str | None:
    """The expression when ``text`` is only a sum ("BMO, quanto é sete vezes oito?")."""
    if len(text) > MAX_EXPRESSION_CHARS:
        return None
    return to_expression(text)
