# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/fffffkot-alt/token-radar-01-entry/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/fffffkot-alt/token-radar-01-entry/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: every protocol that records no token, ranked by what a
token would be worth if it issued one today — priced off the tokens of similar
protocols that already trade — with a concrete farm plan for each one.

## The model

Implied value = TVL × comparable ratio × growth × seasoning × breadth.

- **Comparable ratio**: the median market-cap / TVL of live-token protocols
  in the same category, shrunk toward the market-wide median (shrinkage
  k = 10) and capped to 0.02–0.50, so a category with one live protocol
  cannot set the price alone.
- **Growth**: the 7-day TVL change, clamped to −50…+100% and weighted 0.40.
- **Seasoning**: rises with how long the protocol has run with no token,
  0.75 for a new listing to 1.00 after three years.
- **Breadth**: +4% per extra chain, up to ten.

No protocol name is special-cased. The board covers the snapshot's whole
40-protocol watchlist (protocols at or above $50M TVL that record no token)
plus every other rankable pre-token protocol below the floor — 198 rows in
all. Exchanges, bridges, staking wrappers and versioned pools are left out:
they are products of tokens that already trade, not launches to find.
Protocols whose token already trades are shown apart, in the "Already trades"
view, and never ranked.

A protocol is always said to *record no token*, never to have none: the
snapshot is a record, not proof. Implied value is this entry's own claim,
not a prediction that a token comes, or when.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22+, standard library only. No network, no clock, no unseeded
randomness: two runs over the same snapshot write identical bytes.

`main.ts` reads the sealed snapshot, writes `board.json` (the ranked board),
`data.js` (the dashboard's data), copies `dashboard/` and `screenshots/`,
and writes `dossier.json` with the vendored `vendor/makefun-board.ts`.

## The dashboard

`dashboard/` is a static page with no network: a sortable, filterable board
(search, category, chain, watchlist-only), a detail view for every protocol
(model breakdown + farm plan), and the already-trades view. The hash links
a view: `#detail-<slug>`, `#cat-<Category>`, `#live`.
