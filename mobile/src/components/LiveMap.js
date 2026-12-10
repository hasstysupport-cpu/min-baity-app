// LiveMap — Leaflet + OpenStreetMap inside a WebView.
//
// * The page is loaded once. Markers and the route are pushed in with
//   postMessage, never by reloading the WebView (which would flash the map and
//   lose the zoom the user set).
// * Marker positions are interpolated with requestAnimationFrame so a driver
//   glides between the two-second location updates instead of jumping.
// * Attribution stays visible, zoom is clamped to 12..18 and the map is centred
//   on Fuwwah, which is what the OSM tile usage policy asks for from a
//   low-volume app like this one.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { COLORS, DEFAULT_ZOOM, FUWWAH, RADIUS } from '../lib/constants';
import { Txt } from './ui';

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';

function buildHtml({ lat, lng, zoom, interactive }) {
  const body = [
    '<!DOCTYPE html>',
    '<html lang="ar" dir="rtl"><head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />',
    '<link rel="stylesheet" href="' + LEAFLET_CSS + '" />',
    '<style>',
    'html,body{height:100%;margin:0;background:#F1ECE4}',
    '#map{position:absolute;inset:0}',
    '.leaflet-control-attribution{font-size:10px;background:rgba(255,255,255,.85)}',
    '.pin{display:flex;align-items:center;justify-content:center}',
    '.pin .dot{position:relative;width:26px;height:26px;border-radius:13px;border:2px solid #fff;display:flex;align-items:center;',
    'justify-content:center;color:#fff;font-size:12px;font-weight:700;box-shadow:0 1px 4px rgba(0,0,0,.3)}',
    '.pin .hd{position:absolute;inset:0;display:flex;align-items:flex-start;justify-content:center;transition:transform .4s linear}',
    '.pin .hd i{width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:7px solid #fff;margin-top:2px}',
    '</style>',
    '</head><body>',
    '<div id="map"></div>',
    '<script src="' + LEAFLET_JS + '"></script>',
    '<script>',
    'var map = L.map("map", {minZoom: 12, maxZoom: 18, zoomControl: ' + (interactive ? 'true' : 'false') + ',',
    '  dragging: ' + (interactive ? 'true' : 'false') + ', scrollWheelZoom: false, doubleClickZoom: ' + (interactive ? 'true' : 'false') + ',',
    '  touchZoom: ' + (interactive ? 'true' : 'false') + '}).setView([' + lat + ',' + lng + '], ' + zoom + ');',
    'L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom: 18,',
    '  attribution: \'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>\'}).addTo(map);',
    'var pins = {};',
    'var routeLine = null;',
    'function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }',
    'function iconFor(type, heading){',
    '  var colours = {pickup:"#0F766E", drop:"#B42318", driver:"#F59E0B", provider:"#0F766E", me:"#2563EB"};',
    '  var glyphs = {pickup:"A", drop:"B", provider:"\\u25CF", me:"\\u25CF"};',
    '  var colour = colours[type] || "#0F766E";',
    '  var inner;',
    '  if (type === "driver") {',
    '    inner = \'<div class="hd" style="transform:rotate(\' + (Number(heading) || 0) + \'deg)"><i></i></div>\';',
    '  } else {',
    '    inner = glyphs[type] || "\\u25CF";',
    '  }',
    '  return L.divIcon({className:"pin", html:\'<div class="dot" style="background:\' + colour + \'">\' + inner + \'</div>\',',
    '    iconSize:[26,26], iconAnchor:[13,13]});',
    '}',
    'function animateTo(marker, target){',
    '  if (marker._frame) cancelAnimationFrame(marker._frame);',
    '  var from = marker.getLatLng();',
    '  var start = null;',
    '  var duration = 900;',
    '  function step(ts){',
    '    if (start === null) start = ts;',
    '    var t = Math.min(1, (ts - start) / duration);',
    '    marker.setLatLng([from.lat + (target.lat - from.lat) * t, from.lng + (target.lng - from.lng) * t]);',
    '    if (t < 1) marker._frame = requestAnimationFrame(step);',
    '  }',
    '  marker._frame = requestAnimationFrame(step);',
    '}',
    'function setMarkers(list){',
    '  var seen = {};',
    '  (list || []).forEach(function(m){',
    '    if (!m || typeof m.lat !== "number" || typeof m.lng !== "number") return;',
    '    seen[m.id] = true;',
    '    var existing = pins[m.id];',
    '    if (existing) {',
    '      animateTo(existing, {lat: m.lat, lng: m.lng});',
    '      if (existing._heading !== m.heading || existing._label !== m.label) {',
    '        existing.setIcon(iconFor(m.type, m.heading));',
    '        existing._heading = m.heading;',
    '        existing._label = m.label;',
    '      }',
    '    } else {',
    '      var marker = L.marker([m.lat, m.lng], {icon: iconFor(m.type, m.heading)}).addTo(map);',
    '      marker._label = m.label;',
    '      marker._heading = m.heading;',
    '      if (m.label) marker.bindTooltip(m.label, {direction: "top", offset: [0, -12]});',
    '      marker.on("click", function(){ post({type:"markerTap", id: m.id, label: m.label, kind: m.type}); });',
    '      pins[m.id] = marker;',
    '    }',
    '  });',
    '  Object.keys(pins).forEach(function(id){',
    '    if (!seen[id]) { map.removeLayer(pins[id]); delete pins[id]; }',
    '  });',
    '}',
    'function fitTo(points){',
    '  var list = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; });',
    '  if (list.length === 0) return;',
    '  if (list.length === 1) { map.setView([list[0].lat, list[0].lng], 15); return; }',
    '  var bounds = L.latLngBounds(list.map(function(p){ return [p.lat, p.lng]; }));',
    '  map.fitBounds(bounds, {padding: [28, 28], maxZoom: 15});',
    '}',
    'function setRoute(points){',
    '  var latlngs = (points || []).map(function(p){ return [p.lat, p.lng]; });',
    '  if (latlngs.length < 2) {',
    '    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }',
    '    return;',
    '  }',
    '  if (routeLine) { routeLine.setLatLngs(latlngs); }',
    '  else { routeLine = L.polyline(latlngs, {color: "#0F766E", weight: 4, opacity: 0.8}).addTo(map); }',
    '}',
    'function onMessage(event){',
    '  var payload = event && event.data;',
    '  if (typeof payload !== "string") return;',
    '  var msg;',
    '  try { msg = JSON.parse(payload); } catch (e) { return; }',
    '  if (!msg || !msg.type) return;',
    '  if (msg.type === "markers") setMarkers(msg.markers);',
    '  if (msg.type === "route") setRoute(msg.route);',
    '  if (msg.type === "fit") fitTo(msg.points);',
    '  if (msg.type === "center" && msg.center) map.setView([msg.center.lat, msg.center.lng], msg.zoom || map.getZoom());',
    '}',
    'window.addEventListener("message", onMessage);',
    'document.addEventListener("message", onMessage);',
    'map.on("click", function(e){ post({type:"tap", lat: e.latlng.lat, lng: e.latlng.lng}); });',
    'map.whenReady(function(){ map.invalidateSize(); post({type:"ready"}); });',
    'setTimeout(function(){ map.invalidateSize(); }, 300);',
    '</script></body></html>',
  ].join('\n');

  return body;
}

export default function LiveMap({
  center = FUWWAH,
  zoom = DEFAULT_ZOOM,
  markers = [],
  route = [],
  fit = [],
  onTap,
  onMarkerTap,
  height = 240,
  interactive = true,
  style,
}) {
  const webRef = useRef(null);
  const [ready, setReady] = useState(false);

  const html = useMemo(
    () => buildHtml({ lat: center.lat, lng: center.lng, zoom, interactive }),
    [center.lat, center.lng, zoom, interactive],
  );

  const send = (message) => {
    webRef.current?.postMessage(JSON.stringify(message));
  };

  useEffect(() => {
    if (!ready) return;
    send({ type: 'markers', markers });
  }, [ready, JSON.stringify(markers)]);

  useEffect(() => {
    if (!ready) return;
    send({ type: 'route', route });
  }, [ready, JSON.stringify(route)]);

  // Keep every driver in frame instead of leaving them outside a fixed zoom.
  // The fit is keyed on which markers exist, not on where they are, so drivers
  // moving around never yank the view while the customer is looking at it.
  const fitKey = useMemo(
    () => (fit || []).map((marker) => marker.id).sort().join(','),
    [JSON.stringify((fit || []).map((marker) => marker.id))],
  );

  useEffect(() => {
    if (!ready || !fitKey) return;
    send({ type: 'fit', points: fit });
  }, [ready, fitKey]);

  return (
    <View style={[styles.wrap, { height }, style]}>
      <WebView
        ref={webRef}
        originWhitelist={['*']}
        source={{ html }}
        style={styles.web}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        overScrollMode="never"
        androidLayerType="hardware"
        onMessage={(event) => {
          let payload = null;
          try {
            payload = JSON.parse(event.nativeEvent.data);
          } catch {
            return;
          }
          if (payload.type === 'ready') setReady(true);
          if (payload.type === 'tap' && onTap) onTap({ lat: payload.lat, lng: payload.lng });
          if (payload.type === 'markerTap' && onMarkerTap) {
            onMarkerTap({ id: payload.id, label: payload.label, kind: payload.kind });
          }
        }}
      />
      {!ready ? (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color={COLORS.accent} />
          <Txt size={12} color={COLORS.muted} style={{ marginTop: 6 }}>
            بنحمّل الخريطة
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    backgroundColor: '#F1ECE4',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  web: { flex: 1, backgroundColor: 'transparent' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1ECE4',
  },
});
