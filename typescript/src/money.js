/**
 * Formats decimal money to two places, rounding ties away from zero.
 * Returns null for invalid amounts and shows nonzero amounts below a cent as under $0.01.
 * USD uses the dollar sign. Other currencies use their code.
 */
export function twoPlaces(v         , currency = "USD")                {
  const parts = typeof v === "string" && /^(-?)(\d+)(?:\.(\d{1,18}))?$/.exec(v);
  if (!parts) return null;
  const [, sign, wholeDollars, fraction = ""] = parts;
  const unitsPerCent = 10n ** 16n;
  const size = BigInt(wholeDollars + fraction.padEnd(18, "0"));
  const as = (sign        , n        ) => (currency === "USD" ? `${sign}$${n}` : `${sign}${n} ${currency}`);
  if (size > 0n && size < unitsPerCent) return `${sign ? "negative, " : ""}under ${as("", "0.01")}`;
  const cents = (size + unitsPerCent / 2n) / unitsPerCent;
  const whole = String(cents / 100n).replace(/\B(?=(\d{3})+$)/g, ",");
  return as(sign && cents ? "-" : "", `${whole}.${String(cents % 100n).padStart(2, "0")}`);
}
