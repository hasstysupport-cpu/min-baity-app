// Promotions are off for the rides-only app. The file stays so nothing that
// still imports it breaks, but it returns no rows.
export function getPromos() {
  return [];
}

export const PROMOS = [];
