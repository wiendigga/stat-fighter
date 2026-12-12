# Changelog

## 1.5.0 (engine 7)

- **Size for a precision.** Maverick, Mirror, Iwan and Pip answer a third question: which size makes the confidence interval narrow enough? You enter the half width (the estimate ± this much) and the assumed SD or proportions. There is no effect size, test or power in it.
- Means, paired means and differences between two means (common SD, or two SDs with Welch): the half width is reached with a stated probability, 80% by default, or on average. Planned on average, about half of such studies get a wider interval.
- Proportions: expected half width of the Wilson interval, or of Clopper–Pearson. Differences between two proportions: Newcombe's hybrid score interval.
- Protocol text, R code, links and *Several values* work for the new question.
- With Welch and only 4 to 6 participants per group, the stated probability is 1 to 3 percentage points too high.

## 1.4.0 (engine 7)

- **Several values.** Below every result, *Several values* repeats the calculation for up to 12 values of one input, or a grid with up to 5 values of a second one: effect size, SD, power, alpha, allocation, group sizes and so on. It works for both questions and shows a table and a plot.
- Each value is a calculation of its own. One that cannot work is marked with its reason and leaves the others alone. Everything that is not varied stays as entered, so varying an SD keeps the difference in means.
- *Copy as CSV* gives one line per combination with all its inputs, for a spreadsheet or R.
- The comparison is not part of shared links and is not stored.

## 1.3.0 (engine 7)

- **Power at your size.** Every fighter now answers a second question: which power does the size you can reach give? Choose it under *What do you want to find?* in the arena. Switching from a result starts with the size just found. Result, power curve, receipt, protocol text, R code and links all follow the question. Sample sizes are calculated as before.
- Maverick, Anchor, Parry and Scatter take any two group sizes; the other fighters take one size per group, a total, or a number of pairs, events or cases.
- Bell and Towel keep the boundaries of the planned design. Stopping probabilities and the expected size are those at the size you enter. Towel also asks which power the design was planned for, because its futility boundaries depend on it.
- Earlier copies of the app refuse links to the new question instead of answering the wrong one.
- Sizes that were typed in do not count for the hi-score.

## 1.2.0 (engine 7)

Corrections to the calculations. Opening an older link or hi-score entry recalculates it, so the affected designs below can give a different answer than before.

### Results that can change

- **Maverick, Welch mode.** With Group 2 smaller than Group 1, some designs with large effects were reported larger than necessary. Example: SDs 4 and 4, difference 11, ratio 0.2 gave 18 + 4 and now gives 13 + 3. The pooled test is not affected.
- **Jab.** Near the case limit, a total could be reported before its stability check (the next 100 totals) was complete. Example: VE 0.332 against 0.30 gave 19,999 and now gives 20,061. The limit is now 50,000 cases instead of 20,000.
- **Towel.** With extreme futility spending the reported design could miss its target power. Example: 102 with power 49.6% for a target of 50% is now 116.
- **Bell and Towel.** Designs so small that two looks would fall at the same size after rounding are refused. Interims exactly 5% apart (such as 0.90 and 0.95) are accepted.

- **Bell and Towel, dropout allowance.** In effect-size mode the enrolment is rounded up per group, so both groups stay equal. Example: 182 with 10% dropout was 203 and is now 204 (102 + 102). The planned size is unchanged.

### Links

- Links carry only the inputs that count in the chosen mode, so they are shorter and no longer include values typed in other modes. All earlier links still open with the same inputs.

### Reports

- A result is shown, saved or shared only after a final check of its numbers and power. The what-if table gives the actual reason when a target has no answer.
- Jab's receipt no longer shows `NaN`.
- An invalid enrolment input is left out of the R code, as it already was in the protocol text.
- R code: Welch works for ratios below one, and `check_looks()` for Bell and Towel works at the final look.
- The R status line and the protocol sentence no longer suggest that your own inputs were checked in R.
- Corner advice about very small samples names what is counted and no longer speaks of groups for designs without groups.
- The power curve's text description no longer claims that power rises steadily.

### Development

- `src/application/` holds the single path from inputs to a checked result, the enrolment arithmetic and the link format, independent of the interface. A method states which questions it can answer; a design need not have power.
- `session.js` and `reports.js` hold the drafts, results and reports that used to be part of the page code. The arena shows only the reports that fit a result.
- The two-sample t-test has its own folder, `src/methods/two-sample/`, as the model for new methods: see `docs/adding-a-method.md`. Incomplete and duplicate methods are refused.
- Protocol text and R code read numbers by name, so labels can change freely.
- `npm run check:r` fails on missing or non-finite R output, also compares futility bounds, and has a `--compare` mode.
- The R reference for Welch tries every size instead of repeating the app's search.
- `npm run check` runs the tests, a golden record of 208 cases, a site build and a check of its files; `-- --browser` adds the browser checks in a headless browser. Pull requests run the same checks.
- The Null's thumbnail, which no screen uses, is no longer stored for offline use.
