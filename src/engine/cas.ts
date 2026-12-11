import nerdamer from 'nerdamer';
import { derivative, simplify as mathSimplify } from 'mathjs';
import {
  createBaseScope,
  evalNumeric,
  exprToLatex,
  findRootsInRange,
  formatNumber,
  makeScalarEvaluator,
  matchSingleCommandCall,
  normalizeMathText,
  simpsonIntegral,
} from './expression';

export interface CASResult {
  outputText: string;
  outputLatex: string;
  numericText?: string;
  plotExpr?: string;
  error?: string;
}

function splitTopLevelArgs(argStr: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of argStr) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

function toNerdamerSyntax(expr: string): string {
  return normalizeMathText(expr).replace(/\bln\(/g, 'log(');
}

function fromNerdamerSyntax(expr: string): string {
  return expr.replace(/\blog\(/g, 'ln(');
}

function safeToTex(entity: { text: () => string; toTeX?: () => string }): string {
  if (typeof entity.toTeX === 'function') {
    return entity.toTeX();
  }
  return exprToLatex(fromNerdamerSyntax(entity.text()));
}

function expandKnownFunctions(
  expr: string,
  fnDefs: Record<string, { variable: string; expr: string }>,
): string {
  let out = normalizeMathText(expr);
  for (const [fnName, def] of Object.entries(fnDefs)) {
    // Replace simple f(x) or f(arg) references with the body
    const regex = new RegExp(`\\b${fnName}\\(([^()]+)\\)`, 'g');
    out = out.replace(regex, (_m, arg: string) => {
      const trimmedArg = arg.trim();
      if (trimmedArg === def.variable) return `(${def.expr})`;
      const varRegex = new RegExp(`\\b${def.variable}\\b`, 'g');
      return `(${def.expr.replace(varRegex, `(${trimmedArg})`)})`;
    });
    // Also support shorthand Derivative(f) where bare `f` refers to f(x)
    if (out.trim() === fnName) {
      out = def.expr;
    }
  }
  return out;
}

export function evaluateCAS(
  rawInput: string,
  fnDefs: Record<string, { variable: string; expr: string }> = {},
  vars: Record<string, number> = {},
): CASResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { outputText: '', outputLatex: '', error: '수식이나 명령어를 입력하세요.' };
  }

  try {
    // Handle prime notation f'(x) or f''(x)
    const primeMatch = trimmed.match(/^([a-zA-Z]\w*)('+)(?:\(([a-zA-Z])\))?$/);
    if (primeMatch) {
      const [, fnName, primes, v] = primeMatch;
      const def = fnDefs[fnName];
      if (!def) {
        return {
          outputText: '',
          outputLatex: '',
          error: `함수 ${fnName}가 정의되어 있지 않습니다.`,
        };
      }
      const order = primes.length;
      const variable = v || def.variable;
      return computeSymbolicDerivative(def.expr, variable, order);
    }

    // Parse GeoGebra-style commands: Command(arg1, arg2, ...)
    const cmdMatch = matchSingleCommandCall(trimmed);
    if (cmdMatch) {
      const cmd = cmdMatch.cmd.toLowerCase();
      const args = splitTopLevelArgs(cmdMatch.argsRaw).map((a) => expandKnownFunctions(a, fnDefs));

      if (cmd === 'derivative' || cmd === 'diff' || cmd === '미분') {
        const expr = args[0];
        const variable = args[1] && /^[a-zA-Z]\w*$/.test(args[1]) ? args[1] : 'x';
        const order = args[2] ? Math.max(1, Math.min(8, Number(args[2]) || 1)) : 1;
        return computeSymbolicDerivative(expr, variable, order);
      }

      if (cmd === 'integral' || cmd === 'integrate' || cmd === 'defint' || cmd === '적분') {
        if (args.length === 1) {
          return computeSymbolicIntegral(args[0], 'x');
        }
        if (args.length === 2) {
          if (/^[a-zA-Z]\w*$/.test(args[1])) {
            return computeSymbolicIntegral(args[0], args[1]);
          }
        }
        if (args.length === 3) {
          // Integral(f, a, b)
          return computeDefiniteIntegral(args[0], 'x', args[1], args[2], vars);
        }
        if (args.length >= 4) {
          // Integral(f, x, a, b) or defint(f, x, a, b)
          const isVarSecond = /^[a-zA-Z]\w*$/.test(args[1]);
          return isVarSecond
            ? computeDefiniteIntegral(args[0], args[1], args[2], args[3], vars)
            : computeDefiniteIntegral(args[0], args[3], args[1], args[2], vars);
        }
      }

      if (cmd === 'solve' || cmd === 'nsolve' || cmd === '방정식') {
        const eq = args[0];
        const variable = args[1] || 'x';
        return solveSymbolicEquation(eq, variable, cmd === 'nsolve', vars);
      }

      if (cmd === 'factor' || cmd === '인수분해') {
        const res = nerdamer(`factor(${toNerdamerSyntax(args[0])})`);
        const text = fromNerdamerSyntax(res.text());
        return { outputText: text, outputLatex: safeToTex(res), plotExpr: text };
      }

      if (cmd === 'expand' || cmd === '전개') {
        const res = nerdamer(`expand(${toNerdamerSyntax(args[0])})`);
        const text = fromNerdamerSyntax(res.text());
        return { outputText: text, outputLatex: safeToTex(res), plotExpr: text };
      }

      if (cmd === 'simplify' || cmd === '간단히') {
        const res = nerdamer(`simplify(${toNerdamerSyntax(args[0])})`);
        const text = fromNerdamerSyntax(res.text());
        return { outputText: text, outputLatex: safeToTex(res), plotExpr: text };
      }

      if (cmd === 'limit' || cmd === '극한') {
        const expr = toNerdamerSyntax(args[0]);
        const variable = args[1] || 'x';
        const point = args[2] ?? '0';
        const res = nerdamer(`limit(${expr}, ${variable}, ${toNerdamerSyntax(point)})`);
        const text = fromNerdamerSyntax(res.text());
        return { outputText: text, outputLatex: safeToTex(res) };
      }

      if (cmd === 'taylor' || cmd === 'taylorpolynomial' || cmd === '테일러') {
        const expr = toNerdamerSyntax(args[0]);
        let variable = 'x';
        let a = '0';
        let degree = '5';
        if (args.length === 3) {
          a = args[1];
          degree = args[2];
        } else if (args.length >= 4) {
          variable = args[1];
          a = args[2];
          degree = args[3];
        }
        const res = nerdamer(`taylor(${expr}, ${variable}, ${toNerdamerSyntax(a)}, ${degree})`);
        const text = fromNerdamerSyntax(res.text());
        return { outputText: text, outputLatex: safeToTex(res), plotExpr: text };
      }

      if (cmd === 'roots' || cmd === 'root' || cmd === '근') {
        const expr = args[0];
        const a = args[1] ? evalNumeric(args[1], createBaseScope(vars)) : -20;
        const b = args[2] ? evalNumeric(args[2], createBaseScope(vars)) : 20;
        const fn = makeScalarEvaluator(expr, 'x', createBaseScope(vars));
        const roots = findRootsInRange(fn, a, b, 500);
        const formatted = roots.map((r) => formatNumber(r, 5));
        return {
          outputText: formatted.length ? `{${formatted.join(', ')}}` : '{}',
          outputLatex: formatted.length
            ? `\\left\\{ ${formatted.join(',\\; ')} \\right\\}`
            : '\\emptyset',
        };
      }
    }

    // If expression contains '=', treat as equation solve attempt for x
    const expanded = expandKnownFunctions(trimmed, fnDefs);
    if (expanded.includes('=') && !expanded.includes('<=') && !expanded.includes('>=')) {
      return solveSymbolicEquation(expanded, 'x', false, vars);
    }

    // Substitute known numeric variables into CAS when appropriate
    const nerExpr = nerdamer(toNerdamerSyntax(expanded));
    const text = fromNerdamerSyntax(nerExpr.text());
    const latex = safeToTex(nerExpr);
    const numericVal = evalNumeric(expanded, createBaseScope(vars));

    return {
      outputText: text,
      outputLatex: latex,
      numericText: Number.isFinite(numericVal) ? formatNumber(numericVal, 6) : undefined,
      plotExpr: /\b[x]\b/.test(expanded) ? text : undefined,
    };
  } catch (err) {
    // Fallback to mathjs simplify/numeric
    try {
      const expanded = expandKnownFunctions(trimmed, fnDefs);
      const simp = mathSimplify(normalizeMathText(expanded)).toString();
      const numericVal = evalNumeric(expanded, createBaseScope(vars));
      return {
        outputText: simp,
        outputLatex: exprToLatex(simp),
        numericText: Number.isFinite(numericVal) ? formatNumber(numericVal, 6) : undefined,
        plotExpr: /\bx\b/.test(simp) ? simp : undefined,
      };
    } catch {
      return {
        outputText: '',
        outputLatex: '',
        error: err instanceof Error ? err.message : '식을 해석할 수 없습니다.',
      };
    }
  }
}

export function computeSymbolicDerivative(expr: string, variable = 'x', order = 1): CASResult {
  try {
    let curr = toNerdamerSyntax(expr);
    for (let i = 0; i < order; i++) {
      curr = nerdamer(`diff(${curr}, ${variable})`).text();
    }
    const res = nerdamer(curr);
    const text = fromNerdamerSyntax(res.text());
    return {
      outputText: text,
      outputLatex: safeToTex(res),
      plotExpr: text,
    };
  } catch {
    try {
      let node = derivative(normalizeMathText(expr), variable);
      for (let i = 1; i < order; i++) {
        node = derivative(node, variable);
      }
      const text = node.toString();
      return {
        outputText: text,
        outputLatex: node.toTex(),
        plotExpr: text,
      };
    } catch (err) {
      return {
        outputText: '',
        outputLatex: '',
        error: err instanceof Error ? err.message : '미분할 수 없는 식입니다.',
      };
    }
  }
}

export function computeSymbolicIntegral(expr: string, variable = 'x'): CASResult {
  try {
    const res = nerdamer(`integrate(${toNerdamerSyntax(expr)}, ${variable})`);
    const text = fromNerdamerSyntax(res.text());
    return {
      outputText: `${text} + C`,
      outputLatex: `${safeToTex(res)} + C`,
      plotExpr: text,
    };
  } catch (err) {
    return {
      outputText: '',
      outputLatex: '',
      error: err instanceof Error ? err.message : '부정적분을 기호로 구할 수 없습니다.',
    };
  }
}

export function computeDefiniteIntegral(
  expr: string,
  variable: string,
  aExpr: string,
  bExpr: string,
  vars: Record<string, number> = {},
): CASResult {
  try {
    const res = nerdamer(
      `defint(${toNerdamerSyntax(expr)}, ${variable}, ${toNerdamerSyntax(aExpr)}, ${toNerdamerSyntax(bExpr)})`,
    );
    const text = fromNerdamerSyntax(res.text());
    const aNum = evalNumeric(aExpr, createBaseScope(vars));
    const bNum = evalNumeric(bExpr, createBaseScope(vars));
    let numericText: string | undefined;
    if (Number.isFinite(aNum) && Number.isFinite(bNum)) {
      const fn = makeScalarEvaluator(expr, variable, createBaseScope(vars));
      const numVal = simpsonIntegral(fn, aNum, bNum, 300);
      if (Number.isFinite(numVal)) numericText = formatNumber(numVal, 6);
    }
    return {
      outputText: text,
      outputLatex: safeToTex(res),
      numericText,
    };
  } catch {
    // Fallback to numerical Simpson integration
    const aNum = evalNumeric(aExpr, createBaseScope(vars));
    const bNum = evalNumeric(bExpr, createBaseScope(vars));
    if (Number.isFinite(aNum) && Number.isFinite(bNum)) {
      const fn = makeScalarEvaluator(expr, variable, createBaseScope(vars));
      const val = simpsonIntegral(fn, aNum, bNum, 400);
      if (Number.isFinite(val)) {
        const formatted = formatNumber(val, 6);
        return {
          outputText: formatted,
          outputLatex: formatted,
          numericText: formatted,
        };
      }
    }
    return {
      outputText: '',
      outputLatex: '',
      error: '정적분을 계산할 수 없습니다.',
    };
  }
}

export function solveSymbolicEquation(
  eq: string,
  variable = 'x',
  numericOnly = false,
  vars: Record<string, number> = {},
): CASResult {
  const normalized = toNerdamerSyntax(eq);
  if (!numericOnly) {
    try {
      const res = nerdamer(`solve(${normalized}, ${variable})`);
      const text = fromNerdamerSyntax(res.text());
      if (text && !text.includes('solve(')) {
        return {
          outputText: `${variable} = ${text}`,
          outputLatex: `${variable} = ${safeToTex(res)}`,
        };
      }
    } catch {
      // Fall through to numerical root solver
    }
  }

  // Numerical fallback: rewrite lhs = rhs -> lhs - (rhs) = 0
  const parts = normalizeMathText(eq).split('=');
  const diffExpr = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : parts[0];
  const fn = makeScalarEvaluator(diffExpr, variable, createBaseScope(vars));
  const roots = findRootsInRange(fn, -50, 50, 800);
  if (roots.length > 0) {
    const formatted = roots.map((r) => formatNumber(r, 5));
    return {
      outputText: `${variable} ≈ {${formatted.join(', ')}}`,
      outputLatex: `${variable} \\approx \\left\\{ ${formatted.join(',\\; ')} \\right\\}`,
    };
  }
  return {
    outputText: '해 없음 (실근 [-50, 50] 범위)',
    outputLatex: '\\emptyset',
  };
}
