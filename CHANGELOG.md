# Changelog

## 1.2.0 (engine 7)

Corrections to the calculations. Opening an older link or hi-score entry recalculates it, so the affected designs below can give a different answer than before.

### Results that can change

- **Maverick, Welch mode.** With Group 2 smaller than Group 1, some designs with large effects were reported larger than necessary. Example: SDs 4 and 4, difference 11, ratio 0.2 gave 18 + 4 and now gives 13 + 3. The pooled test is not affected.
- **Jab.** Near the case limit, a total could be reported before its stability check (the next 100 totals) was complete. Example: VE 0.332 against 0.30 gave 19,999 and now gives 20,061. The limit is now 50,000 cases instead of 20,000.
- **Towel.** With extreme futility spending the reported design could miss its target power. Example: 102 with power 49.6% for a target of 50% is now 116.
- **Bell and Towel.** Designs so small that two looks would fall at the same size after rounding are refused. Interims exactly 5% apart (such as 0.90 and 0.95) are accepted.

### Reports

- A result is shown, saved or shared only after a final check of its numbers and power. The what-if table gives the actual reason when a target has no answer.
- Jab's receipt no longer shows `NaN`.
- An invalid enrolment input is left out of the R code, as it already was in the protocol text.
- R code: Welch works for ratios below one, and `check_looks()` for Bell and Towel works at the final look.
- The R status line and the protocol sentence no longer suggest that your own inputs were checked in R.
- The power curve's text description no longer claims that power rises steadily.

### Development

- `npm run check:r` fails on missing or non-finite R output, also compares futility bounds, and has a `--compare` mode.
- The R reference for Welch tries every size instead of repeating the app's search.
- `npm run check` runs the tests, a golden record of 208 cases, a site build and a check of its files; `-- --browser` adds the browser checks in a headless browser. Pull requests run the same checks.
- The Null's thumbnail, which no screen uses, is no longer stored for offline use.
