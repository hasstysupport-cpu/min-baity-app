// QA-native fixture only. The driver trip screen takes its own position from
// expo-location's continuous watch, and the emulator in this harness accepts a
// GPS fix but delivers no continuous updates, so the screen never receives one.
// This seeds one synthetic own position, with a heading, so the raster map's
// vehicle marker and its direction arrow can be exercised. The heading is still
// carried to the marker by the real app code; only the position source is fake.
export const FIXTURE_SELF_POINT = { lat: 31.20410, lng: 30.54950, heading: 90 };
