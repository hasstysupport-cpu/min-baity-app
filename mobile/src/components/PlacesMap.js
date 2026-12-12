// خريطة أماكن فوه.
//
// MapLibre Native (مش WebView) على نمط OpenFreeMap «liberty»: مجاني، من غير
// مفتاح، وبياناته من OSM. الـ clustering والتسميات جوه الـ style نفسه، مش طبقة
// JS فوق الخريطة، علشان الحركة تفضل ناعمة مع مئات الأماكن.
//
// النقطة بلون فئتها وجواها حرف الفئة (أ / ص / ت …)، والقبة اللي فوقها بتقول
// اسم المكان لما تقرّب. المجمّع (cluster) دايرة كهرماني فيها الرقم، ولما تدوس
// عليها الخريطة بتقرّب على قد ما المجموعة تفتح.
//
// الموديول native: على Expo Go مش موجود، والشاشة بتقول كده بالعربي بدل ما تقع.

import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { COLORS } from '../lib/constants';
import { categoryOf, placeName } from '../lib/places';
import { PLACES_STYLE } from '../lib/offlineMap';
import { Txt } from './ui';

function loadLib() {
  try {
    // eslint-disable-next-line global-require
    return require('@maplibre/maplibre-react-native');
  } catch (error) {
    return null;
  }
}

const LIB = loadLib();

export const nativeMapAvailable = Boolean(LIB);

const CATEGORY_MATCH = ['match', ['get', 'category']];

function colorExpression() {
  // ['match', ['get','category'], 'food', '#F97316', … , '#94A3B8']
  const expression = [...CATEGORY_MATCH];
  for (const category of ['food', 'health', 'education', 'worship', 'shopping', 'services', 'transport', 'leisure']) {
    expression.push(category, categoryOf(category).color);
  }
  expression.push(categoryOf('other').color);
  return expression;
}

const PLACE_COLOR = colorExpression();

function toFeatureCollection(places) {
  return {
    type: 'FeatureCollection',
    features: (places || [])
      .filter((place) => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)))
      .map((place) => ({
        type: 'Feature',
        id: String(place.id),
        properties: {
          id: String(place.id),
          name: placeName(place),
          category: place.category || 'other',
          glyph: categoryOf(place.category).glyph,
        },
        geometry: { type: 'Point', coordinates: [Number(place.lng), Number(place.lat)] },
      })),
  };
}

export default function PlacesMap(props) {
  if (!LIB) return <Unavailable />;
  return <NativePlacesMap lib={LIB} {...props} />;
}

function Unavailable() {
  return (
    <View style={styles.unavailable}>
      <Txt size={14} weight="semi" align="center">
        الخريطة محتاجة نسخة development build
      </Txt>
      <Txt size={12} color={COLORS.muted} align="center" style={{ marginTop: 6 }}>
        MapLibre موديول native، فمش شغال على Expo Go. الأماكن والبحث تحت شغالين عادي.
      </Txt>
    </View>
  );
}

function NativePlacesMap({
  lib,
  places = [],
  selectedId = null,
  onSelect,
  onRegionChange,
  focus = null,
  fit = false,
  initialCenter,
  initialZoom = 11.5,
  style,
}) {
  const { Map, Camera, GeoJSONSource, Layer } = lib;
  const cameraRef = useRef(null);
  const sourceRef = useRef(null);
  const regionTimer = useRef(null);
  const onRegionChangeRef = useRef(onRegionChange);
  onRegionChangeRef.current = onRegionChange;

  const data = useMemo(() => toFeatureCollection(places), [places]);

  const selected = useMemo(() => {
    const hit = (places || []).find((place) => String(place.id) === String(selectedId));
    if (!hit) return { type: 'FeatureCollection', features: [] };
    return toFeatureCollection([hit]);
  }, [places, selectedId]);

  useEffect(() => {
    if (!focus) return;
    cameraRef.current?.flyTo({
      center: [Number(focus.lng), Number(focus.lat)],
      zoom: focus.zoom || 15,
      duration: 700,
    });
  }, [focus]);

  // لما البحث أو الفلتر هو اللي بيحدد الأماكن، الخريطة تتظبط على نتايجها.
  // من غير كده الأماكن ممكن تكون بره الشاشة، والمستخدم يشوف خريطة فاضية.
  useEffect(() => {
    if (!fit || !places?.length) return;
    const lats = places.map((place) => Number(place.lat)).filter(Number.isFinite);
    const lngs = places.map((place) => Number(place.lng)).filter(Number.isFinite);
    if (!lats.length || !lngs.length) return;

    if (lats.length === 1) {
      cameraRef.current?.flyTo({ center: [lngs[0], lats[0]], zoom: 15, duration: 600 });
      return;
    }

    cameraRef.current?.fitBounds(
      [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      { padding: { top: 48, right: 48, bottom: 48, left: 48 }, duration: 600 },
    );
  }, [fit, places]);

  useEffect(
    () => () => {
      if (regionTimer.current) clearTimeout(regionTimer.current);
    },
    [],
  );

  const handleRegion = (event) => {
    const bounds = event?.nativeEvent?.bounds;
    if (!bounds) return;
    if (regionTimer.current) clearTimeout(regionTimer.current);
    regionTimer.current = setTimeout(() => {
      onRegionChangeRef.current?.({
        west: bounds[0],
        south: bounds[1],
        east: bounds[2],
        north: bounds[3],
      });
    }, 500);
  };

  const handleSourcePress = (event) => {
    const feature = event?.nativeEvent?.features?.[0];
    if (!feature) return;
    const properties = feature.properties || {};

    if (properties.cluster) {
      const clusterId = properties.cluster_id;
      const [lng, lat] = feature.geometry?.coordinates || [];
      sourceRef.current
        ?.getClusterExpansionZoom(clusterId)
        .then((zoom) => {
          cameraRef.current?.flyTo({ center: [lng, lat], zoom, duration: 500 });
        })
        .catch(() => {});
      return;
    }

    if (properties.id) onSelect?.(properties.id);
  };

  return (
    <View style={[styles.wrap, style]}>
      <Map
        mapStyle={PLACES_STYLE}
        style={styles.map}
        // texture بدل surface: على Android الـ surface بيرسم فوق أي View عربي
        // (أزرار «موقعي» و«تحميل الخريطة»)، فكانت بتختفي ورا الخريطة.
        androidView="texture"
        logo={false}
        compass={false}
        scaleBar={false}
        attribution
        attributionPosition={{ bottom: 6, right: 6 }}
        onRegionDidChange={handleRegion}
        onPress={() => {}}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [initialCenter?.lng ?? 30.5487811, initialCenter?.lat ?? 31.2049412],
            zoom: initialZoom,
          }}
          minZoom={9}
          maxZoom={18}
        />

        <GeoJSONSource
          id="places"
          ref={sourceRef}
          data={data}
          cluster
          clusterRadius={48}
          clusterMaxZoom={15}
          onPress={handleSourcePress}
        >
          <Layer
            id="places-clusters"
            type="circle"
            filter={['has', 'point_count']}
            paint={{
              'circle-color': '#FDBD03',
              'circle-opacity': 0.92,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#FFFFFF',
              'circle-radius': ['step', ['get', 'point_count'], 16, 10, 20, 40, 26],
            }}
          />
          <Layer
            id="places-cluster-count"
            type="symbol"
            filter={['has', 'point_count']}
            layout={{
              'text-field': ['to-string', ['get', 'point_count']],
              'text-font': ['Noto Sans Bold'],
              'text-size': 12,
              'text-allow-overlap': true,
            }}
            paint={{ 'text-color': '#16161A' }}
          />
          <Layer
            id="places-dots"
            type="circle"
            filter={['!', ['has', 'point_count']]}
            paint={{
              'circle-color': PLACE_COLOR,
              'circle-radius': 10,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
          <Layer
            id="places-glyphs"
            type="symbol"
            minzoom={11.5}
            filter={['!', ['has', 'point_count']]}
            layout={{
              'text-field': ['get', 'glyph'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 9.5,
              'text-allow-overlap': true,
              'text-ignore-placement': true,
            }}
            paint={{ 'text-color': '#FFFFFF' }}
          />
          <Layer
            id="places-labels"
            type="symbol"
            minzoom={14}
            filter={['!', ['has', 'point_count']]}
            layout={{
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Regular'],
              'text-size': 11,
              'text-anchor': 'top',
              'text-offset': [0, 1.1],
              'text-max-width': 9,
              'text-allow-overlap': false,
            }}
            paint={{
              'text-color': '#16161A',
              'text-halo-color': '#FFFFFF',
              'text-halo-width': 1.6,
            }}
          />
        </GeoJSONSource>

        <GeoJSONSource id="places-selected" data={selected}>
          <Layer
            id="places-selected-ring"
            type="circle"
            paint={{
              'circle-color': 'rgba(217,33,41,0.12)',
              'circle-radius': 22,
              'circle-stroke-width': 3,
              'circle-stroke-color': '#D92129',
            }}
          />
        </GeoJSONSource>
      </Map>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden', backgroundColor: COLORS.mapBg },
  map: { flex: 1 },
  unavailable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    backgroundColor: COLORS.card,
  },
});
