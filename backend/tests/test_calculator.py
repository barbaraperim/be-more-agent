"""BMO's calculator (app/assistant/calculator.py): exact sums without a model, online or not."""

from __future__ import annotations

import ast
import contextlib
import inspect
import logging
import random
import time
from fractions import Fraction
from pathlib import Path
from typing import Any

import pytest

from app.assistant import calculator
from app.assistant.calculator import CalcError, calculate, evaluate, parse_command
from app.assistant.providers.commands import match_command
from app.assistant.providers.mock import tool_reply
from app.assistant.tools import CalculateArgs, ToolError, _calculate
from app.assistant.types import ToolResult
from tests.test_api import make_client

pytestmark = pytest.mark.anyio


@pytest.mark.parametrize(
    ("said", "expression", "result"),
    [
        ("BMO, quanto é sete vezes oito?", "7*8", "56"),
        ("Oi, BMO, quanto é sete vezes oito?", "7*8", "56"),
        ("quanto é 12 + 15", "12+15", "27"),
        ("7x8", "7*8", "56"),
        ("quanto dá cem dividido por quatro?", "100/4", "25"),
        ("e vinte e cinco menos três?", "25-3", "22"),
        ("quanto é 2,5 vezes 4", "2.5*4", "10"),
        ("nove ao quadrado", "9**2", "81"),
        ("qual é a raiz quadrada de 81?", "sqrt(81)", "9"),
        ("quanto é 15% de 200?", "15/100*200", "30"),
        ("dois elevado a dez", "2**10", "1024"),
        ("quanto é cento e vinte e três mais dois mil e dez?", "123+2010", "2133"),
        ("calcula 37 vezes 24 por favor", "37*24", "888"),
        ("quanto é menos cinco mais três", "-5+3", "-2"),
        ("quanto é (2+3)*4", "(2+3)*4", "20"),
        ("quanto é um milhão dividido por mil", "1000000/1000", "1000"),
        ("quanto é 1 dividido por 4", "1/4", "0,25"),
    ],
)
def test_spoken_sums(said: str, expression: str, result: str) -> None:
    assert parse_command(said) == expression
    assert evaluate(expression).spoken() == result


@pytest.mark.parametrize(
    "said",
    [
        "oi BMO",
        "toca Os Mutantes",
        "quero mais um abraço",
        "uma vez mais, BMO!",
        "me conta sete histórias",
        "que horas são?",
        "quanto é o amor?",
        "dez",
        "BMO 2",
        "quanto custa um sorvete?",
        "faz cara de bravo",
        "quantos anos você tem?",
    ],
)
def test_not_a_sum(said: str) -> None:
    assert parse_command(said) is None


def test_rounded_results_say_so() -> None:
    third = evaluate("10/3")
    assert third.spoken() == "3,33" and third.approximate
    root = evaluate("sqrt(2)")
    assert root.spoken() == "1,41" and root.approximate
    assert not evaluate("1/4").approximate and evaluate("sqrt(16)").value == Fraction(4)
    assert evaluate("0.1+0.2").spoken() == "0,3"  # exact fractions, not floats


@pytest.mark.parametrize(
    ("expression", "code"),
    [
        ("1/0", "division_by_zero"),
        ("0**-1", "division_by_zero"),
        ("10**100", "too_big"),
        ("2**64**64", "too_big"),
        ("999999999*999999999", "too_big"),
        ("sqrt(-4)", "not_real"),
        ("(-8)**0.5", "not_real"),
        # Never Python: names, calls, attributes, strings, comprehensions.
        ("__import__('os').system('ls')", "not_arithmetic"),
        ("open('x')", "not_arithmetic"),
        ("(1).__class__", "not_arithmetic"),
        ("'a'*3", "not_arithmetic"),
        ("[x for x in range(9)]", "not_arithmetic"),
        ("sqrt(1, 2)", "not_arithmetic"),
        ("x", "not_arithmetic"),
        ("7 *", "not_arithmetic"),
        ("1" * 300, "too_big"),  # longer than any sum BMO takes
    ],
)
def test_refused(expression: str, code: str) -> None:
    with pytest.raises(CalcError) as caught:
        evaluate(expression)
    assert caught.value.code == code


def test_calculate_accepts_words_or_symbols() -> None:
    assert calculate("sete vezes oito")[1].spoken() == "56"
    assert calculate("7 × 8")[1].spoken() == "56"
    assert calculate("2^10")[1].spoken() == "1024"


async def test_the_tool() -> None:
    ctx: Any = None
    out = await _calculate(CalculateArgs(expression="sete vezes oito"), ctx)
    assert out == {"expression": "7*8", "result": "56", "approximate": False}
    with pytest.raises(ToolError) as caught:
        await _calculate(CalculateArgs(expression="1/0"), ctx)
    assert caught.value.code == "division_by_zero"
    assert "zero" in caught.value.data["say"]


def test_bmo_says_the_result() -> None:
    def reply(data: dict[str, Any], ok: bool = True) -> str:
        return tool_reply(ToolResult(call_id="c", name="calculate", ok=ok, data=data))

    assert reply({"result": "56", "approximate": False}) == "BMO fez a conta: dá 56!"
    assert reply({"result": "3,33", "approximate": True}) == (
        "BMO fez a conta: dá mais ou menos 3,33."
    )
    assert reply({"error": "division_by_zero", "say": "Nem o BMO."}, ok=False) == "Nem o BMO."


def test_a_sum_is_a_local_command() -> None:
    call = match_command("BMO, quanto é sete vezes oito?")
    assert call is not None and call.name == "calculate"
    assert call.arguments == {"expression": "7*8"}
    assert match_command("quanto é 12 + 15?") is not None  # "+" survives
    # Only when the tool is offered.
    assert match_command("quanto é sete vezes oito?", {"get_current_time"}) is None
    assert match_command("me conta sete histórias") is None


def test_sums_without_internet(tmp_path: Path) -> None:
    from tests.test_api import skip_snapshot
    from tests.test_offline import ask

    with make_client(
        env="development",
        llm_provider="groq",  # a cloud model, unreachable: the device answers by itself
        save_dir=tmp_path / "game",
        assistant_data_dir=tmp_path / "a",
    ) as client:
        rt: Any = client.app.state.runtime  # type: ignore[attr-defined]
        rt.simulation.internet_loss = True
        with client.websocket_connect("/ws") as ws:
            skip_snapshot(ws)
            out = ask(client, ws, "BMO, quanto é sete vezes oito?")
            assert set(out["routes"]) == {"commands"} and not out["error"]
            assert out["text"] == "BMO fez a conta: dá 56!"
            out = ask(client, ws, "quanto é 1 dividido por 0?")
            assert set(out["routes"]) == {"commands"}
            assert out["text"] == "BMO tentou dividir por zero. O universo não colaborou."
            out = ask(client, ws, "quanto é dez elevado a cem?")
            assert set(out["routes"]) == {"commands"}
            assert out["text"] == "Essa conta é grande demais para os pequenos circuitos de BMO."


# --- Limits: legitimate sums still work, hostile ones are refused quickly ---------------


@pytest.mark.parametrize(
    ("expression", "result"),
    [
        ("7*8", "56"),
        ("(2+3)/4", "1,25"),
        ("12,5/100*80", "10"),  # 12,5% de 80
        ("sqrt(2.25)", "1,5"),  # exact: sqrt(9/4)
        ("sqrt(1/4)", "0,5"),
        ("2**-2", "0,25"),
        ("9**0.5", "3"),
        ("(-2)**3", "-8"),
        ("-2**2", "-4"),  # the power first, as written
        ("(0-sqrt(2))**2", "2"),  # a negative float to a whole power is real
        ("(1/2)**64", "0"),  # the largest exponent, on a fraction
        ("1**64", "1"),
        ("1e3+1", "1001"),
        ("2.5e-3*4e2", "1"),
        ("-0.001", "0"),  # rounds to zero: never "-0"
        ("999999999999999", "999999999999999"),  # just under MAX_ABS
        ("+".join(["1"] * 32), "32"),  # 32 numbers: the node and depth limits, exactly
        ("+".join(["-1"] * 20), "-20"),  # 39 operations
        ("-" * 31 + "1", "-1"),  # 31 signs, 32 deep
        ("(" * 98 + "1+1" + ")" * 98, "2"),  # parentheses add no depth
    ],
)
def test_legitimate_sums_within_the_limits(expression: str, result: str) -> None:
    assert evaluate(expression).spoken() == result


@pytest.mark.parametrize(
    ("said", "result"),
    [
        ("quanto é quinze por cento de duzentos?", "30"),  # "cento" was read as 100
        ("dez por cento de cento e vinte", "12"),
        ("qual é a raiz quadrada de 2,25?", "1,5"),
        ("dois elevado a menos dois", "0,25"),
        ("menos dois ao cubo", "-8"),
        ("quanto é três mil e quinhentos dividido por sete?", "500"),
        ("BMO, quanto é 12,5% de 80?", "10"),
    ],
)
def test_spoken_sums_within_the_limits(said: str, result: str) -> None:
    assert calculate(said)[1].spoken() == result


def test_decimals_stay_exact() -> None:
    # Read from the text, not through a float (which kept about 17 digits of it).
    assert evaluate("0.1234567890123456789").value == Fraction(1234567890123456789, 10**19)
    assert evaluate("1e-5").value == Fraction(1, 100000)
    assert evaluate("1e-100").value == Fraction(1, 10**100)  # written exponents up to 100
    assert evaluate("0.1+0.2").value == Fraction(3, 10)


# The same powers on a fraction near 1 nest into ever bigger numerators: two levels held an
# 81 640-bit numerator, four took longer than 30 s, all on the event loop.
NESTED = "(1+1/999999)**64"
PRIMES = "(999983/999979)**64*(999961/999959)**64*(999953/999931)**64"


@pytest.mark.parametrize(
    ("expression", "code"),
    [
        # Fractions with nested powers.
        (f"({NESTED})**64", "too_big"),
        (f"(({NESTED})**64)**64", "too_big"),
        (f"((({NESTED})**64)**64)**64", "too_big"),
        (f"({NESTED})**4", "too_big"),  # 1 276 bits, to the 4th: estimated at 5 104
        ("(1/3)**64**64", "too_big"),
        # Intermediate results too big, even when the final one would not be.
        ("10**16/10", "too_big"),
        ("999999999*999999999/999999999", "too_big"),
        (f"{PRIMES}*(999917/999907)**64", "too_big"),  # about 1, with a 5 100-bit numerator
        # Too deep, too many numbers, too many operations.
        ("-" * 32 + "1", "too_big"),
        ("-" * 60 + "1", "too_big"),
        ("-" * 199 + "1", "too_big"),
        ("-(" * 40 + "1" + ")" * 40, "too_big"),
        ("sqrt(" * 33 + "16" + ")" * 33, "too_big"),
        ("+".join(["1"] * 33), "too_big"),
        ("+".join(["-1"] * 21), "too_big"),  # 62 nodes, 21 deep, but 41 operations
        # Exponents and written numbers.
        ("2**65", "too_big"),
        ("1**65", "too_big"),  # the exponent alone: not computed
        ("1000000**63.5", "too_big"),  # a float power refused before it overflows
        ("1e999", "too_big"),
        ("1e999+1", "too_big"),
        ("1e-999999999", "too_big"),  # 10**999999999 never built
        ("1e100", "too_big"),
        ("1" * 16, "too_big"),
        # No answer, or no real one.
        ("0**-0.5", "division_by_zero"),
        ("0.0**-2", "division_by_zero"),
        ("5/(3-3)", "division_by_zero"),
        ("1/(1/2-0.5)", "division_by_zero"),
        ("1/(sqrt(2)-sqrt(2))", "division_by_zero"),
        ("(-1)**(1/3)", "not_real"),
        ("sqrt(0-2)", "not_real"),
        ("sqrt(-0.0001)", "not_real"),
        # Malformed, or not arithmetic.
        ("", "not_arithmetic"),
        ("   ", "not_arithmetic"),
        ("* 7", "not_arithmetic"),
        ("(1+2", "not_arithmetic"),
        ("1+2)", "not_arithmetic"),
        ("1..2", "not_arithmetic"),
        ("1 2", "not_arithmetic"),
        ("2**", "not_arithmetic"),
        ("1e", "not_arithmetic"),
        ("1\x002", "not_arithmetic"),
        ("sqrt()", "not_arithmetic"),
        ("sqrt", "not_arithmetic"),
        ("sqrt(4)(2)", "not_arithmetic"),
        ("sqrt(x=4)", "not_arithmetic"),
        ("sqrt(*[4])", "not_arithmetic"),
        ("math.sqrt(4)", "not_arithmetic"),
        ("abs(-1)", "not_arithmetic"),
        ("7 % 2", "not_arithmetic"),
        ("7 // 2", "not_arithmetic"),
        ("1 < 2", "not_arithmetic"),
        ("(1, 2)", "not_arithmetic"),
        ("1j", "not_arithmetic"),
        ("True+1", "not_arithmetic"),
        ("None", "not_arithmetic"),
        ("...", "not_arithmetic"),
        ("b'1'", "not_arithmetic"),
        ("f'{1}'", "not_arithmetic"),
        ("lambda: 1", "not_arithmetic"),
        ("1 if 1 else 2", "not_arithmetic"),
        ("(x := 1)", "not_arithmetic"),
    ],
)
def test_hostile_expressions_are_refused_quickly(
    expression: str, code: str, caplog: pytest.LogCaptureFixture
) -> None:
    started = time.perf_counter()
    with caplog.at_level(logging.WARNING), pytest.raises(CalcError) as caught:
        evaluate(expression)
    assert caught.value.code == code
    assert time.perf_counter() - started < 0.5
    # Refused by the limits themselves, not by the last-resort OverflowError/RecursionError net.
    assert "refused after" not in caplog.text


def test_the_bit_limit_allows_what_fits() -> None:
    # Three such powers multiplied stay under MAX_BITS (3 827 bits); a fourth is refused above.
    answer = evaluate(PRIMES)
    assert answer.exact and answer.spoken() == "1" and answer.approximate


def test_a_power_is_refused_before_it_runs(monkeypatch: pytest.MonkeyPatch) -> None:
    powers: list[Any] = []
    real = Fraction.__pow__

    def spy(base: Fraction, exponent: Any, *rest: Any) -> Any:
        powers.append(exponent)
        return real(base, exponent, *rest)

    monkeypatch.setattr(Fraction, "__pow__", spy)
    with pytest.raises(CalcError, match="too_big"):
        evaluate(f"({NESTED})**64")
    assert powers == [64]  # the inner power ran; the outer one was estimated and refused


def test_long_text_is_refused_before_anything_else() -> None:
    with pytest.raises(CalcError, match="too_big"):
        calculate("um mais " * 30 + "um")
    with pytest.raises(CalcError, match="too_big"):
        evaluate("1+" * 100 + "1")
    assert parse_command("quanto é " + "1+" * 100 + "1") is None


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (OverflowError, "too_big"),
        (RecursionError, "too_big"),
        (MemoryError, "too_big"),
        (ZeroDivisionError, "division_by_zero"),
        (ValueError, "not_arithmetic"),
        (TypeError, "not_arithmetic"),
    ],
)
def test_unexpected_errors_still_become_answers(
    error: type[BaseException], code: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Never expected (the limits come first), but a slip still gets BMO's answer, not a crash.
    def broken(*_: Any) -> Any:
        raise error()

    monkeypatch.setattr(calculator, "_eval", broken)
    with pytest.raises(CalcError) as caught:
        evaluate("1+1")
    assert caught.value.code == code


def test_only_calc_errors_escape() -> None:
    # Random expressions from arithmetic pieces: each one is an answer or a CalcError, fast.
    pieces = ["1", "9", "0", "2", "0.5", "999999", "1e5", "1e-90", "64", "63.5"]
    pieces += ["+", "-", "*", "/", "**", "**", "(", "(", ")", ")", "sqrt(", "-(", " "]
    rng = random.Random(1)
    started = time.perf_counter()
    for _ in range(3000):
        expression = "".join(rng.choice(pieces) for _ in range(rng.randint(1, 60)))
        with contextlib.suppress(CalcError):
            evaluate(expression)
    assert time.perf_counter() - started < 10


def test_no_eval_no_imports_no_outside_world() -> None:
    tree = ast.parse(inspect.getsource(calculator))
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported |= {alias.name for alias in node.names}
        elif isinstance(node, ast.ImportFrom):
            imported.add(node.module or "")
        elif isinstance(node, ast.Name):
            assert node.id not in {"eval", "exec", "compile", "__import__", "open", "getattr"}
        elif isinstance(node, ast.Attribute):
            assert node.attr not in {"system", "popen", "import_module", "literal_eval"}
    assert imported <= {
        "__future__",
        "ast",
        "dataclasses",
        "fractions",
        "logging",
        "math",
        "re",
        "unicodedata",
    }


@pytest.mark.parametrize(
    ("expression", "say"),
    [
        ("1/0", "BMO tentou dividir por zero. O universo não colaborou."),
        ("10**100", "Essa conta é grande demais para os pequenos circuitos de BMO."),
        (f"(({NESTED})**64)**64", "Essa conta é grande demais para os pequenos circuitos de BMO."),
        ("sqrt(-4)", "Essa conta não tem resposta nos números que o BMO conhece."),
        ("7 *", "BMO não conseguiu interpretar essa operação."),
        ("__import__('os')", "BMO não conseguiu interpretar essa operação."),
    ],
)
async def test_bmo_explains_each_refusal(expression: str, say: str) -> None:
    ctx: Any = None
    with pytest.raises(ToolError) as caught:
        await _calculate(CalculateArgs(expression=expression), ctx)
    assert caught.value.data["say"] == say
    result = ToolResult(call_id="c", name="calculate", ok=False, data=caught.value.data)
    assert tool_reply(result) == say
