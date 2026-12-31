#!/usr/bin/env python3
"""Calculadora científica segura — avaliador AST (sem eval/exec).

stdin : {"expr": "2 + sqrt(9) * sen(30)", "raw": "texto original opcional"}
stdout: {"ok": true, "result": 7.0}
       {"ok": false, "error": "..."}
"""
import ast
import cmath
import json
import math
import operator
import re
import sys

CONSTANTS = {
    "pi": math.pi,
    "π": math.pi,
    "e": math.e,
    "tau": math.tau,
}

FUNCS = {
    "sqrt": math.sqrt, "abs": abs, "round": round,
    "floor": math.floor, "ceil": math.ceil, "trunc": math.trunc,
    "cbrt": lambda x: math.copysign(abs(x) ** (1 / 3), x),
    "log": math.log10, "log10": math.log10, "ln": math.log, "loge": math.log,
    "exp": math.exp,
    "sin": math.sin, "cos": math.cos, "tan": math.tan,
    "asin": math.asin, "acos": math.acos, "atan": math.atan, "atan2": math.atan2,
    "sinh": math.sinh, "cosh": math.cosh, "tanh": math.tanh,
    "pow": math.pow, "min": min, "max": max,
    "deg": math.degrees, "rad": math.radians,
    "sen": math.sin, "cosseno": math.cos,   # aliases pt-BR -> radianos
    "fatorial": math.factorial, "fact": math.factorial,
    "gcd": math.gcd, "perm": math.perm, "comb": math.comb,
    "isqrt": math.isqrt,
}

BIN_OPS = {
    ast.Add: operator.add, ast.Sub: operator.sub,
    ast.Mult: operator.mul, ast.Div: operator.truediv,
    ast.Mod: operator.mod, ast.Pow: operator.pow,
    ast.FloorDiv: operator.floordiv,
}
UNARY_OPS = {ast.UAdd: operator.pos, ast.USub: operator.neg, ast.Not: operator.not_}
CMP_OPS = {
    ast.Eq: operator.eq, ast.NotEq: operator.ne,
    ast.Lt: operator.lt, ast.LtE: operator.le,
    ast.Gt: operator.gt, ast.GtE: operator.ge,
}


def normalize(expr: str) -> str:
    expr = expr.strip()
    expr = re.sub(r"^(quanto (e|eh|é|da|dá|sera|será)|calcula|calcule|resolve|some|subtraia|multiplique|divida)\s*", "", expr, flags=re.I)
    expr = re.sub(r"\braiz\s*(?:quadrada\s+|cúbica\s+)?(?:de\s*)?(\d+(?:[.,]\d+)?)", r"sqrt(\1)", expr, flags=re.I)
    expr = expr.replace(",", "." if "(" not in expr else ",")
    expr = expr.replace("×", "*").replace("÷", "/")
    expr = re.sub(r"\bde\b", "*", expr, flags=re.I)
    expr = re.sub(r"\bvezes\b", "*", expr, flags=re.I)
    # "2 e 2" -> "2 + 2" — somente entre dígitos para não quebrar a constante e.
    expr = re.sub(r"(?<=\d)\s+e\s+(?=\d)", "+", expr, flags=re.I)
    # Percentual só quando NÃO seguido de dígito (senão é operador módulo).
    expr = re.sub(r"(\d+(?:\.\d+)?)\s*%(?!\s*\d)", r"(\1/100)", expr)
    expr = expr.replace("^", "**")
    expr = re.sub(r"(\d+(?:\.\d+)?)\s*x\s*(?=\d)", r"\1*", expr, flags=re.I)
    expr = re.sub(r"\s+", "", expr)
    return expr


def evaluate(node):
    if isinstance(node, ast.Expression):
        return evaluate(node.body)
    if isinstance(node, ast.Constant):
        if isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return node.value
        raise ValueError("Constante não numérica.")
    if isinstance(node, ast.Name):
        key = node.id.lower()
        if key in CONSTANTS:
            return CONSTANTS[key]
        raise ValueError(f"Nome não permitido: {node.id}")
    if isinstance(node, ast.BinOp):
        op = BIN_OPS.get(type(node.op))
        if not op:
            raise ValueError("Operador não permitido.")
        return op(evaluate(node.left), evaluate(node.right))
    if isinstance(node, ast.UnaryOp):
        op = UNARY_OPS.get(type(node.op))
        if not op:
            raise ValueError("Operador unário não permitido.")
        return op(evaluate(node.operand))
    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name):
            raise ValueError("Somente funções diretas são permitidas.")
        fname = node.func.id.lower()
        if fname not in FUNCS:
            raise ValueError(f"Função não permitida: {node.func.id}")
        if node.keywords:
            raise ValueError("Argumentos nomeados não suportados.")
        args = [evaluate(a) for a in node.args]
        try:
            return FUNCS[fname](*args)
        except Exception as exc:
            raise ValueError(f"Erro na função {fname}: {exc}")
    if isinstance(node, ast.Compare):
        if len(node.ops) != 1:
            raise ValueError("Apenas uma comparação por expressão.")
        op = CMP_OPS.get(type(node.ops[0]))
        if not op:
            raise ValueError("Operador de comparação não permitido.")
        return 1.0 if op(evaluate(node.left), evaluate(node.comparators[0])) else 0.0
    raise ValueError(f"Elemento não permitido: {type(node).__name__}.")


def main() -> int:
    try:
        payload = json.load(sys.stdin)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"JSON inválido: {exc}"}))
        return 0

    raw = payload.get("expr") or payload.get("raw") or ""
    if not str(raw).strip():
        print(json.dumps({"ok": False, "error": "Informe a expressão."}))
        return 0

    try:
        expr = normalize(str(raw))
        if not expr:
            raise ValueError("Expressão vazia após normalização.")
        if not re.fullmatch(r"[\d\s.,+\-*/%^()\[\]a-zA-Z_]*", expr):
            raise ValueError("Expressão contém caracteres inválidos.")
        tree = ast.parse(expr, mode="eval")
        result = evaluate(tree)
        if isinstance(result, complex):
            result = result.real
        result = float(result)
        if result != result or result in (float("inf"), float("-inf")):  # NaN/inf
            raise ValueError("Resultado inválido.")
        if abs(result) >= 1e15 or (result != 0 and abs(result) < 1e-10):
            result = float(f"{result:.6e}")
        else:
            result = round(result, 10)
        print(json.dumps({"ok": True, "result": result, "expr": expr}, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)[:200]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
