# Adding a method

A method is a folder in `src/methods/`. It contains the calculation, the form fields and the wording of its reports, and it can be tested without the rest of the app. [`src/methods/two-sample/`](../src/methods/two-sample/) is the model to copy. Most other methods still live together in `journey/methods.js`, `journey/protocol.js`, `journey/rcode.js` and `stats.js`, and will move over time.

| File | Contents |
| --- | --- |
| `method.js` | Name, fields, input modes, validation, and which questions the method answers |
| a file for the calculation, here `welch.js` | Power at a given size, and the smallest size |
| `protocol.js` | Protocol sentences |
| `rcode.js` | R code that checks the result with an independent package, and the matching analysis |

Functions that several methods need are in `src/engine/`: `planning.js` (limits, error codes, size searches), `distributions.js` (normal and t) and `t-test.js`. A method may use these and its own files, never another method's folder.

## 1. The calculation

- Plain numbers in, plain numbers out. No text input, no page, no formatting.
- Write the power at a fixed size first. The size search calls it, and so does the power curve.
- `firstSampleSize` uses bisection. It is only correct when power never falls as the size grows. Check this for your method including its rounding rule; if it fails, search as `welch.js` does.
- Return `n`, `total`, the achieved value (`power`), and `n2` for a second group.
- Fail with `planningError(code, message)`. Codes: `unattainable`, `incomplete-check`, `infeasible`, `numerical`.

## 2. The method

`method.js` describes the method as one object. When the app registers it, gaps are refused and all of them are listed, for example a field without a default.

| Part | Meaning |
| --- | --- |
| `id`, `version`, `name`, `unit`, `totalLabel` | The `id` and the field ids appear in shared links and must never change. Raise `version` when results change. |
| `kind` | What a size counts: `participants` (default), `pairs`, `events`, `cases` or `units` |
| `modes` | The ways to enter the assumptions, each with its field ids |
| `fields`, `defaults` | Label, hint and limits for each field; defaults are text, as typed |
| `designFields`, `tuningFields` | Fields shown in every mode, above and below the mode. `tuningFields` is `alpha` and `power` unless you say otherwise. |
| `design(raw)`, `effect(raw, design)` | Read and check what was typed. Use `number`, `positive` and `fail` from the registry's `inputs`, so errors name their field. |
| `solve(stats, p)`, `powerAt(stats, p, n)` | Call your calculation |
| `sizes` | The size inputs for "which power at this size?", for example `twoSizes()` for two free groups. The registry derives that question from `powerAt`. |
| `tied(raw)` | Optional: inputs that cannot vary alone, such as probabilities that must sum to one. *Several values* leaves them out. |
| `allocations(r, p)` | Label and size of each group |
| `assumptions`, `allocationRule`, `help` | Text for the user |
| `protocol`, `rcode` | The two report functions |

`solve` answers "which size for this power?", and `sizes` adds "which power at this size?". When the size is given, the parameters hold it as `p.n` (and `p.n2`) and have no `p.power`. `sizeQuestion(raw)` names further inputs that still matter, such as the ratio for vaccine cases, and `atSize()` replaces `powerAt` where a result needs more than the power. For another question, describe it under `objectives`:

```js
objectives: {
  'size-for-precision': {
    inputs: raw => ['sd', 'confidence', 'width'],   // the fields that count
    tuningFields: ['confidence', 'width'],          // the ones shown as the target
    normalize: raw => ({ … }),                      // checked numbers, or an error naming a field
    solve: (stats, p) => ({ n, total, width }),
    criterion: (p, r) => ({ achieved: r.width, target: p.width }),
  },
},
```

A question may also bring its own `modes`, `texts` (name, notice, assumptions and so on), `derive`, `tables`, `receipt`, `protocol` and `rcode`. Without them it uses those of the method. For a confidence interval of means or proportions, reuse `src/methods/precision.js`, as `two-sample/method.js` does.

The questions themselves are listed in `src/application/calculate.js`. Shared code checks the achieved value against the target, and the arena shows only the reports that fit. [`tests/fixtures/mean-precision.js`](../tests/fixtures/mean-precision.js) is a complete small method without power.

The arena shows a choice as soon as a method answers more than one question. Protocol text and R code are shown when the question or the method has a template.

## 3. Reports

`protocol(raw, p, r, words)` returns a list of sentences. `words` has the shared phrases from `journey/protocol.js`. Leave what the app cannot know in `[brackets]`.

`rcode(raw, p, r, tools)` returns `packages`, `check`, `note`, `verify`, `analysis` and `simulate`. `verify` must set `sf_n` and `sf_power`. `check` is `exact`, `close` or `formula`, depending on how independent the R check is. Wrap code that searches for a size in `forSize(p, r, …)`, and use `target(p)` and `search(p)`, so it is left out when the size is given. Only insert numbers and fixed words into R code, never typed text.

## 4. Connect it

1. `index.html`: load the files, calculation first and `method.js` last, before `journey/methods.js`.
2. `journey/methods.js`: one `register(…)` line.
3. `sw.js`: add the files to the offline list and raise `version`.

`npm run check` fails if `index.html` and `sw.js` disagree.

A method needs no fighter: without one it can be used in code and tests and stays out of every menu. To show it in the arcade, add a fighter and a place in a district in `journey/content.js`.

## 5. Show that it is right

- Put tests in `tests/methods/<id>.test.mjs`. Load only your own folder, as the two-sample tests do.
- Compare sizes and power with values from an independent source, normally R, stored in `tests/reference/` with the script that made them. Include the size just below the answer: it must miss the target.
- Add special cases to `scripts/check-rcode.mjs` and run `npm run check:r`.
- Run `npm run golden -- --update` to record the new method. Existing entries must not change.
- Run `npm run check -- --browser`.
