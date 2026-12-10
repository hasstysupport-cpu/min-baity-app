// Where a banner points. The admin panel stores either a named screen path, a
// provider id or a category id; this turns any of them into a route the app can
// push. One place, so a new target type only needs a line here.

export function promoRoute(promo) {
  if (!promo) return null;

  if (promo.target_type === 'provider' && promo.target_id) {
    return `/provider/${promo.target_id}`;
  }

  if (promo.target_type === 'category' && promo.target_id) {
    return `/search?category=${promo.target_id}`;
  }

  return promo.target_path || null;
}

// The carousel and the offers list both want a plain shape; the database row
// uses snake_case and may have no image, which falls back to the flat design.
export function toBanner(promo) {
  return {
    id: promo.id,
    kicker: promo.kicker || '',
    title: promo.title,
    subtitle: promo.subtitle || '',
    icon: promo.icon || 'pricetag-outline',
    bg: promo.bg_color || '#0F766E',
    image_url: promo.image_url || null,
    href: promoRoute(promo),
  };
}
