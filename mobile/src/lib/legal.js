// The legal pages are static HTML published from the admin site's legal module
// (admin/lib/legal.js), so the app, the panel and the published pages all carry
// the same Arabic text. They are public: no login needed to read them.
export const LEGAL_BASE = 'https://hasstysupport-cpu.github.io/flash-legal';

export const LEGAL_URLS = {
  privacy: `${LEGAL_BASE}/privacy.html`,
  terms: `${LEGAL_BASE}/terms.html`,
};

// Shown on the ride screen and at the top of the terms. Short on purpose: one
// line the passenger can read without opening anything.
export const DEMO_LINE =
  'فلاش مؤسسة فردية منصة وسيطة بين الراكب والسواق: مش شركة نقل ومش بنمسك فلوس. السعر بيتفقوا عليه بينهم، وبيتدفع كاش.';
