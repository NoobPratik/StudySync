/**
 * Exact rational (fraction) matrix & arithmetic evaluator used by the AI Tutor's
 * `math_compute` tool so quantized or local models never miscalculate RREF,
 * matrix inverses, determinants, LU decompositions, or products like A * A^-1.
 */

interface Frac {
  n: number;
  d: number;
}

function gcdNum(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0 ? 1 : x;
}

function makeFrac(n: number, d = 1): Frac {
  if (d === 0) throw new Error("Division by zero");
  if (!Number.isFinite(n) || !Number.isFinite(d)) {
    throw new Error("Numeric overflow in exact fraction calculation");
  }
  if (n === 0) return { n: 0, d: 1 };
  const sign = d < 0 ? -1 : 1;
  const g = gcdNum(n, d);
  return { n: (n * sign) / g, d: Math.abs(d) / g };
}

function parseFrac(val: unknown): Frac {
  if (typeof val === "number") {
    if (!Number.isFinite(val)) throw new Error("Non-finite number");
    if (Number.isInteger(val)) return makeFrac(val, 1);
    const str = val.toString();
    if (/e/i.test(str)) {
      const fixed = val.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
      return parseFrac(fixed);
    }
    const [intPart, decPart = ""] = str.split(".");
    const scale = Math.pow(10, decPart.length);
    const neg = intPart.startsWith("-");
    const absInt = Number(intPart.replace(/^-/, "") || "0");
    const fracDigits = Number(decPart || "0");
    const num = absInt * scale + fracDigits;
    return makeFrac(neg ? -num : num, scale);
  }
  if (typeof val === "string") {
    const s = val.trim().replace(/\s+/g, "");
    if (!s) throw new Error("Empty number string");
    if (s.includes("/")) {
      const parts = s.split("/");
      if (parts.length !== 2) throw new Error(`Invalid fraction: ${val}`);
      const a = parseFrac(parts[0]);
      const b = parseFrac(parts[1]);
      return divFrac(a, b);
    }
    if (/^-?\d+(\.\d+)?$/.test(s)) {
      const [intPart, decPart = ""] = s.split(".");
      const scale = Math.pow(10, decPart.length);
      const neg = intPart.startsWith("-");
      const absInt = Number(intPart.replace(/^-/, "") || "0");
      const fracDigits = Number(decPart || "0");
      const num = absInt * scale + fracDigits;
      return makeFrac(neg ? -num : num, scale);
    }
  }
  throw new Error(`Unsupported numeric value: ${String(val)}`);
}

function addFrac(a: Frac, b: Frac): Frac {
  return makeFrac(a.n * b.d + b.n * a.d, a.d * b.d);
}
function subFrac(a: Frac, b: Frac): Frac {
  return makeFrac(a.n * b.d - b.n * a.d, a.d * b.d);
}
function mulFrac(a: Frac, b: Frac): Frac {
  return makeFrac(a.n * b.n, a.d * b.d);
}
function divFrac(a: Frac, b: Frac): Frac {
  if (b.n === 0) throw new Error("Division by zero");
  return makeFrac(a.n * b.d, a.d * b.n);
}

function formatFrac(f: Frac): string {
  if (f.d === 1) return String(f.n);
  return `${f.n}/${f.d}`;
}

function parseMatrix(raw: unknown, label = "matrix"): Frac[][] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${label} must be a non-empty 2D array`);
  }
  const cols = Array.isArray(raw[0]) ? raw[0].length : 0;
  if (cols === 0) throw new Error(`${label} rows cannot be empty`);
  if (raw.length > 10 || cols > 10) {
    throw new Error(`${label} dimensions exceed 10x10 limit`);
  }
  return raw.map((row) => {
    if (!Array.isArray(row) || row.length !== cols) {
      throw new Error(`${label} must be rectangular`);
    }
    return row.map((cell) => parseFrac(cell));
  });
}

function formatMatrix(m: Frac[][]): string[][] {
  return m.map((row) => row.map(formatFrac));
}

function multiplyMatrices(a: Frac[][], b: Frac[][]): Frac[][] {
  const rowsA = a.length;
  const colsA = a[0].length;
  const rowsB = b.length;
  const colsB = b[0].length;
  if (colsA !== rowsB) {
    throw new Error(`Cannot multiply ${rowsA}x${colsA} by ${rowsB}x${colsB}`);
  }
  const out: Frac[][] = Array.from({ length: rowsA }, () =>
    Array.from({ length: colsB }, () => makeFrac(0)),
  );
  for (let i = 0; i < rowsA; i++) {
    for (let j = 0; j < colsB; j++) {
      let sum = makeFrac(0);
      for (let k = 0; k < colsA; k++) {
        sum = addFrac(sum, mulFrac(a[i][k], b[k][j]));
      }
      out[i][j] = sum;
    }
  }
  return out;
}

function computeRref(input: Frac[][]): {
  rref: Frac[][];
  steps: string[];
  pivotCols: number[];
  rank: number;
} {
  const m = input.map((r) => [...r]);
  const rows = m.length;
  const cols = m[0].length;
  const steps: string[] = [];
  const pivotCols: number[] = [];

  let r = 0;
  for (let c = 0; c < cols && r < rows; c++) {
    let piv = -1;
    for (let i = r; i < rows; i++) {
      if (m[i][c].n !== 0) {
        piv = i;
        break;
      }
    }
    if (piv === -1) continue;

    if (piv !== r) {
      [m[r], m[piv]] = [m[piv], m[r]];
      steps.push(`R${r + 1} <-> R${piv + 1}`);
    }

    const pivVal = m[r][c];
    if (pivVal.n !== 1 || pivVal.d !== 1) {
      const inv = divFrac(makeFrac(1), pivVal);
      for (let j = c; j < cols; j++) {
        m[r][j] = mulFrac(m[r][j], inv);
      }
      steps.push(`R${r + 1} -> (${formatFrac(inv)}) * R${r + 1}`);
    }

    for (let i = 0; i < rows; i++) {
      if (i === r || m[i][c].n === 0) continue;
      const factor = m[i][c];
      for (let j = c; j < cols; j++) {
        m[i][j] = subFrac(m[i][j], mulFrac(factor, m[r][j]));
      }
      steps.push(`R${i + 1} -> R${i + 1} - (${formatFrac(factor)}) * R${r + 1}`);
    }

    pivotCols.push(c);
    r++;
  }

  return { rref: m, steps, pivotCols, rank: pivotCols.length };
}

function computeDeterminant(input: Frac[][]): Frac {
  const n = input.length;
  if (n !== input[0].length) {
    throw new Error("Determinant requires a square matrix");
  }
  const m = input.map((r) => [...r]);
  let det = makeFrac(1);

  for (let c = 0; c < n; c++) {
    let piv = -1;
    for (let i = c; i < n; i++) {
      if (m[i][c].n !== 0) {
        piv = i;
        break;
      }
    }
    if (piv === -1) return makeFrac(0);
    if (piv !== c) {
      [m[c], m[piv]] = [m[piv], m[c]];
      det = mulFrac(det, makeFrac(-1));
    }
    const pivVal = m[c][c];
    det = mulFrac(det, pivVal);
    for (let i = c + 1; i < n; i++) {
      if (m[i][c].n === 0) continue;
      const factor = divFrac(m[i][c], pivVal);
      for (let j = c; j < n; j++) {
        m[i][j] = subFrac(m[i][j], mulFrac(factor, m[c][j]));
      }
    }
  }
  return det;
}

function computeInverse(input: Frac[][]): {
  invertible: boolean;
  determinant: string;
  inverse?: string[][];
  steps: string[];
} {
  const n = input.length;
  if (n !== input[0].length) {
    throw new Error("Matrix inverse requires a square matrix");
  }
  const det = computeDeterminant(input);
  if (det.n === 0) {
    return {
      invertible: false,
      determinant: "0",
      steps: ["Determinant is 0, so the matrix is singular and has no inverse."],
    };
  }

  const augmented: Frac[][] = input.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => makeFrac(i === j ? 1 : 0)),
  ]);
  const { rref, steps } = computeRref(augmented);
  const inv = rref.map((row) => row.slice(n));

  return {
    invertible: true,
    determinant: formatFrac(det),
    inverse: formatMatrix(inv),
    steps,
  };
}

function computeLu(input: Frac[][]): {
  L: string[][];
  U: string[][];
} {
  const n = input.length;
  if (n !== input[0].length) {
    throw new Error("LU decomposition requires a square matrix");
  }
  const L: Frac[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => makeFrac(i === j ? 1 : 0)),
  );
  const U: Frac[][] = input.map((r) => [...r]);

  for (let c = 0; c < n; c++) {
    if (U[c][c].n === 0) {
      throw new Error(`Zero pivot encountered at (${c + 1},${c + 1}); row permutation needed`);
    }
    for (let i = c + 1; i < n; i++) {
      const factor = divFrac(U[i][c], U[c][c]);
      L[i][c] = factor;
      for (let j = c; j < n; j++) {
        U[i][j] = subFrac(U[i][j], mulFrac(factor, U[c][j]));
      }
    }
  }
  return { L: formatMatrix(L), U: formatMatrix(U) };
}

function evalFloatTokens(tokens: string[]): number {
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): number {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parseUnary();
      if (op === "/" && right === 0) throw new Error("Division by zero");
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  function parseUnary(): number {
    if (peek() === "-") {
      consume();
      return -parseUnary();
    }
    if (peek() === "+") {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (tok === "(") {
      consume();
      const val = parseExpr();
      if (consume() !== ")") throw new Error("Mismatched parentheses");
      return val;
    }
    if (tok !== undefined && /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(tok)) {
      consume();
      const num = Number(tok);
      if (!Number.isFinite(num)) throw new Error("Numeric overflow in expression");
      return num;
    }
    throw new Error(`Unexpected token '${tok ?? "EOF"}'`);
  }

  const result = parseExpr();
  if (pos !== tokens.length) {
    throw new Error("Trailing characters in expression");
  }
  if (!Number.isFinite(result)) {
    throw new Error("Numeric overflow in expression");
  }
  return result;
}

function evalScalarExpr(expr: string): string {
  const tokens: string[] = [];
  let i = 0;
  let hasScientific = false;
  const s = expr.replace(/\s+/g, "");
  while (i < s.length) {
    const ch = s[i];
    if ("+-*/()".includes(ch)) {
      tokens.push(ch);
      i++;
    } else if (/[\d.]/.test(ch)) {
      let num = "";
      while (i < s.length && /[\d.]/.test(s[i])) {
        num += s[i++];
      }
      if (i < s.length && (s[i] === "e" || s[i] === "E")) {
        hasScientific = true;
        num += s[i++];
        if (i < s.length && (s[i] === "+" || s[i] === "-")) {
          num += s[i++];
        }
        const expStart = i;
        while (i < s.length && /\d/.test(s[i])) {
          num += s[i++];
        }
        if (i === expStart) {
          throw new Error(`Invalid scientific notation '${num}'`);
        }
      }
      tokens.push(num);
    } else {
      throw new Error(`Unsupported character '${ch}' in expression`);
    }
  }

  if (hasScientific) {
    return String(evalFloatTokens(tokens));
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr(): Frac {
    let left = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const op = consume();
      const right = parseTerm();
      left = op === "+" ? addFrac(left, right) : subFrac(left, right);
    }
    return left;
  }

  function parseTerm(): Frac {
    let left = parseUnary();
    while (peek() === "*" || peek() === "/") {
      const op = consume();
      const right = parseUnary();
      left = op === "*" ? mulFrac(left, right) : divFrac(left, right);
    }
    return left;
  }

  function parseUnary(): Frac {
    if (peek() === "-") {
      consume();
      return mulFrac(makeFrac(-1), parseUnary());
    }
    if (peek() === "+") {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): Frac {
    const tok = peek();
    if (tok === "(") {
      consume();
      const val = parseExpr();
      if (consume() !== ")") throw new Error("Mismatched parentheses");
      return val;
    }
    if (tok !== undefined && /^\d+(?:\.\d+)?$/.test(tok)) {
      consume();
      return parseFrac(tok);
    }
    throw new Error(`Unexpected token '${tok ?? "EOF"}'`);
  }

  const result = parseExpr();
  if (pos !== tokens.length) {
    throw new Error("Trailing characters in expression");
  }
  return formatFrac(result);
}

export function executeMathCompute(args: Record<string, unknown>): Record<string, unknown> {
  const op = String(args.operation || "").trim().toLowerCase();

  switch (op) {
    case "inverse": {
      const a = parseMatrix(args.matrixA, "matrixA");
      return computeInverse(a);
    }
    case "rref": {
      const a = parseMatrix(args.matrixA, "matrixA");
      const res = computeRref(a);
      return {
        rref: formatMatrix(res.rref),
        rank: res.rank,
        pivotColumns1Based: res.pivotCols.map((c) => c + 1),
        steps: res.steps,
      };
    }
    case "det":
    case "determinant": {
      const a = parseMatrix(args.matrixA, "matrixA");
      return { determinant: formatFrac(computeDeterminant(a)) };
    }
    case "multiply": {
      const a = parseMatrix(args.matrixA, "matrixA");
      const b = parseMatrix(args.matrixB, "matrixB");
      const prod = multiplyMatrices(a, b);
      const isIdentity =
        prod.length === prod[0].length &&
        prod.every((row, i) =>
          row.every((cell, j) =>
            i === j ? cell.n === 1 && cell.d === 1 : cell.n === 0,
          ),
        );
      return {
        product: formatMatrix(prod),
        isIdentity,
      };
    }
    case "solve": {
      const a = parseMatrix(args.matrixA, "matrixA");
      const b = parseMatrix(args.matrixB, "matrixB");
      if (a.length !== b.length || b[0].length !== 1) {
        throw new Error("For solve, matrixB must be an n x 1 column vector [[b1],[b2],...]");
      }
      const aug = a.map((row, i) => [...row, b[i][0]]);
      const res = computeRref(aug);
      return {
        augmentedRref: formatMatrix(res.rref),
        rankA: res.pivotCols.filter((c) => c < a[0].length).length,
        consistent: !res.pivotCols.includes(a[0].length),
        steps: res.steps,
      };
    }
    case "lu": {
      const a = parseMatrix(args.matrixA, "matrixA");
      return computeLu(a);
    }
    case "eval": {
      const expression = String(args.expression || "").trim();
      if (!expression) throw new Error("expression is required for eval");
      return { value: evalScalarExpr(expression) };
    }
    default:
      throw new Error(
        `Unknown operation "${op}". Use one of: inverse, rref, det, multiply, solve, lu, eval.`,
      );
  }
}
