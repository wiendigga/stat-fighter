# Power and expected size of a group sequential design carried out with another maximum size than
# planned: the boundaries of the planned design, the drift of the actual one. Prints the values used
# in tests/power-at-size.test.mjs. Needs gsDesign.
suppressMessages(library(gsDesign))
at_size <- function(N, d, alpha, power, timing, ...) {
  n_fix <- 4 * (qnorm(1 - alpha) + qnorm(power))^2 / d^2
  g <- gsDesign(k = length(timing), alpha = alpha, beta = 1 - power, timing = timing, n.fix = n_fix, sfu = sfLDOF, ...)
  lower <- if (g$test.type == 1) rep(-20, length(timing)) else g$lower$bound
  # Drift per root participant for two equal groups: d / 2.
  p <- gsProbability(k = length(timing), theta = d / 2, n.I = N * timing, a = lower, b = g$upper$bound)
  cat(N, format(sum(p$upper$prob), digits = 9), format(p$en[1], digits = 9), "\n")
}
at_size(120, 0.5, 0.025, 0.9, c(0.5, 0.75, 1), test.type = 4, sfl = sfHSD, sflpar = -2)
at_size(300, 0.5, 0.025, 0.9, c(0.5, 0.75, 1), test.type = 4, sfl = sfHSD, sflpar = -2)
at_size(90, 0.5, 0.025, 0.9, c(0.5, 0.75, 1), test.type = 1)
