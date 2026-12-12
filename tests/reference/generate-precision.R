# Sample sizes for a target half width, written independently of the app: every size is tried in turn
# from 2, with R's own t, chi-square and binomial functions. Package binom gives the expected length
# of the Wilson and Clopper-Pearson intervals. Writes precision-means.csv, precision-proportions.csv.
suppressMessages(library(binom))
half_up <- function(x) floor(x + 0.5)
spread <- function(design, n, n2, s1, s2) {
  if (design == "one") c(n - 1, s1 / sqrt(n))
  else if (design == "pooled") c(n + n2 - 2, s1 * sqrt(1 / n + 1 / n2))
  else { a <- s1^2 / n; b <- s2^2 / n2; c((a + b)^2 / (a^2 / (n - 1) + b^2 / (n2 - 1)), sqrt(a + b)) }
}
half_mean <- function(design, n, n2, s1, s2, conf, assurance) {
  x <- spread(design, n, n2, s1, s2); t <- qt((1 - conf) / 2, x[1], lower.tail = FALSE)
  # Expected SD ratio: sqrt(2/df) gamma((df+1)/2) / gamma(df/2)
  if (is.na(assurance)) t * x[2] * sqrt(2 / x[1]) * exp(lgamma((x[1] + 1) / 2) - lgamma(x[1] / 2))
  else t * x[2] * sqrt(qchisq(assurance, x[1]) / x[1])
}
means <- expand.grid(design = c("one", "pooled", "welch"), target = c(0.15, 0.3, 0.5, 1.2, 3), conf = c(0.9, 0.95, 0.99), assurance = c(NA, 0.5, 0.8, 0.95), ratio = c(1, 0.3, 2), sd2 = c(0.5, 2), stringsAsFactors = FALSE)
means <- means[!(means$design == "one" & means$ratio != 1) & !(means$design != "welch" & means$sd2 != 2), ]
rows <- lapply(seq_len(nrow(means)), function(i) { m <- means[i, ]
  n <- 2; second <- function(n) if (m$design == "one") 0 else max(2, half_up(n * m$ratio))
  f <- function(n) half_mean(m$design, n, second(n), 1, m$sd2, m$conf, m$assurance)
  while (f(n) > m$target) n <- n + 1
  data.frame(m, n = n, n2 = second(n), half = f(n), previous = if (n > 2) f(n - 1) else NA) })
write.csv(format(do.call(rbind, rows), digits = 13, trim = TRUE, scientific = FALSE), "tests/reference/precision-means.csv", row.names = FALSE, quote = FALSE)

one <- function(n, p, conf, method) binom.length(p, n, conf.level = conf, method = if (method == "wilson") "wilson" else "exact")$length / 2
newcombe <- function(n, p1, p2, conf) {
  ci <- binom.confint(0:n, n, conf.level = conf, methods = "wilson"); ph <- (0:n) / n
  down <- (ph - ci$lower)^2; up <- (ci$upper - ph)^2
  sum(outer(dbinom(0:n, n, p1), dbinom(0:n, n, p2)) * (sqrt(outer(down, up, "+")) + sqrt(outer(up, down, "+"))) / 2)
}
props <- rbind(
  expand.grid(method = c("wilson", "clopper-pearson"), p1 = c(0.02, 0.1, 0.3, 0.5, 0.9), p2 = NA, target = c(0.05, 0.1, 0.2), conf = c(0.9, 0.95, 0.99), stringsAsFactors = FALSE),
  expand.grid(method = "newcombe", p1 = c(0.05, 0.3, 0.6), p2 = c(0.1, 0.5), target = c(0.1, 0.2), conf = c(0.9, 0.95), stringsAsFactors = FALSE))
rows <- lapply(seq_len(nrow(props)), function(i) { m <- props[i, ]
  f <- function(n) if (m$method == "newcombe") newcombe(n, m$p1, m$p2, m$conf) else one(n, m$p1, m$conf, m$method)
  n <- 2; while (f(n) > m$target) n <- n + 1
  data.frame(m, n = n, half = f(n), previous = if (n > 2) f(n - 1) else NA) })
write.csv(format(do.call(rbind, rows), digits = 13, trim = TRUE, scientific = FALSE), "tests/reference/precision-proportions.csv", row.names = FALSE, quote = FALSE)
cat(nrow(means), nrow(props), R.version.string, "binom", as.character(packageVersion("binom")), "\n")
