"""BMO's calculator (app/assistant/calculator.py): exact sums without a model, online or not."""

from __future__ import annotations

from fractions import Fraction
from pathlib import Path
from typing import Any

import pytest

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
        ("1" * 300, "not_arithmetic"),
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
            assert out["text"] == "Dividir por zero? Nem o BMO consegue! Isso quebra a matemática."
