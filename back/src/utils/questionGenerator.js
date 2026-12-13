// AOS26: generates unique Abacus competition-grade questions for levels 0..8
// following AOS26/Abacus_Competition_Levels_Guide.pdf.
//
// Global rules enforced for every generated question:
//   - Answer is always non-negative (>= 0).
//   - Running totals in Add/Sub stay non-negative at every row (and 0..9 in Z Level).
//   - Division always produces exact whole-number quotients (no remainder).
//   - Level 6 Block C (2D/3D mixed) is strictly Addition-only (no subtraction).
//   - Level 8 Block C is 6-row Decimal Add/Sub (1-2 decimal places).

import { computeAnswer } from '../controllers/question.controller.js';

/** Fast deterministic PRNG (Mulberry32) so generation is reproducible. */
function makeRng(seed = 20260401) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

/**
 * Exact 100-question paper breakdown for every level (0 = Z Level, 1..8 = Levels 1..8),
 * taken straight from Abacus_Competition_Levels_Guide.pdf.
 * `weight` is the question count in a standard 100-question paper (sums to 100 per level).
 */
export const LEVEL_SPECS = {
  0: [
    {
      id: 'L0_3R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: 'z1d',
      allowSub: true,
      minAns: 0,
      maxAns: 9,
    },
    {
      id: 'L0_4R_1D',
      weight: 80,
      type: 'add_sub',
      rows: 4,
      kind: 'z1d',
      allowSub: true,
      minAns: 0,
      maxAns: 9,
    },
  ],
  1: [
    {
      id: 'L1_3R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '1d',
      allowSub: true,
      minAns: 2,
      maxAns: 25,
    },
    {
      id: 'L1_3R_MIX',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '1d_2d',
      allowSub: true,
      minAns: 10,
      maxAns: 112,
    },
    {
      id: 'L1_4R_MIX',
      weight: 40,
      type: 'add_sub',
      rows: 4,
      kind: '1d_2d',
      allowSub: true,
      minAns: 10,
      maxAns: 98,
    },
    {
      id: 'L1_5R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 5,
      kind: '1d',
      allowSub: true,
      minAns: 10,
      maxAns: 36,
    },
  ],
  2: [
    {
      id: 'L2_3R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '1d',
      allowSub: true,
      minAns: 2,
      maxAns: 17,
    },
    {
      id: 'L2_3R_MIX',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '1d_2d',
      allowSub: true,
      minAns: 16,
      maxAns: 100,
    },
    {
      id: 'L2_4R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 4,
      kind: '1d',
      allowSub: true,
      minAns: 3,
      maxAns: 29,
    },
    {
      id: 'L2_4R_MIX',
      weight: 40,
      type: 'add_sub',
      rows: 4,
      kind: '1d_2d',
      allowSub: true,
      minAns: 15,
      maxAns: 114,
    },
  ],
  3: [
    {
      id: 'L3_4R_1D',
      weight: 40,
      type: 'add_sub',
      rows: 4,
      kind: '1d',
      allowSub: true,
      minAns: 1,
      maxAns: 32,
    },
    {
      id: 'L3_5R_MIX',
      weight: 40,
      type: 'add_sub',
      rows: 5,
      kind: '1d_2d',
      allowSub: true,
      minAns: 12,
      maxAns: 129,
    },
    {
      id: 'L3_3R_2D',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '2d',
      allowSub: true,
      minAns: 41,
      maxAns: 258,
    },
  ],
  4: [
    {
      id: 'L4_5R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 5,
      kind: '1d',
      allowSub: true,
      minAns: 2,
      maxAns: 30,
    },
    {
      id: 'L4_4R_MIX',
      weight: 20,
      type: 'add_sub',
      rows: 4,
      kind: '1d_2d',
      allowSub: true,
      minAns: 31,
      maxAns: 119,
    },
    {
      id: 'L4_3R_2D',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '2d',
      allowSub: true,
      minAns: 33,
      maxAns: 239,
    },
    {
      id: 'L4_MUL',
      weight: 40,
      type: 'multiply',
      kind: '2d_1d',
      minA: 10,
      maxA: 99,
      minB: 2,
      maxB: 9,
      minAns: 28,
      maxAns: 474,
    },
  ],
  5: [
    {
      id: 'L5_5R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 5,
      kind: '1d',
      allowSub: true,
      minAns: 4,
      maxAns: 30,
    },
    {
      id: 'L5_5R_MIX',
      weight: 20,
      type: 'add_sub',
      rows: 5,
      kind: '1d_2d',
      allowSub: true,
      minAns: 13,
      maxAns: 146,
    },
    {
      id: 'L5_3R_2D',
      weight: 20,
      type: 'add_sub',
      rows: 3,
      kind: '2d',
      allowSub: true,
      minAns: 40,
      maxAns: 202,
    },
    {
      id: 'L5_MUL',
      weight: 20,
      type: 'multiply',
      kind: '2d_1d',
      minA: 10,
      maxA: 99,
      minB: 2,
      maxB: 9,
      minAns: 138,
      maxAns: 765,
    },
    {
      id: 'L5_DIV',
      weight: 20,
      type: 'divide',
      minDividend: 10,
      maxDividend: 999,
      minDiv: 2,
      maxDiv: 9,
      minQ: 5,
      maxQ: 89,
    },
  ],
  6: [
    {
      id: 'L6_5R_MIX',
      weight: 20,
      type: 'add_sub',
      rows: 5,
      kind: '1d_2d',
      allowSub: true,
      minAns: 23,
      maxAns: 112,
    },
    {
      id: 'L6_4R_2D',
      weight: 20,
      type: 'add_sub',
      rows: 4,
      kind: '2d',
      allowSub: true,
      minAns: 69,
      maxAns: 256,
    },
    {
      id: 'L6_4R_2D3D_ADD',
      weight: 10,
      type: 'add_sub',
      rows: 4,
      kind: '2d_3d',
      allowSub: false,
      minAns: 530,
      maxAns: 1590,
    },
    {
      id: 'L6_MUL',
      weight: 30,
      type: 'multiply',
      kind: '3d_1d2d',
      minA: 100,
      maxA: 999,
      minB: 2,
      maxB: 99,
      minAns: 615,
      maxAns: 9072,
    },
    {
      id: 'L6_DIV',
      weight: 20,
      type: 'divide',
      minDividend: 2,
      maxDividend: 9999,
      minDiv: 2,
      maxDiv: 9,
      minQ: 2,
      maxQ: 3416,
      stratified: true,
    },
  ],
  7: [
    {
      id: 'L7_8R_1D',
      weight: 20,
      type: 'add_sub',
      rows: 8,
      kind: '1d',
      allowSub: true,
      minAns: 15,
      maxAns: 46,
    },
    {
      id: 'L7_7R_2D',
      weight: 20,
      type: 'add_sub',
      rows: 7,
      kind: '2d',
      allowSub: true,
      minAns: 66,
      maxAns: 389,
    },
    {
      id: 'L7_MUL',
      weight: 30,
      type: 'multiply',
      kind: '3d_2d',
      minA: 100,
      maxA: 999,
      minB: 10,
      maxB: 99,
      minAns: 4104,
      maxAns: 55020,
    },
    {
      id: 'L7_DIV',
      weight: 30,
      type: 'divide',
      minDividend: 100,
      maxDividend: 9999,
      minDiv: 10,
      maxDiv: 99,
      minQ: 25,
      maxQ: 91,
    },
  ],
  8: [
    {
      id: 'L8_8R_MIX',
      weight: 20,
      type: 'add_sub',
      rows: 8,
      kind: '1d_2d',
      allowSub: true,
      minAns: 50,
      maxAns: 210,
    },
    {
      id: 'L8_8R_2D',
      weight: 20,
      type: 'add_sub',
      rows: 8,
      kind: '2d',
      allowSub: true,
      minAns: 54,
      maxAns: 383,
    },
    {
      id: 'L8_6R_DEC',
      weight: 20,
      type: 'add_sub',
      rows: 6,
      kind: 'decimal',
      allowSub: true,
      minAns: 7.27,
      maxAns: 25.95,
    },
    {
      id: 'L8_MUL',
      weight: 20,
      type: 'multiply',
      kind: '2d_2d',
      minA: 10,
      maxA: 99,
      minB: 10,
      maxB: 99,
      minAns: 336,
      maxAns: 6525,
    },
    {
      id: 'L8_DIV',
      weight: 20,
      type: 'divide',
      minDividend: 100,
      maxDividend: 9999,
      minDiv: 10,
      maxDiv: 99,
      minQ: 15,
      maxQ: 87,
    },
  ],
};

/** Split `total` proportionally across `blocks` by weight, summing exactly to `total`. */
export function allocateCounts(blocks, total) {
  const weightSum = blocks.reduce((s, b) => s + b.weight, 0);
  const raw = blocks.map((b, i) => {
    const exact = (b.weight / weightSum) * total;
    return { i, floor: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let rem = total - raw.reduce((s, r) => s + r.floor, 0);
  raw.sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < rem; k++) raw[k].floor += 1;
  raw.sort((a, b) => a.i - b.i);
  return raw.map((r) => r.floor);
}

function generateZLevelRow(rng, rows) {
  const nums = [randInt(rng, 1, 9)];
  let total = nums[0];
  for (let i = 1; i < rows; i++) {
    const valid = [];
    for (let d = -9; d <= 9; d++) {
      if (d !== 0 && total + d >= 0 && total + d <= 9) valid.push(d);
    }
    const negs = valid.filter((d) => d < 0);
    const pos = valid.filter((d) => d > 0);
    // Keep subtraction lively without getting stuck at 0.
    const wantNeg = negs.length > 0 && (pos.length === 0 || (total >= 5 ? rng() < 0.6 : rng() < 0.35));
    const step = pick(rng, wantNeg ? negs : pos);
    nums.push(step);
    total += step;
  }
  return { numbers: nums, answer: total };
}

function pickMagnitude(rng, kind, rowIndex, totalRows, forceHas1D, forceHas2D, forceHas3D) {
  if (kind === '1d') return randInt(rng, 1, 9);
  if (kind === '2d') return randInt(rng, 10, 99);
  if (kind === '1d_2d') {
    if (forceHas1D && rowIndex === totalRows - 1) return randInt(rng, 1, 9);
    if (forceHas2D && rowIndex === totalRows - 1) return randInt(rng, 10, 99);
    return rng() < 0.5 ? randInt(rng, 1, 9) : randInt(rng, 10, 99);
  }
  if (kind === '2d_3d') {
    if (forceHas2D && rowIndex === totalRows - 1) return randInt(rng, 10, 99);
    if (forceHas3D && rowIndex === totalRows - 1) return randInt(rng, 100, 999);
    return rng() < 0.4 ? randInt(rng, 10, 99) : randInt(rng, 100, 699);
  }
  throw new Error(`Unknown kind: ${kind}`);
}

function generateIntegerAddSub(rng, block) {
  const { rows, kind, allowSub, minAns, maxAns } = block;
  const targetMid = (minAns + maxAns) / 2;

  for (let attempt = 0; attempt < 400; attempt++) {
    const nums = [];
    let running = 0;
    let has1D = false;
    let has2D = false;
    let has3D = false;

    for (let i = 0; i < rows; i++) {
      const need1D = kind === '1d_2d' && !has1D && i === rows - 1;
      const need2D = (kind === '1d_2d' || kind === '2d_3d') && !has2D && i === rows - 1;
      const need3D = kind === '2d_3d' && !has3D && i === rows - 1;
      // If we need both in last row, shouldn't happen since rows >= 3; ensure diversity earlier too.
      let mag = pickMagnitude(rng, kind, i, rows, need1D, need2D, need3D);
      if (kind === '1d_2d' && i === rows - 2 && !has1D && !has2D) {
        mag = rng() < 0.5 ? randInt(rng, 1, 9) : randInt(rng, 10, 99);
      }

      let sign = 1;
      if (i > 0 && allowSub) {
        const minPossible = mag;
        if (running >= minPossible) {
          // Adaptive subtraction probability: steer gently toward target range while keeping variety.
          const negChance = running > targetMid ? 0.48 : 0.28;
          if (rng() < negChance) sign = -1;
        }
      }

      const val = sign * mag;
      if (running + val < 0) {
        // Fallback to addition on this row so running total never goes negative.
        nums.push(mag);
        running += mag;
      } else {
        nums.push(val);
        running += val;
      }
      if (mag < 10) has1D = true;
      else if (mag < 100) has2D = true;
      else has3D = true;
    }

    if (kind === '1d_2d' && (!has1D || !has2D)) continue;
    if (kind === '2d_3d' && (!has2D || !has3D)) continue;
    if (running < minAns || running > maxAns) continue;
    return { numbers: nums, answer: running };
  }
  throw new Error(`Failed to generate Add/Sub for ${block.id}`);
}

function generateDecimalAddSub(rng, block) {
  const minCents = Math.round(block.minAns * 100);
  const maxCents = Math.round(block.maxAns * 100);
  const targetMid = (minCents + maxCents) / 2;

  for (let attempt = 0; attempt < 500; attempt++) {
    const centsList = [];
    let running = 0;
    let oneDecCount = 0;
    let twoDecCount = 0;

    for (let i = 0; i < block.rows; i++) {
      // Mix of 1-decimal (e.g. 2.4 -> 240 cents) and 2-decimal (e.g. 3.75 -> 375 cents) numbers.
      const useOneDec = i < 2 ? i === 0 : rng() < 0.35;
      let mag;
      if (useOneDec) {
        const tenths = randInt(rng, 1, 9);
        const whole = randInt(rng, 0, 8);
        mag = whole * 100 + tenths * 10;
        oneDecCount++;
      } else {
        const whole = randInt(rng, 0, 8);
        let hundredths = randInt(rng, 1, 99);
        if (hundredths % 10 === 0) hundredths = ((hundredths + randInt(rng, 1, 8)) % 99) + 1;
        mag = whole * 100 + hundredths;
        twoDecCount++;
      }

      let sign = 1;
      if (i > 0 && running >= mag) {
        const negChance = running > targetMid ? 0.45 : 0.25;
        if (rng() < negChance) sign = -1;
      }
      const val = sign * mag;
      centsList.push(val);
      running += val;
    }

    if (oneDecCount === 0 || twoDecCount === 0) continue;
    if (running < minCents || running > maxCents) continue;
    const numbers = centsList.map((c) => c / 100);
    return { numbers, answer: running / 100 };
  }
  throw new Error(`Failed to generate Decimal Add/Sub for ${block.id}`);
}

function generateMultiply(rng, block) {
  for (let attempt = 0; attempt < 500; attempt++) {
    let a;
    let b;
    if (block.kind === '3d_1d2d') {
      // Half 3D x 1D, half 3D x 2D. Pick 2D multiplier first so multipliers 10..90 are well-distributed.
      const twoDigit = rng() < 0.5;
      if (twoDigit) {
        b = randInt(rng, 10, Math.floor(block.maxAns / 100));
        a = randInt(rng, 100, Math.min(999, Math.floor(block.maxAns / b)));
      } else {
        a = randInt(rng, 100, 999);
        b = randInt(rng, 2, 9);
      }
    } else {
      a = randInt(rng, block.minA, block.maxA);
      b = randInt(rng, block.minB, block.maxB);
    }
    if (!Number.isInteger(b) || b < block.minB || b > block.maxB) continue;
    const ans = a * b;
    if (ans < block.minAns || ans > block.maxAns) continue;
    return { numbers: [a, b], answer: ans };
  }
  throw new Error(`Failed to generate Multiply for ${block.id}`);
}

function generateDivide(rng, block) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const divisor = randInt(rng, block.minDiv, block.maxDiv);
    let qMin = Math.max(block.minQ, Math.ceil(block.minDividend / divisor));
    let qMax = Math.min(block.maxQ, Math.floor(block.maxDividend / divisor));
    if (qMin > qMax) continue;

    let q;
    if (block.stratified) {
      // Level 6 has 1D..4D dividends; sample across quotient digit buckets so smaller dividends appear too.
      const buckets = [
        [qMin, Math.min(9, qMax)],
        [Math.max(10, qMin), Math.min(99, qMax)],
        [Math.max(100, qMin), Math.min(999, qMax)],
        [Math.max(1000, qMin), qMax],
      ].filter(([lo, hi]) => lo <= hi);
      const [lo, hi] = pick(rng, buckets);
      q = randInt(rng, lo, hi);
    } else {
      q = randInt(rng, qMin, qMax);
    }
    const dividend = divisor * q;
    if (dividend < block.minDividend || dividend > block.maxDividend) continue;
    return { numbers: [dividend, divisor], answer: q };
  }
  throw new Error(`Failed to generate Divide for ${block.id}`);
}

function generateOne(rng, block) {
  if (block.type === 'add_sub') {
    if (block.kind === 'z1d') return generateZLevelRow(rng, block.rows);
    if (block.kind === 'decimal') return generateDecimalAddSub(rng, block);
    return generateIntegerAddSub(rng, block);
  }
  if (block.type === 'multiply') return generateMultiply(rng, block);
  return generateDivide(rng, block);
}

function keyOf(level, type, numbers) {
  return `${level}:${type}:${numbers.join(',')}`;
}

/**
 * Generates `perLevel` unique questions for a single level (0..8), matching the
 * exact distribution and constraints in Abacus_Competition_Levels_Guide.pdf.
 */
export function generateLevelQuestions(
  level,
  perLevel = 1000,
  { seed = 20260401 + level * 997, existingKeys = new Set() } = {},
) {
  const blocks = LEVEL_SPECS[level];
  if (!blocks) throw new Error(`Unsupported level: ${level}`);
  const rng = makeRng(seed);
  const counts = allocateCounts(blocks, perLevel);
  const seen = new Set(existingKeys);
  const out = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const target = counts[i];
    let produced = 0;
    let guard = 0;
    while (produced < target) {
      if (++guard > target * 200) {
        throw new Error(`Exhausted unique combinations for ${block.id} (${produced}/${target})`);
      }
      const q = generateOne(rng, block);
      const right = computeAnswer(block.type, q.numbers);
      if (Math.abs(q.answer - right) > 1e-6) {
        throw new Error(`Answer check mismatch in ${block.id}: ${q.numbers} -> ${q.answer} vs ${right}`);
      }
      const k = keyOf(level, block.type, q.numbers);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ level, type: block.type, numbers: q.numbers, answer: right, blockId: block.id });
      produced++;
    }
  }
  return out;
}

/** Generates `perLevel` questions for every level 0..8 (default 1000 * 9 = 9000). */
export function generateAllLevels(perLevel = 1000) {
  const all = [];
  for (let level = 0; level <= 8; level++) {
    all.push(...generateLevelQuestions(level, perLevel));
  }
  return all;
}
