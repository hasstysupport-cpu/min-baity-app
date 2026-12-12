// QA-native fixture only. The driver's own position on the trip screen comes
// from expo-location, and the emulator used for these device checks delivers no
// GPS fix, so the raster map's own-vehicle marker never had a position to draw.
// This seeds one fixed synthetic point near the fixture pickup, with a heading,
// so the raster sprite and its arrow can actually be exercised.
//
// It proves the drawing path only. It says nothing about GPS acquisition.
export const FIXTURE_SELF_POINT = { lat: 31.20410, lng: 30.54950, heading: 90 };
