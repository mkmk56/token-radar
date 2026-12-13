# Build Report: Token Launch Radar v3 (token-radar-01)

## Ledger (758 protocols, exact)
- Ranked: 198 true pre-token candidates (watchlist coverage 40/40)
- Already have a token: 416
- Set aside: 144 (128 wrapped/staked/bridged/CEX category, 11 versioned
  redeploys, 5 wrapped/staked by name)
- 198 + 416 + 144 = 758

## Validation (recomputed every run, deterministic 5-fold held-out)
- Peer odds (logistic, 442 comparable: 244 token / 198 pre-token):
  AUC 0.7764, Brier 0.1932. Category token rate computed inside each
  training fold. Odds are profile similarity, not a launch forecast.
- Valuation size curve (92 live peers, slope -0.606):
  median |log10 error| 0.5542, 32.6% within 2x.
  Old flat category-median baseline: 0.7299, 23.9% within 2x.
  Growth/maturity/chain multipliers tested, raised held-out error, removed.

## Board
- 198 rows sorted by implied value = conditional value x peer odds
- Verdicts: 27 FARM / 32 MARGINAL / 139 WAIT
- Weekly route: $25,000 across the top 8 net-per-hour FARM legs
- Dashboard source: 34,680 bytes, no external URLs
- Dossier: 539,748 bytes; determinism verified (two runs byte-identical)

## Gates
All local gates pass: dashboard files/size/no-network, board rows/ranks/
sorting, watchlist coverage 40/40, farm steps (6 per row, 20-600 chars),
dossier matches buildDossier output. Screenshots must be retaken against
the v3 dashboard before submission (1280x800: board, detail, filtered).
