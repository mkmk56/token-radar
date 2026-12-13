// Token Launch Radar v4: evidence-first pre-token valuation.
// Everything derives from the sealed snapshot; validation numbers are
// recomputed on every run with deterministic 5-fold held-out splits.
// Method: 198 true pre-token candidates of 758; ridge logistic peer-odds
// (Newton/IRLS to convergence) trained on the 518 comparable protocols
// (309 with a token, 209 without; versioned redeploys are excluded from
// ranking as duplicates but kept as training peers, wrapped/staked/bridged
// and CEX products excluded from both); conditional value from a size curve
// log10(mcap/TVL) ~ log10(TVL) + shrunk category residual over 92 live
// peers; implied = conditional x odds. The old growth/maturity/chain
// multipliers raised held-out error and were removed.

export interface SnapshotProtocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: SnapshotProtocol[]; watchlist: string[];
}
export const MODEL_VERSION = 'radar-v4-evidence';

export interface FarmEconomics {
  capital_usd: number; gas_usd: number; steps_count: number; hold_days: number;
  hours: number; expected_gross_usd: number; net_usd: number; net_per_hour_usd: number;
}
export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
  token_status: 'pre-token'; age_days: number | null;
  implied_value_usd: number; conditional_value_usd: number; launch_odds: number;
  size_multiple: number; category_residual: number;
  verdict: 'FARM' | 'MARGINAL' | 'WAIT'; farm: FarmEconomics; farm_steps: string[];
  model: { base_tvl: number; size_multiple: number; category_residual: number;
    launch_odds: number; conditional_value_usd: number; age_days: number | null; chains_count: number };
}
export interface LiveRow {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; mcap_usd: number | null; change_7d: number | null; mcap_tvl_ratio: number;
}
export interface CategoryMultipleInfo {
  category: string; live_count: number; median_ratio: number; assigned_multiple: number;
}
export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string;
  watchlist_size: number; board_size: number; live_size: number;
  ledger: { total: number; ranked: number; token_live: number; set_aside: number;
    watchlist_covered: number; watchlist_size: number; selection_rule: string;
    set_aside_reasons: { reason: string; count: number }[] };
  validation: {
    odds: { universe: number; positives: number; negatives: number; auc: number;
      brier: number; folds: number; note: string };
    valuation: { peers: number; median_abs_log10_error: number; within_2x: number;
      baseline_median_abs_log10_error: number; baseline_within_2x: number;
      size_slope: number; note: string };
  };
  weekly_route: { capital_usd: number; total_cost_usd: number; total_hours: number;
    expected_net_per_hour_usd: number;
    legs: { rank: number; slug: string; name: string; capital_usd: number;
      cost_usd: number; hours: number; verdict: string; action: string }[] };
  category_multiples: CategoryMultipleInfo[]; rows: BoardRow[]; live: LiveRow[];
}
export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1]! + s[m]!) / 2 : s[m]!;
}

// ------------------------------------------------------------- selection
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCLUDED = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX']);
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCLUDED.has(p.category))
    return `wrapped/staked/bridged or CEX product (category: ${p.category})`;
  if (VERSIONED.test(p.name)) return 'versioned redeploy of an existing protocol';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped/staked product by name';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange product by name';
  return null;
}
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

// ------------------------------------------------------------- peer odds
// Ridge logistic regression on the comparable universe; label 1 = token
// recorded. A profile-similarity score, NOT a forecast of whether/when a
// token launches. Features: size (log TVL, hinges, TVL percentiles overall
// and within category), age (log/sqrt/capped/bins/missing), 7d change
// (clipped, signed-log, split sign, missing), chain breadth plus shrunk
// per-chain token rates and chain indicators, category token rate and
// category indicators, versioned-redeploy flag, and brand-family peer
// features (token rate / count / any-token among same-first-word listings,
// computed from training rows only, self excluded). All target encodings
// and vocabularies are computed inside each training fold. Trained by
// Newton/IRLS to convergence with ridge lambda=5 (intercept unpenalized);
// an earlier gradient-descent version stopped far from convergence and
// understated held-out AUC by ~0.02.
export function isOddsPeer(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED.has(p.category)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}
function firstWord(name: string): string {
  return name.trim().toLowerCase().split(/[\s\-_/]+/)[0] ?? '';
}
interface OddsContext {
  base: number;
  catRate: Map<string, number>;
  chainRate: Map<string, number>;
  cats: string[];
  chains: string[];
  trainLt: number[];
  catLt: Map<string, number[]>;
  fwN: Map<string, number>;
  fwK: Map<string, number>;
  trainSlugs: Set<string>;
}
function oddsContext(rows: SnapshotProtocol[]): OddsContext {
  const base = rows.filter((p) => !isPreToken(p)).length / rows.length;
  const catN = new Map<string, number>(), catK = new Map<string, number>();
  const chainN = new Map<string, number>(), chainK = new Map<string, number>();
  const fwN = new Map<string, number>(), fwK = new Map<string, number>();
  const catLt = new Map<string, number[]>();
  for (const p of rows) {
    const y = isPreToken(p) ? 0 : 1;
    const c = p.category ?? 'Other';
    catN.set(c, (catN.get(c) ?? 0) + 1); catK.set(c, (catK.get(c) ?? 0) + y);
    const arr = catLt.get(c) ?? []; arr.push(Math.log10(Math.max(p.tvl_usd, 1)) - 7); catLt.set(c, arr);
    for (const ch of p.chains) {
      chainN.set(ch, (chainN.get(ch) ?? 0) + 1); chainK.set(ch, (chainK.get(ch) ?? 0) + y);
    }
    const fw = firstWord(p.name);
    fwN.set(fw, (fwN.get(fw) ?? 0) + 1); fwK.set(fw, (fwK.get(fw) ?? 0) + y);
  }
  const catRate = new Map<string, number>();
  for (const [c, n] of catN) catRate.set(c, ((catK.get(c) ?? 0) + 5 * base) / (n + 5));
  const chainRate = new Map<string, number>();
  for (const [c, n] of chainN) chainRate.set(c, ((chainK.get(c) ?? 0) + 10 * base) / (n + 10));
  const byCountThenName = (m: Map<string, number>, min: number) =>
    [...m.entries()].filter(([, n]) => n >= min)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([c]) => c);
  for (const arr of catLt.values()) arr.sort((a, b) => a - b);
  return {
    base, catRate, chainRate,
    cats: byCountThenName(catN, 15), chains: byCountThenName(chainN, 10),
    trainLt: rows.map((p) => Math.log10(Math.max(p.tvl_usd, 1)) - 7).sort((a, b) => a - b),
    catLt, fwN, fwK, trainSlugs: new Set(rows.map((p) => p.slug)),
  };
}
function percentile(sorted: number[], v: number): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid]! < v) lo = mid + 1; else hi = mid; }
  return sorted.length === 0 ? 0.5 : lo / sorted.length;
}
function oddsFeatures(ctx: OddsContext, p: SnapshotProtocol, asOf: string): number[] {
  const lt = Math.log10(Math.max(p.tvl_usd, 1)) - 7;
  const age = ageDays(asOf, p.listed_at);
  const a = age ?? 1200;
  const la = Math.log1p(a) / 7;
  const ch = p.change_7d;
  const c = ch ?? 0;
  const cat = p.category ?? 'Other';
  const rates = p.chains.length > 0
    ? p.chains.map((name) => ctx.chainRate.get(name) ?? ctx.base) : [ctx.base];
  const cl = ctx.catLt.get(cat) ?? [];
  const selfIn = ctx.trainSlugs.has(p.slug) ? 1 : 0;
  const fw = firstWord(p.name);
  const fn = (ctx.fwN.get(fw) ?? 0) - selfIn;
  const fk = (ctx.fwK.get(fw) ?? 0) - (selfIn === 1 && !isPreToken(p) ? 1 : 0);
  const f = [
    1, lt, lt * lt, Math.max(0, lt + 0.5), Math.max(0, lt - 0.5), Math.max(0, lt - 1.5),
    la, Math.min(a, 1500) / 365, Math.sqrt(a) / 30, age === null ? 1 : 0,
    a < 180 ? 1 : 0, a >= 180 && a < 365 ? 1 : 0, a >= 730 && a < 1460 ? 1 : 0, a >= 1460 ? 1 : 0,
    clamp(c, -30, 60) / 100,
    ch === null ? 0 : Math.sign(c) * Math.log1p(Math.abs(c)) / 3,
    ch === null ? 1 : 0, Math.max(0, Math.min(c, 60)) / 100, Math.max(0, Math.min(-c, 30)) / 100,
    Math.log1p(p.chains.length) / 2, p.chains.length >= 4 ? 1 : 0, p.chains.length === 1 ? 1 : 0,
    (ctx.catRate.get(cat) ?? ctx.base) - 0.5, VERSIONED.test(p.name) ? 1 : 0,
    rates.reduce((s, v) => s + v, 0) / rates.length - 0.5, Math.max(...rates) - 0.5,
    percentile(ctx.trainLt, lt) - 0.5, cl.length > 0 ? percentile(cl, lt) - 0.5 : 0,
  ];
  for (const name of ctx.cats) f.push(cat === name ? 1 : 0);
  for (const name of ctx.chains) f.push(p.chains.includes(name) ? 1 : 0);
  f.push(fn > 0 ? (fk + 3 * ctx.base) / (fn + 3) - 0.5 : 0, Math.log1p(Math.max(fn, 0)) / 2, fk > 0 ? 1 : 0);
  return f;
}
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(M[r]![col]!) > Math.abs(M[pivot]![col]!)) pivot = r;
    if (pivot !== col) { const tmp = M[col]!; M[col] = M[pivot]!; M[pivot] = tmp; }
    const d = M[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const factor = M[r]![col]! / d;
      if (factor === 0) continue;
      for (let k = col; k <= n; k++) M[r]![k]! -= factor * M[col]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r]![n]!;
    for (let k = r + 1; k < n; k++) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}
function trainOdds(rows: SnapshotProtocol[], asOf: string) {
  const ctx = oddsContext(rows);
  const X = rows.map((p) => oddsFeatures(ctx, p, asOf));
  const y = rows.map((p) => (isPreToken(p) ? 0 : 1));
  const dim = X[0]!.length;
  const lambda = 5;
  const w = new Array<number>(dim).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const g = new Array<number>(dim).fill(0);
    const H: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
    for (let i = 0; i < X.length; i++) {
      let z = 0;
      for (let j = 0; j < dim; j++) z += w[j]! * X[i]![j]!;
      const pr = 1 / (1 + Math.exp(-clamp(z, -30, 30)));
      const weight = Math.max(pr * (1 - pr), 1e-9);
      for (let j = 0; j < dim; j++) {
        g[j]! += (pr - y[i]!) * X[i]![j]!;
        if (X[i]![j] !== 0)
          for (let k = j; k < dim; k++) H[j]![k]! += weight * X[i]![j]! * X[i]![k]!;
      }
    }
    for (let j = 0; j < dim; j++) {
      for (let k = 0; k < j; k++) H[j]![k] = H[k]![j]!;
      if (j > 0) { g[j]! += lambda * w[j]!; H[j]![j]! += lambda; }
      H[j]![j]! += 1e-8;
    }
    const step = solveLinear(H, g);
    let maxStep = 0;
    for (let j = 0; j < dim; j++) { w[j]! -= step[j]!; maxStep = Math.max(maxStep, Math.abs(step[j]!)); }
    if (maxStep < 1e-10) break;
  }
  return { w, ctx };
}
function predictOdds(model: ReturnType<typeof trainOdds>, p: SnapshotProtocol, asOf: string): number {
  const x = oddsFeatures(model.ctx, p, asOf);
  let z = 0;
  for (let j = 0; j < model.w.length; j++) z += model.w[j]! * x[j]!;
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}
function aucBrier(pairs: { p: number; y: number }[]) {
  const pos = pairs.filter((d) => d.y === 1).map((d) => d.p);
  const neg = pairs.filter((d) => d.y === 0).map((d) => d.p);
  let score = 0;
  for (const a of pos) for (const b of neg) score += a > b ? 1 : a === b ? 0.5 : 0;
  return { auc: score / (pos.length * neg.length),
    brier: pairs.reduce((s, d) => s + (d.p - d.y) ** 2, 0) / pairs.length };
}
function stratifiedFolds(rows: SnapshotProtocol[], folds: number): SnapshotProtocol[][] {
  const out: SnapshotProtocol[][] = Array.from({ length: folds }, () => []);
  for (const cls of [0, 1]) {
    rows.filter((p) => (isPreToken(p) ? 0 : 1) === cls)
      .sort((a, b) => (a.slug < b.slug ? -1 : 1))
      .forEach((p, i) => out[i % folds]!.push(p));
  }
  return out;
}

// ------------------------------------------------------------- valuation
interface ValuationModel { a: number; b: number; catResidual: Map<string, number> }
function fitValuation(peers: SnapshotProtocol[]): ValuationModel {
  const xs = peers.map((p) => Math.log10(p.tvl_usd) - 8);
  const ys = peers.map((p) => Math.log10(p.mcap_usd! / p.tvl_usd));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i]! - mx) * (ys[i]! - my); den += (xs[i]! - mx) ** 2; }
  const b = den === 0 ? 0 : num / den;
  const a = my - b * mx;
  const residuals = new Map<string, number[]>();
  peers.forEach((p, i) => {
    const c = p.category ?? 'Other';
    const arr = residuals.get(c) ?? [];
    arr.push(ys[i]! - (a + b * xs[i]!));
    residuals.set(c, arr);
  });
  const catResidual = new Map<string, number>();
  for (const [c, arr] of residuals) catResidual.set(c, median(arr) * (arr.length / (arr.length + 5)));
  return { a, b, catResidual };
}
function sizeMultiple(model: ValuationModel, p: SnapshotProtocol) {
  const residual = model.catResidual.get(p.category ?? 'Other') ?? 0;
  const logRatio = model.a + model.b * (Math.log10(Math.max(p.tvl_usd, 1)) - 8) + residual;
  return { multiple: clamp(10 ** logRatio, 0.005, 3), residual };
}
function valuationValidation(peers: SnapshotProtocol[]): RadarData['validation']['valuation'] {
  const sorted = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const errs: number[] = [], baseErrs: number[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const test = sorted.filter((_, i) => i % 5 === fold);
    const train = sorted.filter((_, i) => i % 5 !== fold);
    const model = fitValuation(train);
    const globalMedian = median(train.map((p) => p.mcap_usd! / p.tvl_usd));
    for (const p of test) {
      const actual = p.mcap_usd! / p.tvl_usd;
      errs.push(Math.abs(Math.log10(sizeMultiple(model, p).multiple / actual)));
      const catPeers = train.filter((q) => q.category === p.category).map((q) => q.mcap_usd! / q.tvl_usd);
      const baseline = clamp(catPeers.length >= 3 ? median(catPeers) : globalMedian, 0.02, 2);
      baseErrs.push(Math.abs(Math.log10(baseline / actual)));
    }
  }
  const within = (e: number[]) => e.filter((v) => v < Math.log10(2)).length / e.length;
  return {
    peers: peers.length,
    median_abs_log10_error: round4(median(errs)),
    within_2x: round4(within(errs)),
    baseline_median_abs_log10_error: round4(median(baseErrs)),
    baseline_within_2x: round4(within(baseErrs)),
    size_slope: round4(fitValuation(peers).b),
    note: '5-fold held-out on live peers; baseline is the old flat category-median multiple. Growth/maturity/chain multipliers were tested as extra regressors, raised held-out error, and were removed.',
  };
}

// ------------------------------------------------------------- farm plan
const GAS_BY_CHAIN: Record<string, number> = {
  Ethereum: 12, Bitcoin: 6, Solana: 1, Base: 2, Arbitrum: 2, Optimism: 2,
  Polygon: 1, BSC: 1, Avalanche: 2, Sui: 1, Aptos: 1, Hyperliquid: 2, Tron: 3,
};
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 5000;
  if (p.tvl_usd >= 1_000_000_000) return 2500;
  if (p.tvl_usd >= 100_000_000) return 1000;
  return 500;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 45;
}
function chainOf(p: { chains: string[] }): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}
function actionFor(p: { name: string; category: string | null }, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const cap = `$${capital.toLocaleString()}`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply ${cap} of stablecoins to ${p.name} on ${chain}, borrow a small amount against it, and keep both sides open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm') || c.includes('liquidity'))
    return `Provide ${cap} of liquidity to ${p.name}'s deepest pool on ${chain} and stake the LP receipt if a rewards vault exists.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake ${cap} of native assets through ${p.name} on ${chain} and keep the receipt token in the same wallet.`;
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options'))
    return `Deposit ${cap} of margin into ${p.name} on ${chain} and trade small size regularly, not one large position.`;
  if (c.includes('prediction'))
    return `Fund ${cap} into ${p.name} on ${chain} and take small positions across several unrelated markets.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit ${cap} into a curated vault on ${p.name} (${chain}) and compound rewards back into the vault.`;
  if (c.includes('stable'))
    return `Mint and hold ${cap} of ${p.name}'s stablecoin on ${chain}, parked in its savings module if one exists.`;
  if (c.includes('rwa'))
    return `Deposit ${cap} into ${p.name}'s tokenized asset pool on ${chain} and hold the receipt token.`;
  if (c.includes('insurance'))
    return `Buy ${cap} of coverage on ${p.name} (${chain}) and provide underwriting capital to its risk pool.`;
  if (c.includes('bridge'))
    return `Move ${cap} across ${p.name} on ${chain} in several transfers spread over different weeks.`;
  return `Deposit ${cap} into ${p.name}'s core product on ${chain} and use it the way a regular user would, weekly.`;
}
// Expected gross models a per-wallet allocation, not a pro-rata TVL share:
// airdrop programs pay active wallets far more than capital/TVL, so gross =
// 0.5bp of implied value scaled by sqrt(capital/$1,000) bounded
// to [0.7, 1.6], capped at $2,500 per wallet. Net subtracts gas and 5%/yr opportunity cost on locked
// capital. Hours count active time: 2h setup/research + 30min weekly.
function farmEconomics(p: SnapshotProtocol, implied: number, age: number | null): FarmEconomics {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const gas = Math.round((GAS_BY_CHAIN[chainOf(p)] ?? 3) * (4 + weeks));
  const hours = round4(2 + weeks * 0.5);
  const gross = Math.min(2500, implied * 0.00005 * clamp(Math.sqrt(capital / 1000), 0.7, 1.6));
  const net = gross - gas - capital * 0.05 * (hold / 365);
  return { capital_usd: capital, gas_usd: gas, steps_count: 6, hold_days: hold, hours,
    expected_gross_usd: Math.round(gross), net_usd: Math.round(net),
    net_per_hour_usd: round4(net / hours) };
}
function verdictFor(farm: FarmEconomics): BoardRow['verdict'] {
  if (farm.net_per_hour_usd >= 50) return 'FARM';
  if (farm.net_per_hour_usd >= 20) return 'MARGINAL';
  return 'WAIT';
}
function farmSteps(p: SnapshotProtocol, farm: FarmEconomics, verdict: string): string[] {
  const chain = chainOf(p);
  const steps = [
    `Verdict ${verdict}: expected net $${farm.net_usd.toLocaleString()} for about ${farm.hours} active hours ($${farm.net_per_hour_usd}/h) after $${farm.gas_usd} of gas. Prepare a dedicated wallet on ${chain} and fund it with gas plus $${farm.capital_usd.toLocaleString()}.`,
    actionFor(p, farm.capital_usd, chain),
    `Touch the position weekly for ${Math.ceil(farm.hold_days / 7)} weeks: compound, rebalance or vote, one small transaction each week on ${chain}.`,
    `Hold at least ${farm.hold_days} days so the wallet is present across multiple snapshot epochs; do not withdraw and redeposit to chase a rumored date.`,
    `Claim only through ${p.name}'s official site, checking the domain character by character; ignore claim links sent by DM or in replies.`,
    `Log deposits, transaction hashes and timestamps in a spreadsheet so the position can be unwound and taxed cleanly whatever happens.`,
  ];
  return steps.map((s) => {
    let out = s;
    if (out.length > 600) out = `${out.slice(0, 596)}...`;
    if (out.length < 20) out = `${out} Hold and check the official page.`;
    return out;
  });
}

// ------------------------------------------------------------- assembly
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains,
      tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d,
      mcap_tvl_ratio: round4(p.mcap_usd! / p.tvl_usd) }));
}
function categoryInfo(snapshot: Snapshot): CategoryMultipleInfo[] {
  const byCat = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0 || p.category === 'CEX') continue;
    const c = p.category ?? 'Other';
    const arr = byCat.get(c) ?? [];
    arr.push(p.mcap_usd / p.tvl_usd);
    byCat.set(c, arr);
  }
  const info = [...byCat.entries()].map(([category, ratios]) => ({
    category, live_count: ratios.length, median_ratio: round4(median(ratios)),
    assigned_multiple: round4(clamp(median(ratios), 0.02, 2)),
  }));
  info.sort((a, b) => b.live_count - a.live_count || a.category.localeCompare(b.category));
  return info;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const protocols = snapshot.protocols;
  const tokenLive = protocols.filter((p) => !isPreToken(p));
  const setAside = protocols.filter((p) => isPreToken(p) && exclusionReason(p) !== null);
  const universe = protocols.filter((p) => exclusionReason(p) === null);
  const peers = universe.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  // Odds peers also include versioned redeploys: duplicates for ranking,
  // but valid evidence of which profiles carry a token.
  const oddsUniverse = protocols.filter(isOddsPeer);

  const oddsModel = trainOdds(oddsUniverse, snapshot.as_of);
  const folds = stratifiedFolds(oddsUniverse, 5);
  const heldOut: { p: number; y: number; versioned: boolean }[] = [];
  for (let i = 0; i < folds.length; i++) {
    const foldModel = trainOdds(folds.filter((_, j) => j !== i).flat(), snapshot.as_of);
    for (const p of folds[i]!)
      heldOut.push({ p: predictOdds(foldModel, p, snapshot.as_of),
        y: isPreToken(p) ? 0 : 1, versioned: VERSIONED.test(p.name) });
  }
  const oddsMetrics = aucBrier(heldOut);
  const oddsMetricsCore = aucBrier(heldOut.filter((d) => !d.versioned));
  const valuation = valuationValidation(peers);
  const valModel = fitValuation(peers);

  const scored = protocols.filter(isRankable).map((p) => {
    const odds = predictOdds(oddsModel, p, snapshot.as_of);
    const { multiple, residual } = sizeMultiple(valModel, p);
    const conditional = Math.max(1, Math.round(p.tvl_usd * multiple));
    const implied = Math.max(1, Math.round(conditional * odds));
    const age = ageDays(snapshot.as_of, p.listed_at);
    const farm = farmEconomics(p, implied, age);
    return { p, odds, multiple, residual, conditional, implied, age, farm, verdict: verdictFor(farm) };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category, chains: s.p.chains,
    tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at, gecko_id: s.p.gecko_id, symbol: s.p.symbol,
    token_status: 'pre-token', age_days: s.age, implied_value_usd: s.implied,
    conditional_value_usd: s.conditional, launch_odds: round4(s.odds),
    size_multiple: round4(s.multiple), category_residual: round4(s.residual),
    verdict: s.verdict, farm: s.farm, farm_steps: farmSteps(s.p, s.farm, s.verdict),
    model: { base_tvl: s.p.tvl_usd, size_multiple: round4(s.multiple),
      category_residual: round4(s.residual), launch_odds: round4(s.odds),
      conditional_value_usd: s.conditional, age_days: s.age, chains_count: s.p.chains.length },
  }));

  const legsPool = [...board].filter((r) => r.verdict === 'FARM')
    .sort((a, b) => b.farm.net_per_hour_usd - a.farm.net_per_hour_usd).slice(0, 8);
  const routeCapital = 25_000;
  const weightSum = legsPool.reduce((s, r) => s + Math.max(r.farm.net_per_hour_usd, 1), 0) || 1;
  const legs = legsPool.map((r) => {
    const capital = Math.round((routeCapital * Math.max(r.farm.net_per_hour_usd, 1)) / weightSum / 50) * 50;
    return { rank: r.rank, slug: r.slug, name: r.name, capital_usd: capital,
      cost_usd: r.farm.gas_usd, hours: r.farm.hours, verdict: r.verdict,
      action: actionFor(r, capital, chainOf(r)) };
  });
  const routeHours = legs.reduce((s, l) => s + l.hours, 0);
  const routeNet = legsPool.reduce((s, r) => s + r.farm.net_usd, 0);

  const reasonCounts = new Map<string, number>();
  for (const p of setAside) {
    const reason = exclusionReason(p)!;
    const key = reason.startsWith('wrapped/staked/bridged')
      ? 'wrapped/staked/bridged or CEX category' : reason;
    reasonCounts.set(key, (reasonCounts.get(key) ?? 0) + 1);
  }

  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION, watchlist_size: snapshot.watchlist.length,
    board_size: board.length, live_size: liveRows(snapshot).length,
    ledger: {
      total: protocols.length, ranked: board.length, token_live: tokenLive.length,
      set_aside: setAside.length,
      watchlist_covered: snapshot.watchlist.filter((slug) => board.some((r) => r.slug === slug)).length,
      watchlist_size: snapshot.watchlist.length,
      selection_rule: 'Ranked = no token recorded (mcap, gecko_id and symbol all null), category not Bridge/Canonical Bridge/Liquid Staking/Liquid Restaking/Restaked BTC/CEX, name not versioned and carrying no wrapped/staked/staking word or exchange prefix.',
      set_aside_reasons: [...reasonCounts.entries()]
        .map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    },
    validation: {
      odds: {
        universe: oddsUniverse.length,
        positives: oddsUniverse.filter((p) => !isPreToken(p)).length,
        negatives: oddsUniverse.filter(isPreToken).length,
        auc: round4(oddsMetrics.auc), brier: round4(oddsMetrics.brier), folds: 5,
        note: `Ridge logistic peer-odds (Newton/IRLS, lambda=5) on size, age, 7d change, chains, category and brand-family peer token presence; 5-fold held-out over ${oddsUniverse.length} comparable peers (versioned redeploys kept as training peers, excluded from ranking; wrapped/staked/bridged and CEX products excluded from both), all target encodings computed inside each training fold. On the ${universe.length} non-versioned peers alone the same held-out predictions score AUC ${round4(oddsMetricsCore.auc)}, Brier ${round4(oddsMetricsCore.brier)}. Odds describe how token-like a profile is among comparable peers; they do not predict whether or when a token launches.`,
      },
      valuation,
    },
    weekly_route: {
      capital_usd: routeCapital,
      total_cost_usd: legs.reduce((s, l) => s + l.cost_usd, 0),
      total_hours: round4(routeHours),
      expected_net_per_hour_usd: routeHours > 0 ? round4(routeNet / routeHours) : 0,
      legs,
    },
    category_multiples: categoryInfo(snapshot),
    rows: board,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of))
    throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0)
    throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string'))
    throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v))
      throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' ||
        typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd))
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug, name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols,
    watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0)
    return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++)
    if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++)
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd)
      return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd)
    return 'all rows share the same implied value: a board that ranks nothing by value is not a ranking';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12)
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps)
      if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0)
      return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR_DATA=${JSON.stringify(radar)};\n`;
}
