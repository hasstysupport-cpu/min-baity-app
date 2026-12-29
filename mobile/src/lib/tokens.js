// GENERATED from design/tokens.json by design/build-tokens.mjs. Do not edit by hand.

export const COLORS = {
  "background": "#000000",
  "surface": "#101012",
  "surfaceRaised": "#1A1A1E",
  "surfaceSunken": "#08080A",
  "border": "#26262C",
  "borderStrong": "#3A3A44",
  "text": "#F7F7F8",
  "textMuted": "#A3A3AB",
  "textFaint": "#6E6E78",
  "primary": "#B0131A",
  "primaryPressed": "#8E0F15",
  "primarySoft": "#2A1214",
  "onPrimary": "#FFFFFF",
  "accent": "#FDBD03",
  "accentPressed": "#D9A003",
  "accentSoft": "#2C2410",
  "onAccent": "#0A0A0B",
  "success": "#3DD68C",
  "successSoft": "#12291E",
  "warning": "#FDBD03",
  "warningSoft": "#2C2410",
  "danger": "#FF6B6B",
  "dangerSoft": "#33161A",
  "overlay": "rgba(0,0,0,0.62)",
  "overlaySoft": "rgba(0,0,0,0.42)",
  "scrim": "rgba(22,22,26,0.94)",
  "scrimStrong": "rgba(22,22,26,0.98)",
  "mapCanvas": "#F6F6F4",
  "successBorder": "rgba(61,214,140,0.45)",
  "warningBorder": "rgba(253,189,3,0.45)",
  "dangerBorder": "rgba(255,107,107,0.45)",
  "glow": "rgba(176,19,26,0.28)"
};

// His choice: IBM Plex Sans Arabic, one family across every weight so the
// Arabic and the digits on a screen come from the same hand.
export const FONTS = {
  "regular": "IBMPlexSansArabic-Regular",
  "medium": "IBMPlexSansArabic-Medium",
  "semi": "IBMPlexSansArabic-SemiBold",
  "bold": "IBMPlexSansArabic-Bold",
  "extra": "IBMPlexSansArabic-Bold"
};

export const TYPE = {
  display: { fontFamily: FONTS["bold"], fontSize: 28, lineHeight: 40, letterSpacing: 0 },
  title: { fontFamily: FONTS["bold"], fontSize: 22, lineHeight: 32, letterSpacing: 0 },
  heading: { fontFamily: FONTS["semi"], fontSize: 18, lineHeight: 28, letterSpacing: 0 },
  subheading: { fontFamily: FONTS["semi"], fontSize: 16, lineHeight: 26, letterSpacing: 0 },
  body: { fontFamily: FONTS["regular"], fontSize: 15, lineHeight: 24, letterSpacing: 0 },
  bodyStrong: { fontFamily: FONTS["semi"], fontSize: 15, lineHeight: 24, letterSpacing: 0 },
  meta: { fontFamily: FONTS["regular"], fontSize: 13, lineHeight: 20, letterSpacing: 0 },
  caption: { fontFamily: FONTS["regular"], fontSize: 11, lineHeight: 18, letterSpacing: 0 },
  button: { fontFamily: FONTS["bold"], fontSize: 15, lineHeight: 22, letterSpacing: 0 },
  tab: { fontFamily: FONTS["medium"], fontSize: 10, lineHeight: 14, letterSpacing: 0 },
  micro: { fontFamily: FONTS["medium"], fontSize: 11, lineHeight: 16, letterSpacing: 0 },
  price: { fontFamily: FONTS["bold"], fontSize: 20, lineHeight: 30, letterSpacing: 0 },
};

export const SPACE = {
  "xs": 4,
  "sm": 8,
  "md": 12,
  "lg": 16,
  "xl": 24,
  "xxl": 32
};

export const RADIUS = {
  "xs": 6,
  "sm": 10,
  "md": 14,
  "lg": 20,
  "xl": 28,
  "pill": 999
};

export const ELEVATION = {
  "e0": {
    "shadowColor": "#000000",
    "shadowOpacity": 0,
    "shadowRadius": 0,
    "shadowOffset": {
      "width": 0,
      "height": 0
    },
    "elevation": 0
  },
  "e1": {
    "shadowColor": "#000000",
    "shadowOpacity": 0.35,
    "shadowRadius": 8,
    "shadowOffset": {
      "width": 0,
      "height": 2
    },
    "elevation": 2
  },
  "e2": {
    "shadowColor": "#000000",
    "shadowOpacity": 0.45,
    "shadowRadius": 16,
    "shadowOffset": {
      "width": 0,
      "height": 6
    },
    "elevation": 6
  },
  "e3": {
    "shadowColor": "#000000",
    "shadowOpacity": 0.55,
    "shadowRadius": 28,
    "shadowOffset": {
      "width": 0,
      "height": 12
    },
    "elevation": 12
  }
};

export const ICON = {
  "xs": 12,
  "sm": 16,
  "md": 20,
  "lg": 24,
  "xl": 32
};

export const BUTTON = {
  "sm": {
    "height": 40,
    "radius": 10,
    "paddingX": 14
  },
  "md": {
    "height": 48,
    "radius": 12,
    "paddingX": 18
  },
  "lg": {
    "height": 52,
    "radius": 12,
    "paddingX": 20
  }
};

// The names the screens were written against, kept so a rename here never
// needs a sweep through every file.
export const ALIASES = {
  bg: COLORS.background,
  card: COLORS.surface,
  raised: COLORS.surfaceRaised,
  ink: COLORS.text,
  muted: COLORS.textMuted,
  faint: COLORS.textFaint,
  line: COLORS.border,
  accentHex: COLORS.accent,
};
