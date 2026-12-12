# Independent numerical references

Run from the project root:

```sh
Rscript tests/reference/generate.R
node --test tests/*.test.mjs
```

The generator uses R's `stats::qt` and noncentral `stats::pt`, independently of the JavaScript implementation. `provenance.txt` records the installed R/stats versions and conventions. No additional R packages are needed. The committed CSV allows ordinary Node tests without R installed.

The 101 two-sample cases cover three effects, two alpha levels, two power targets, four allocation ratios and two alternatives, plus negative one-sided effects, extreme alpha/power, minimum n and rounding half ties. Tests compare exact integer allocation and achieved power at both the selected and preceding admissible allocations, with absolute power tolerance 2e-9. At n=2 there is no allowed predecessor. Cases with targets within numerical tolerance of a threshold should be investigated with an independent reference before expanding precision claims; no domain-wide error bound is asserted.

The existing 27 regression tests remain, covering all four prototype methods. Journey tests additionally check input-mode equivalence, sign and unit conversion, invalid inputs, fixed-N symmetry, and paired/one-sample correspondence. The scientific/input suite passes 132 tests. The full suite now also includes six service-worker tests (138 total); see `../../VERIFICATION.md` for browser and offline evidence. The new grid is for Maverick; ANOVA continues to use the original embedded references.

## Step 4 entry modes

Run `Rscript tests/reference/generate-journey.R` to regenerate `journey-modes.csv`. `journey-provenance.txt` records the independent R/stats versions and conventions. It supplies 32 paired, 32 one-sample and 16 ANOVA group-means cases, including negative differences, tails, alpha/power variation and different group counts/mean patterns. Expected effects are derived in R from natural-unit inputs; allocations and achieved/predecessor powers use R qt/pt or qf/pf.

The full suite now passes 228 tests. ANOVA means use equal weights and the population divisor k; paired SD inputs refer specifically to within-pair differences. These modes normalize to the existing engines. No new numerical approximation was introduced during step 4. Browser/asset/offline verification and its limits are recorded in ../../VERIFICATION.md.

## Association Heights

Run `Rscript tests/reference/generate-association.R` to regenerate `association.csv`. The provenance file records the model conventions and R/stats versions. Its 75 correlation and 180 regression cases cover multiple tails/signs, effect sizes, predictor counts, alpha/power levels and minimum sample sizes. JavaScript power at the selected and preceding integer N is compared directly with independent R calculations within 2e-9.

Correlation follows the explicitly approximate bias-corrected Fisher-z / central-t-cutoff convention described in CRAN pwr.r.test. Overall regression uses p slope df, N−p−1 residual df and N × f² noncentrality, as in pwr.f2.test. The full suite now passes 491 tests. ../../ASSOCIATION.md gives primary sources, scientific scope and entry-mode specifications; ../../VERIFICATION.md records 375 browser checks and offline/direct-file evidence.


## Remaining-continent planning models

`Rscript tests/reference/generate-remaining.R` regenerates `remaining.csv` (645 cases) and `remaining-provenance.txt` using base R stats. The documented approximate rank, arcsine and Schoenfeld models use pnorm/qnorm; chi-square uses qchisq/pchisq; Bonferroni uses qt/pt at family alpha/m, down to 1e-6. Fixtures include integer solution and predecessor power (except minimum admissible counts). Grids include signs/tails, alpha .0001/.05/.2, power .5/.8/.99, chi-square df1/3/20/100, allocation .1/.5/.9, and family1/5/100. Cases exceeding the million-unit total cap are excluded from fixtures and explicitly tested as failures in Node. See CONTINENTS.md and REMAINING-REVIEW.md for formulas and primary references. Matching R verifies the stated models, not empirical accuracy for arbitrary populations.


## Non-inferiority and equivalence

`Rscript tests/reference/generate-equivalence.R` regenerates 422 parallel-group NI/TOST/lognormal TOST cases and provenance. Base R qt/pt evaluates NI; integrate() independently computes the joint conditional-normal interval probability against dchisq for TOST. No JavaScript is used. Selected balanced integer n, achieved power, and predecessor n are verified to2e-9; the direct-variance R integration uses a different integration variable from the JS log-variance implementation. Small-N, large-N, asymmetric bounds, alpha, target, CV, ratios and both NI directions are covered. The published PowerTOST original-scale parallel example agrees (N48,power.815435 rounded); PowerTOST was not installed. Full definitions, sources and scope are in EQUIVALENCE.md / EQUIVALENCE-REVIEW.md.


## Arcade staples: Switch, Anchor, Welch and Parry

`Rscript tests/reference/generate-precision.R` (needs binom) writes `precision-means.csv` (600 cases) and `precision-proportions.csv` (114): the smallest size for a target half width, found by trying every size in turn. Node compares size, half width and the half width one size earlier (`tests/precision.test.mjs`).

`Rscript tests/reference/generate-sequential-at-size.R` (needs gsDesign) prints power and expected size of group sequential designs at sizes other than planned, used in `tests/power-at-size.test.mjs`.

`Rscript tests/reference/generate-arcade.R` regenerates `crossover.csv` (131 cases), `ancova.csv` (147), `welch.csv` (181), `ni-proportions.csv` (322) and `arcade-provenance.txt`, with base R only. Node compares the selected integer size, achieved power and predecessor power within 2e-9 (`tests/arcade.test.mjs`; Welch in `tests/methods/two-sample.test.mjs`).

- **Switch** (2×2 crossover TOST): the same conditional-normal / chi-square integration as the parallel TOST generator, with total N = 2m, df = N − 2 and se = σw√(2/N). It reproduces PowerTOST's documented example (CV 0.30, GMR 0.95: N 40, power 0.815845). PowerTOST itself was not installed.
- **Anchor** (ANCOVA): noncentral t with df = N − 2 − q and the residual SD reduced by √(1 − ρ²). This is the usual approximation; it ignores the variance of the estimated covariate slope. Three R simulations recorded in the provenance file put it about half a percentage point of power above the simulated `lm` power at 20–50 per group.
- **Welch** (Maverick's unequal-variance mode): noncentral t with Satterthwaite df from the planning SDs. With equal SDs and groups it reproduces the pooled result exactly. Power can dip as Group 1 grows, because Group 2 is rounded, so R tries every size in turn; JavaScript instead scans up from the z-test lower bound.
- **Parry** (Farrington–Manning): R finds the restricted maximum-likelihood proportions with `uniroot` on the score equation; JavaScript bisects the same equation. Neither uses the published closed-form cubic. gsDesign was not installed, so there is no package cross-check yet.


## Last wave: Jab, Scatter, Bell and Towel

`Rscript tests/reference/generate-sequential.R` regenerates `vaccine.csv` (46 cases), `negative-binomial.csv` (146), `group-sequential.csv` (54) and `sequential-provenance.txt`. It uses base R, `mvtnorm` (already installed) and `MASS` (shipped with R); nothing was installed. Node checks them in `tests/sequential.test.mjs`.

- **Jab** (vaccine efficacy): exact `qbinom`/`pbinom`. Because exact power is saw-toothed in the number of cases, the answer is the smallest total after which power stays at or above target for the next 100 totals; the plain first crossing is recorded and shown too. Compared exactly (counts) and to 2e-9 (powers).
- **Scatter** (negative binomial): Wald test on the log rate ratio with the variance at the planned rates (Zhu and Lakatos 2014, method 1). Two `glm.nb` simulations in the provenance file agree within about 0.6 percentage points of power. MKpower was not installed for a package cross-check.
- **Bell and Towel** (group sequential): R computes the crossing probabilities with `mvtnorm::pmvnorm` (Miwa algorithm); JavaScript uses recursive numerical integration on a grid (Jennison and Turnbull, chapter 19), so the two are independent methods. Three cases use extreme futility spending, where the drift can be more than three times that of the fixed design. Bounds, inflation factors, stopping probabilities and expected sizes agree within 1e-6, and maximum sizes exactly. The O'Brien–Fleming-type bounds for three equal looks (3.7103, 2.5114, 1.9930) match gsDesign's published values. gsDesign and rpact were not installed.


## Training Room conversions

`Rscript tests/reference/generate-convert.R` regenerates `convert.csv` (54 cases) and `convert-provenance.txt` using base R only: log-normal scale identities, SD recovery from standard errors and t intervals (`qt`), pooled SDs, IQR/1.349, paired-difference SDs, `pnorm(d/√2)`, odds/risk conversions, Weibull and exponential survival (`qweibull`, `pweibull`) and Poisson probabilities (`ppois`). `tests/convert.test.mjs` compares every row with `journey/convert.js` to 1e-9 relative, alongside hand-checked anchors and round trips between input modes.

## R code panels

`npm run check:r` (`scripts/check-rcode.mjs`) runs the verify snippet from `journey/rcode.js` for 94 cases and compares it with the app: *exact* means the same N and power within 1e-4 (pwr, PowerTOST, gsDesign for Parry and Harbor, MKpower `approach = 2` for Scatter, MESS for Welch, base R for Jab); *close* means N within 1, power within 0.01 and boundaries within 1e-3 (gsDesign for Bell and Towel, efficacy and futility bounds); *formula* means a base-R restatement plus a simulation (Anchor, Rook, Echo, and Scatter with a null rate ratio other than 1). Noether's formula is about 3 percentage points conservative for Rook under a normal shift, so his simulation tolerance is 0.04 instead of 0.02. Each analysis snippet is also run on simulated data. `rcode-provenance.txt` records the package versions and the full table. `tests/rcode.test.mjs` checks the snippets' shape without R.
