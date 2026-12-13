# Build Report: Token Launch Radar v4 (token-radar-01)

## Ledger (758 protocols, exact)
- Ranked: 198 true pre-token candidates (watchlist coverage 40/40)
- Already have a token: 416
- Set aside: 144 (128 wrapped/staked/bridged/CEX category, 11 versioned
  redeploys, 5 wrapped/staked by name)
- 198 + 416 + 144 = 758

## Validation (recomputed every run, deterministic 5-fold held-out)
- Peer odds (ridge logistic, Newton/IRLS lambda=5, 518 comparable:
  309 token / 209 pre-token; versioned redeploys kept as training peers,
  excluded from ranking): AUC 0.8678, Brier 0.1460 deterministic 5-fold
  held-out; 442 non-versioned subset AUC 0.8538, Brier 0.1561. All target
  encodings (category/chain/brand-family rates) computed inside each
  training fold, brand-family features self-excluded. Odds are profile
  similarity, not a launch forecast.
- Valuation size curve (92 live peers, slope -0.606):
  median |log10 error| 0.5542, 32.6% within 2x.
  Old flat category-median baseline: 0.7299, 23.9% within 2x.
  Growth/maturity/chain multipliers tested, raised held-out error, removed.

## Board
- 198 rows sorted by implied value = conditional value x peer odds
- Verdicts: 17 FARM / 26 MARGINAL / 155 WAIT
- Weekly route: $25,000 across the top 8 net-per-hour FARM legs
- Dashboard source: 35,032 bytes, no external URLs
- Dossier: 491,265 bytes; determinism verified (two runs byte-identical)

## Gates
All local gates pass: dashboard files/size/no-network, board rows/ranks/
sorting, watchlist coverage 40/40, farm steps (6 per row, 20-600 chars),
dossier matches buildDossier output. Screenshots must be retaken against
the v4 dashboard before submission (1280x800: board, detail, filtered).
