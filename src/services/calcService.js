/**
 * Avaliador de expressões matemáticas seguro (sem eval de código arbitrário).
 * Aceita apenas dígitos, operadores, parênteses e funções whitelisted.
 */

const FUNCS = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  cbrt: Math.cbrt,
  log: Math.log10,
  ln: Math.log,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  pow: Math.pow,
  min: Math.min,
  max: Math.max
};

const FUNC_RE = Object.keys(FUNCS).join('|');
const SAFE_EXPR_RE = new RegExp(
  `^[\\d\\s.,+\\-*/%^()\\[\\]a-zA-Z_]*$`
);

export function calcularExpressao(raw) {
  let expr = String(raw || '').trim();
  if (!expr) throw new Error('Informe a expressão.');

  // Remove "quanto é", "calcula", etc. se vier junto (antes de tirar espaços)
  expr = expr.replace(/^(quanto (e|eh|é|da|dá|sera|será)|calcula|calcule|resolve|some|subtraia|multiplique|divida)\s*/i, '');
  // "raiz de 81" / "raiz quadrada de 81" -> sqrt(81)
  expr = expr.replace(/\braiz\s*(?:quadrada\s+)?(?:de\s*)?(\d+(?:[.,]\d+)?)/gi, 'sqrt($1)');

  // Normalizações pt-BR -> matemática
  expr = expr
    .replace(/,/g, expr.includes('(') ? ',' : '.') // vírgula decimal só sem funções (senão é separador de args)
    .replace(/×/g, '*').replace(/÷/g, '/')
    .replace(/\bde\b/gi, '*')                 // "15% de 240" -> "15% * 240"
    .replace(/\bvezes\b/gi, '*')
    .replace(/\be\b/gi, '+')                  // "2 e 2" -> "2 + 2" (cuidado: "e" em palavras?)
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)') // percentual
    .replace(/\^/g, '**')
    .replace(/(\d+(?:\.\d+)?)\s*x\s*(?=\d)/gi, '$1*') // "3x5" -> "3*5"
    .replace(/\s+/g, '');

  if (!SAFE_EXPR_RE.test(expr)) {
    throw new Error('Expressão contém caracteres inválidos.');
  }
  // Só permite identificadores que sejam funções conhecidas
  const ids = expr.match(/[a-zA-Z_]+/g) || [];
  for (const id of ids) {
    if (!(id.toLowerCase() in FUNCS)) {
      throw new Error(`Função não permitida: "${id}".`);
    }
  }

  // Converte sqrt( -> Math.sqrt( etc. via wrapper seguro
  let js = expr;
  for (const name of Object.keys(FUNCS)) {
    js = js.replace(new RegExp(`\\b${name}\\s*\\(`, 'gi'), `__F.${name}(`);
  }
  js = js.replace(/\b__F\./g, '__F.');

  let result;
  try {
    const fn = new Function('__F', `"use strict"; return (${js});`);
    result = fn(FUNCS);
  } catch {
    throw new Error('Não consegui interpretar a expressão.');
  }

  if (typeof result !== 'number' || !Number.isFinite(result)) {
    throw new Error('Resultado inválido.');
  }

  const rounded = Math.abs(result) >= 1e15 || (result !== 0 && Math.abs(result) < 1e-10)
    ? result.toExponential(6)
    : Math.round(result * 1e10) / 1e10;

  return {
    success: true,
    action: 'calcular',
    expression: raw,
    result: rounded,
    message: `${raw} = ${rounded}`
  };
}
