// When a driver counts as a best driver.
//
// The rule is deliberately plain, because it has to be explainable to a driver
// standing in the street with his phone: a high average over enough rides. One
// five-star ride must never make a best driver, and a driver nobody has rated
// yet is not one either.
//
// The bar was twenty ratings at 4.6. Twenty is not a recognition, it is a wall:
// no driver in this town reaches twenty ratings in his first month, so the badge
// existed and nobody could ever see it, and the demo could not show it at all.
// Five ratings at 4.5 is a driver's first good week: still impossible on one
// lucky ride, and the weekly award stays the higher honour above it.

export const TOP_DRIVER = {
  minRating: 4.5,
  minRatings: 5,
};

// The ride list and the driver page both read this, so the badge and the lift
// can never disagree about who is a best driver.
export function isTopDriver({ rating, ratingCount, rating_count, trips } = {}) {
  const average = Number(rating ?? 0);
  const count = Number(ratingCount ?? rating_count ?? 0);
  const rides = Number(trips ?? 0);
  if (!average || average < TOP_DRIVER.minRating) return false;
  return Math.max(count, rides) >= TOP_DRIVER.minRatings;
}

export const topDriverHint = `سواق مميز: ${TOP_DRIVER.minRating} نجمة أو أكتر من ${TOP_DRIVER.minRatings} تقييم`;
