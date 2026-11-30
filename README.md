# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/stupid-muse/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/stupid-muse/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over a sealed DefiLlama snapshot of 758 protocols. Every pre-token protocol is priced from the snapshot's own evidence, never from a list of names: each of the 128 already-tokenised protocols contributes its market-cap/TVL ratio, ratios are winsorised at the global median, and a category's multiple is the conservative quartile of its peers (blended toward the global quartile when a category has few peers). Gross value is TVL times that multiple; launch odds, built from tokenless age, 7-day TVL growth and chain reach, discount it to the implied value the board ranks on. The board holds 178 protocols: all 40 watchlist names at or above the $50M TVL floor, plus 138 early candidates below it, each with a six-step farm plan carrying explicit capital ranges, gas costs and timeframes. The static dashboard is sortable and filterable, shows the full valuation breakdown per protocol, states the whole model in a panel, and keeps already-tokenised protocols in a separate Live view at the market's own values.

## Run it

```sh
# reads /input/snapshot.json and writes /output; override with --input <file|dir> and --output <dir>
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=dtm9hdtn&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
