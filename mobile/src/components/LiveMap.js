// LiveMap — a real map inside a WebView.
//
// The basemap is OpenFreeMap's "positron" vector style (free, no key, no
// account) rendered by MapLibre GL, with the labels forced to Arabic. That is
// what gives clean white streets with real hierarchy and readable place names
// at town zoom, instead of raw OSM raster tiles that read as brown noise.
//
// If the device cannot give the WebView WebGL, the map reports a failure and the
// component swaps to a Leaflet raster map, so a demo never shows a black box.
//
// The page is loaded once. Markers and the route are pushed in with
// postMessage, never by reloading the WebView (which would flash the map and
// lose the zoom the user set).

import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { COLORS, DEFAULT_ZOOM, FUWWAH, RADIUS } from '../lib/constants';
import { VEHICLE_MARKER } from '../lib/vehicleImages';
import { Txt } from './ui';

// The destination pin, drawn as an SVG data URI. It used to be a styled div with
// a rotated head, which on a real phone rendered as a solid black square with no
// icon or colour when the style block had not applied yet.
const DROP_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">' +
  '<path d="M15 2c-5 0-9 3.9-9 8.7 0 6.5 9 17.3 9 17.3s9-10.8 9-17.3C24 5.9 20 2 15 2z" ' +
  `fill="${COLORS.accent}" stroke="#ffffff" stroke-width="2"/>` +
  '<circle cx="15" cy="10.6" r="3.4" fill="#ffffff"/></svg>';

const DROP_HTML =
  '<img alt="" src="data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(DROP_SVG) +
  '" style="width:30px;height:30px;display:block" />';

const MAPLIBRE_CSS = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css';
const MAPLIBRE_JS = 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js';
// Arabic has to be shaped, not just typed: without this plugin the labels come
// out with disconnected, reversed letters.
const RTL_TEXT_JS = 'https://unpkg.com/@mapbox/mapbox-gl-rtl-text@0.2.3/mapbox-gl-rtl-text.js';
// A dark base under the app's black-and-red identity. Positron's pale grey
// read cheap next to the app's own screens and left the red route fighting
// the map for attention; on this one the route, the pins and the vehicles
// are the only bright things in the card.
const BASEMAP = 'https://tiles.openfreemap.org/styles/dark';

const LEAFLET_CSS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';

const PIN_CSS = [
  // MapLibre positions a custom marker by its own translate, which only lands
  // where it should when the element is taken out of the flow. A relative pin
  // kept its flow spot and the cars ended up off the map entirely.
  '.maplibregl-marker{position:absolute;top:0;left:0;will-change:transform}',
  '.pin{position:absolute;top:0;left:0;width:15px;height:15px;border-radius:8px;background:#FDBD03;border:2.5px solid #fff;box-shadow:0 1px 5px rgba(10,10,11,.4)}',
  '.pin .hd{position:absolute;inset:0;display:flex;align-items:flex-start;justify-content:center;transition:transform .4s linear}',
  '.pin .hd i{width:0;height:0;border-left:3px solid transparent;border-right:3px solid transparent;border-bottom:5px solid #fff;margin-top:-4px}',
  '.pickup{position:absolute;top:0;left:0;width:15px;height:15px;border-radius:8px;background:#fff;border:3.5px solid #101012;box-shadow:0 1px 5px rgba(10,10,11,.35)}',
  // The customer's own point. Both lines on his ride screen start here, so it
  // has to read as "you" at a glance: blue, ringed, and bigger than the plain
  // pickup dot it used to be.
  '.you{position:absolute;top:0;left:0;width:18px;height:18px;border-radius:9px;background:#2F7DF6;border:3px solid #fff;box-shadow:0 0 0 4px rgba(47,125,246,.26),0 1px 6px rgba(0,0,0,.45)}',
  // Attribution stays legal but becomes a whisper at the very bottom edge
  // instead of a grey bar across the map.
  '.maplibregl-ctrl-attrib{background:transparent!important;font-size:8px!important;color:rgba(232,232,236,.34)!important;',
  'padding:0 5px!important;margin:0!important;line-height:1.5!important}',
  '.maplibregl-ctrl-attrib a{color:rgba(232,232,236,.4)!important;text-decoration:none}',
  '.maplibregl-ctrl-bottom-right{bottom:1px;right:1px}',
  '.maplibregl-ctrl-attrib-button{display:none!important}',
  '.leaflet-control-attribution{font-size:8px!important;background:transparent!important;',
  'color:rgba(20,20,24,.42)!important;box-shadow:none!important}',
  '.leaflet-control-attribution a{color:rgba(20,20,24,.48)!important}',
  // The arrow ring is the sprite size plus 28 px across, so its half is the
  // sprite's half plus 14: the triangle's base then clears the artwork by about
  // 4 px at both marker sizes and the direction reads at every heading. At 1.24x
  // the base sat on the vehicle body and a sideways heading read as no arrow.
  // A driver with the drawn vehicle sits on a zero-size anchor, so the sprite and
  // its direction arrow stay centred on the point whatever size the zoom gives
  // them. The 3/4 artwork is never rotated: tipping it over made the tuk-tuk look
  // like it was lying on its side, so the arrow carries the heading instead.
  '.vehpin{position:absolute;width:0;height:0;direction:ltr;z-index:4}',
  // The car is lifted off its own point by about a fifth of its height, so the
  // road it is driving on stays visible under it. A short approach leg used to
  // disappear behind the vehicle that was on it.
  '.vehpin img.veh{position:absolute;left:0;top:0;display:block;transform:translate(-50%,-72%);z-index:4;',
  'filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}',
  // The ring is painted before the vehicle image, so without its own stacking
  // order the sprite covers the arrow exactly when it points sideways: at 90 and
  // 270 degrees only a few pixels of it stayed visible. Keep the arrow on top.
  '.vehpin .ring{position:absolute;left:0;top:0;transform:translate(-50%,-50%);transform-origin:50% 50%;',
  'z-index:5;transition:transform .4s linear;pointer-events:none}',
  // The heading used to be a green triangle that read as a play button. It is a
  // plain white arrowhead with a dark edge now, so it points without looking
  // like a control.
  '.vehpin .ring i{position:absolute;left:50%;top:-1px;width:13px;height:13px;margin-left:-6.5px;',
  'background:no-repeat center/contain url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\'><path d=\'M12 3 L20.5 19 L12 15.2 L3.5 19 Z\' fill=\'%23FFFFFF\' stroke=\'%230B0B0D\' stroke-width=\'2\' stroke-linejoin=\'round\'/></svg>");',
  'filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}',
].join('');

function buildMaplibreHtml({ lat, lng, zoom, interactive, draggableId, pad }) {
  const flags = {
    drag: interactive ? 'true' : 'false',
    zoomCtl: interactive ? 'true' : 'false',
    touch: interactive ? 'true' : 'false',
    dbl: interactive ? 'true' : 'false',
  };

  return [
    '<!DOCTYPE html>',
    '<html lang="ar" dir="rtl"><head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />',
    '<link rel="stylesheet" href="' + MAPLIBRE_CSS + '" />',
    '<script src="' + MAPLIBRE_JS + '"></script>',
    '<style>',
    'html,body{height:100%;margin:0;background:#0C0C0C;overflow:hidden}',
    '#map{position:absolute;inset:0}',
    PIN_CSS,
    '</style>',
    '</head><body>',
    '<div id="map"></div>',
    '<script>',
    'function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }',
    'var failed = false;',
    'function fail(reason){ if (failed) return; failed = true; post({type:"failed", reason: String(reason || "unknown")}); }',
    'window.addEventListener("error", function(e){ fail(e && e.message); });',
    'try {',
    '  var probe = document.createElement("canvas");',
    '  var gl = probe.getContext("webgl") || probe.getContext("experimental-webgl");',
    '  if (!gl) fail("no webgl");',
    '} catch (e) { fail("webgl probe threw"); }',
    'if (!failed && window.maplibregl) {',
    '  maplibregl.setRTLTextPlugin("' + RTL_TEXT_JS + '", null, true);',
    '  var map = new maplibregl.Map({',
    '    container: "map",',
    '    style: "' + BASEMAP + '",',
    '    center: [' + lng + ', ' + lat + '],',
    '    zoom: ' + zoom + ',',
    '    minZoom: 11, maxZoom: 18,',
    '    attributionControl: false,',
    // Tiles that fade in can stall at a near zero opacity on an Android
    // WebView, which leaves a map that is drawn but looks blank.
    '    fadeDuration: 0,',
    '    dragRotate: false, pitchWithRotate: false,',
    '    dragPan: ' + flags.drag + ', scrollZoom: false, doubleClickZoom: ' + flags.dbl + ', touchZoomRotate: ' + flags.touch + ',',
    '  });',
    // No customAttribution here: the style already carries its own, and adding
    // ours on top printed the same line twice at the bottom of the map.
    '  map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");',
    '  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-left");',
    '  var zoomCtl = document.querySelector(".maplibregl-ctrl-zoom-in");',
    '  if (zoomCtl && ' + flags.zoomCtl + ' === false) { var zc = document.querySelector(".maplibregl-ctrl-bottom-left"); if (zc) zc.style.display = "none"; }',
    // Street network a shade stronger than stock positron, so roads have hierarchy.
    // The stock dark style draws its street network a shade above black, which
    // leaves the route crossing nothing. These lift the streets just enough to
    // read under it without turning the card into a grey grid.
    '  var ROAD_TWEAKS = {',
    '    highway_major_casing: "#2E2E34", highway_motorway_casing: "#2E2E34",',
    '    highway_motorway_bridge_casing: "#2E2E34", tunnel_motorway_casing: "#2E2E34",',
    '    highway_minor: "#26262B", highway_motorway_inner: "#3A3A42", highway_path: "#202024"',
    '  };',
    // Stock label colours on the dark style are rgb(101,101,101) on black, which
    // is a whisper. Street and area names are the thing a person uses to trust
    // the map, so they get a readable grey and a dark halo.
    '  var LABEL_TWEAKS = {',
    '    highway_name_other: "#BEBEC6", highway_name_motorway: "#D2D2D8",',
    '    place_other: "#9A9AA2", place_suburb: "#9A9AA2", place_village: "#9A9AA2",',
    '    place_town: "#A6A6AE", place_city: "#B4B4BC", place_city_large: "#B4B4BC",',
    '    place_state: "#8A8A92", place_country_other: "#8A8A92",',
    '    place_country_minor: "#8A8A92", place_country_major: "#8A8A92"',
    '  };',
    '  var pins = {};',
    'var DROP_HTML = ' + JSON.stringify(DROP_HTML) + ';',
    '  var VEHICLE_IMG = ' + JSON.stringify(VEHICLE_MARKER) + ';',
    '  var DRAGGABLE = ' + JSON.stringify(draggableId || '') + ';',
    // A marker is a fixed-size element, so its size has to follow the zoom by
    // hand: small over the whole town, bigger once the streets are readable.
    // Two sizes only. The customer's tracking map fits the ride and caps at
    // zoom 15.2, so nothing in the app ever reaches the zoom that a third size
    // would need; a size that never appears is a bug waiting to be believed.
    '  function vehSize(){ var z = map.getZoom(); return z >= 15 ? 52 : 44; }',
    '  function hasHeading(h){ return typeof h === "number" && isFinite(h) && h >= 0 && h <= 360; }',
    '  function sizeVehicle(el){',
    '    if (!el || !el.querySelector) return;',
    '    var size = vehSize();',
    '    var img = el.querySelector("img.veh"); var ring = el.querySelector(".ring");',
    '    if (img) { img.style.width = size + "px"; img.style.height = size + "px"; }',
    '    if (ring) {',
    '      var r = Math.round(size + 16);',
    '      ring.style.width = r + "px"; ring.style.height = r + "px";',
    '      var tri = ring.querySelector("i");',
    '      if (tri) { var a = Math.max(11, Math.round(size * 0.28)); tri.style.width = a + "px";',
    '        tri.style.height = a + "px"; tri.style.marginLeft = (-a / 2) + "px"; }',
    '    }',
    '  }',
    '  function setHeading(el, heading){',
    '    var ring = el && el.querySelector ? el.querySelector(".ring") : null;',
    '    if (!ring) return;',
    '    if (!hasHeading(heading)) { ring.style.display = "none"; return; }',
    '    ring.style.display = "block";',
    '    ring.style.transform = "translate(-50%, -50%) rotate(" + Math.round(Number(heading)) + "deg)";',
    '  }',
    '  function resizeVehicles(){ Object.keys(pins).forEach(function(id){ sizeVehicle(pins[id].getElement && pins[id].getElement()); }); }',
    '  map.on("zoomend", resizeVehicles);',
    '  var routeReady = false;',
    '  var pendingRoute = null;',
    // Red is the trip itself. The approach to the customer is blue, so the two
    // legs never read as the same thing on the same map.
    '  var routeColor = "#E8232B";',
    '  var routeCasing = "#0A0A0C";',
    '  function ensureRouteLayers(){',
    '    if (routeReady) return;',
    // The second line is the whole journey behind the active one: while the
    // captain is coming, the destination road sits under his approach road.
    '    map.addSource("route2", {type: "geojson", data: {type: "Feature", properties: {}, geometry: {type: "LineString", coordinates: []}}});',
    '    map.addLayer({id: "route2-case", type: "line", source: "route2",',
    '      layout: {"line-cap": "round", "line-join": "round"},',
    '      paint: {"line-color": "#0A0A0C", "line-opacity": 0.85,',
    '        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 6, 13, 9, 15, 12, 17, 16]}});',
    '    map.addLayer({id: "route2-line", type: "line", source: "route2",',
    '      layout: {"line-cap": "round", "line-join": "round"},',
    '      paint: {"line-color": "#E8232B", "line-opacity": 0.82,',
    '        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 13, 3.5, 15, 5, 17, 7]}});',
    '    map.addSource("route", {type: "geojson", data: {type: "Feature", properties: {}, geometry: {type: "LineString", coordinates: []}}});',
    '    map.addLayer({id: "route-glow", type: "line", source: "route",',
    '      layout: {"line-cap": "round", "line-join": "round"},',
    '      paint: {"line-color": "#E8232B", "line-opacity": 0.22,',
    '        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 18, 13, 24, 15, 32, 17, 42]}});',
    '    map.addLayer({id: "route-case", type: "line", source: "route",',
    '      layout: {"line-cap": "round", "line-join": "round"},',
    '      paint: {"line-color": "#0A0A0C", "line-opacity": 0.9,',
    '        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 9, 13, 13, 15, 18, 17, 24]}});',
    '    map.addLayer({id: "route-line", type: "line", source: "route",',
    '      layout: {"line-cap": "round", "line-join": "round"},',
    '      paint: {"line-color": "#E8232B",',
    '        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 6, 13, 8.5, 15, 11.5, 17, 15]}});',
    '    routeReady = true;',
    '    if (pendingRoute) { var p = pendingRoute; pendingRoute = null; setRoute(p.points, p.ends, p.color, p.casing); }',
    '  }',
    '  function setRoute2(points, color){',
    '    var coords = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; })',
    '      .map(function(p){ return [p.lng, p.lat]; });',
    '    if (!routeReady) return;',
    '    if (color) map.setPaintProperty("route2-line", "line-color", color);',
    '    map.getSource("route2").setData({type: "Feature", properties: {}, geometry: {type: "LineString", coordinates: coords.length > 1 ? coords : []}});',
    '    lastRoute2 = coords.length > 1 ? coords : null;',
    '    if (lastFit) applyFit();',
    '  }',
    '  function setRoute(points, ends, color, casing){',
    '    var coords = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; })',
    '      .map(function(p){ return [p.lng, p.lat]; });',
    '    if (!routeReady) { pendingRoute = {points: points, ends: ends, color: color, casing: casing}; return; }',
    '    if (color && color !== routeColor) { routeColor = color; map.setPaintProperty("route-line", "line-color", color); map.setPaintProperty("route-glow", "line-color", color); }',
    '    if (casing && casing !== routeCasing) { routeCasing = casing; map.setPaintProperty("route-case", "line-color", casing); }',
    '    map.getSource("route").setData({type: "Feature", properties: {}, geometry: {type: "LineString", coordinates: coords.length > 1 ? coords : []}});',
    '    lastRoute = coords.length > 1 ? coords : null; reportFeatures();',
    '    if (lastFit) applyFit();',
    '    if (ends && coords.length > 1) {',
    '      putPin("__start", "pickup", coords[0]);',
    '      putPin("__end", "drop", coords[coords.length - 1]);',
    '    } else {',
    '      removePin("__start"); removePin("__end");',
    '    }',
    '  }',
    '  function pinEl(type, heading, vehicle){',
    '    var d = document.createElement("div");',
    '    if (type === "drop") { d.style.width = "30px"; d.style.height = "30px"; d.innerHTML = DROP_HTML; return d; }',
    '    if (type === "pickup") { d.className = "pickup"; return d; }',
    '    if (type === "you") { d.className = "you"; return d; }',
    '    if (type === "driver") {',
    '      d.className = "vehpin";',
    '      var ring = document.createElement("div");',
    '      ring.className = "ring";',
    '      ring.appendChild(document.createElement("i"));',
    '      d.appendChild(ring);',
    '      var img = document.createElement("img");',
    '      img.src = VEHICLE_IMG[vehicle] || VEHICLE_IMG.tuktuk;',
    '      img.className = "veh";',
    '      img.setAttribute("alt", "");',
    '      d.appendChild(img);',
    '      sizeVehicle(d);',
    '      setHeading(d, heading);',
    '    } else {',
    '      d.className = "pin";',
    '    }',
    '    return d;',
    '  }',
    '  function putPin(id, type, lngLat, heading, vehicle, moveMs){',
    '    var existing = pins[id];',
    '    if (existing) {',
    '      if (existing._type !== type) { existing.remove(); delete pins[id]; }',
    '      else { animateTo(existing, lngLat, moveMs); return; }',
    '    }',
    '    var opts = {element: pinEl(type, heading, vehicle), anchor: "center"};',
    '    if (DRAGGABLE && id === DRAGGABLE) opts.draggable = true;',
    '    var marker = new maplibregl.Marker(opts).setLngLat(lngLat).addTo(map);',
    '    if (DRAGGABLE && id === DRAGGABLE) {',
    '      marker.on("dragend", function(){ var p = marker.getLngLat(); post({type:"pinDrag", id:id, lat:p.lat, lng:p.lng}); });',
    '    }',
    '    marker._type = type; marker._heading = heading;',
    '    marker.getElement().addEventListener("click", function(){',
    '      post({type: "markerTap", id: id, label: marker._label, kind: type});',
    '    });',
    '    pins[id] = marker;',
    '  }',
    '  function removePin(id){ if (pins[id]) { pins[id].remove(); delete pins[id]; } }',
    // A car whose position arrives every few seconds has to glide between those
    // fixes, not hop: a 900 ms hop read as a stutter, and on a long approach leg
    // the car spent most of its time standing still and then jumping.
    '  function animateTo(marker, target, ms){',
    '    if (marker._frame) cancelAnimationFrame(marker._frame);',
    '    var from = marker.getLngLat();',
    '    var start = null;',
    '    var dur = ms || 900;',
    '    function step(ts){',
    '      if (start === null) start = ts;',
    '      var t = Math.min(1, (ts - start) / dur);',
    '      marker.setLngLat([from.lng + (target[0] - from.lng) * t, from.lat + (target[1] - from.lat) * t]);',
    '      if (t < 1) marker._frame = requestAnimationFrame(step);',
    '    }',
    '    marker._frame = requestAnimationFrame(step);',
    '  }',
    '  function setMarkers(list){',
    '    window.__mk = (list || []).length;',
    '    var seen = {};',
    '    (list || []).forEach(function(m){',
    '      if (!m || typeof m.lat !== "number" || typeof m.lng !== "number") return;',
    '      seen[m.id] = true;',
    '      var existing = pins[m.id];',
    // Turn the arrow in place. Rebuilding the pin on every heading change threw
    // away its move animation, so a driver who turned while driving made the
    // marker jump instead of glide.
    '      if (existing && (existing._heading !== m.heading)) {',
    '        setHeading(existing.getElement(), m.heading);',
    '        existing._heading = m.heading;',
    '      }',
    '      putPin(m.id, m.type || "driver", [m.lng, m.lat], m.heading, m.vehicle, (m.type || "driver") === "driver" ? 2600 : 900);',
    '      if (pins[m.id]) pins[m.id]._label = m.label;',
    '    });',
    '    Object.keys(pins).forEach(function(id){',
    '      if (!seen[id] && id.indexOf("__") !== 0) removePin(id);',
    '    });',
    '    reportFeatures();',
    '  }',
    '  var lastFit = null; var lastRoute = null; var lastRoute2 = null; var lastFitRide = true;',
    '  function symbolCount(){ try { var total=0; (map.getStyle().layers||[]).forEach(function(l){ if (l.type!=="symbol") return; try { total += map.queryRenderedFeatures({layers:[l.id]}).length; } catch(e){} }); return total; } catch(e){ return -1; } }',
'  function reportFeatures(){ var area=-1; try { area = map.getLayer("area-labels") ? map.queryRenderedFeatures({layers:["area-labels"]}).length : -2; } catch (e) { area = -3; } post({type:"features", engine:"maplibre", zoom:map.getZoom(), pins:Object.keys(pins).length, vehicles:document.querySelectorAll("img.veh").length, headings:Array.from(document.querySelectorAll(".vehpin .ring")).filter(function(r){return r.style.display!=="none";}).length, routePts:lastRoute ? lastRoute.length : 0, area:area, symbols:symbolCount()}); }',
    '  map.on("zoomend", reportFeatures);',
    // Symbols are placed on the frames after a style change, so a report taken on
    // the first zoomend can show no placed labels. Report once the map settles too.
    '  map.on("idle", reportFeatures);',
    // The pins alone are not enough: a road route can swing far outside the box
    // around its two ends, so the camera has to hold the whole line.
    '  function applyFit(){',
    '    if (!lastFit) return;',
    '    var pts = lastFit.map(function(p){ return [p.lng, p.lat]; });',
    '    if (lastRoute && lastRoute.length > 1) pts = pts.concat(lastRoute);',
    '    if (pts.length === 0) return;',
    '    if (pts.length === 1) { map.jumpTo({center: pts[0], zoom: 15}); return; }',
    '    var b = new maplibregl.LngLatBounds();',
    '    pts.forEach(function(c){ b.extend(c); });',
    // The map already carries the screen padding (setPadding below), and
    // fitBounds adds its own padding on top of that: with both, the bottom
    // edge alone was taller than the map, cameraForBounds returned null and
    // every fit was a silent no-op, which is why the camera sat at the start
    // zoom from the first frame to the last. The fit uses the map padding only.
    '    map.fitBounds(b, {maxZoom: lastFitRide ? 16.2 : 14.8, duration: 0});',
    '    setTimeout(function(){ post({type:"fitdiag", n: pts.length, zoom: Math.round(map.getZoom() * 100) / 100, route: lastRoute ? lastRoute.length : 0, ride: lastFitRide}); }, 350);',
    '  }',
    '  function fitTo(points){',
    '    var list = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; });',
    '    if (list.length === 0) return;',
    '    lastFit = list;',
    '    applyFit();',
    '  }',
    '  var lastW = 0; var lastH = 0; var refitting = false;',
    '  function keepFitted(){',
    '    if (refitting) return;',
    '    var el = document.getElementById("map");',
    '    var w = el ? el.clientWidth : 0; var h = el ? el.clientHeight : 0;',
    '    if (w === lastW && h === lastH) return;',
    '    lastW = w; lastH = h;',
    '    refitting = true;',
    '    map.resize();',
    '    if (map.getLayer("area-labels")) { map.triggerRepaint(); }',
    '    applyFit();',
    '    refitting = false;',
    '  }',
    '  if (window.ResizeObserver) { new ResizeObserver(keepFitted).observe(document.getElementById("map")); }',
    '  window.addEventListener("resize", keepFitted);',
    // The screen's own cards sit on top of this map, so the middle of the canvas
    // is not the middle of what the person can see. Padding moves the camera
    // centre into the strip that is actually visible, which is also where labels
    // have room to be placed instead of landing under a card.
    '  var PAD = ' + JSON.stringify(pad || null) + ';',
    '  if (PAD) { map.setPadding(PAD); }',
    // A label placed on the very edge of the card is half cut off by its rounded
    // corner. An 8px inset makes MapLibre treat the border band as outside the
    // frame, so names land inside it instead of straddling the edge.
    '  else { map.setPadding({top: 8, right: 8, bottom: 8, left: 8}); }',
    '  map.on("load", function(){',
    '    var style = map.getStyle();',
    '    var streetLayers = [];',
    '    var streetSize = {};',
    '    (style.layers || []).forEach(function(layer){',
    // Everything for a symbol layer has to happen inside this one block: the loop
    // used to return the moment it had set the Arabic name, so the street-label
    // spacing and the label colours below it never ran at all.
    '      if (layer.type === "symbol") {',
    '        var tf = layer.layout && layer.layout["text-field"];',
    '        if (tf) map.setLayoutProperty(layer.id, "text-field", ["coalesce", ["get", "name:ar"], ["get", "name:nonlatin"], ["get", "name:latin"], ["get", "name"]]);',
    // At street zoom the basemap names every alley, and on a card this size
    // they pile up on each other. The gap between them is set per zoom below.
    '        if (/highway_name|street|road/.test(layer.id)) {',
    '          map.setLayoutProperty(layer.id, "text-padding", 7);',
    '          streetLayers.push(layer.id);',
    '          streetSize[layer.id] = map.getLayoutProperty(layer.id, "text-size");',
    '        }',
    '        if (LABEL_TWEAKS[layer.id]) {',
    '          map.setPaintProperty(layer.id, "text-color", LABEL_TWEAKS[layer.id]);',
    '          map.setPaintProperty(layer.id, "text-halo-color", "#0C0C0C");',
    '          map.setPaintProperty(layer.id, "text-halo-width", 1.2);',
    '        }',
    '      }',
    '      if (layer.type === "line" && ROAD_TWEAKS[layer.id]) map.setPaintProperty(layer.id, "line-color", ROAD_TWEAKS[layer.id]);',
    '    });',
    // The basemap's own area labels stop at zoom 14 or 15, so the order screen at
    // zoom 13 to 15 showed streets with no village or neighbourhood names at all.
    // This layer keeps the real place names visible from the city zoom right down
    // to street level. It goes on top of the style: MapLibre places symbols from
    // the topmost layer down, so a layer inserted under the basemap's own labels
    // is placed last and loses every collision - measured at zero labels placed
    // at zoom 13 and 15, against two placed when the same layer sits on top.
    '    map.addLayer({',
    '      id: "area-labels", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 8,',
    '      filter: ["match", ["get", "class"], ["suburb", "neighbourhood", "quarter", "village", "town"], true, false],',
    '      layout: {"text-field": ["coalesce", ["get", "name:ar"], ["get", "name:nonlatin"], ["get", "name"]],',
    '        "text-font": ["Noto Sans Regular"], "text-max-width": 7, "text-padding": 4, "text-line-height": 1.1,',
    '        "text-size": ["interpolate", ["linear"], ["zoom"], 8, 11, 12, 12, 14, 13.5, 17, 15]},',
    '      paint: {"text-color": "rgba(255,255,255,0.94)", "text-halo-color": "#0C0C0C", "text-halo-width": 1.7, "text-halo-blur": 0.6}',
    '    });',
    '    ensureRouteLayers();',
    // The closest zoom used to be the messiest: every alley in the basemap got a
    // name of its own and the card is only a few hundred pixels wide, so the
    // names collided, wrapped and crowded the edges. The gap between names now
    // grows with the zoom and the names shrink a little, which keeps the streets
    // readable instead of piling up. One rule, re-run whenever the zoom settles,
    // so the map looks the same after a pinch as it does on the first frame.
    '    function tuneLabels(){',
    '      var z = map.getZoom();',
    '      var gap = z >= 16.2 ? 20 : z >= 15.2 ? 13 : 7;',
    '      var scale = z >= 16.2 ? 0.82 : z >= 15.2 ? 0.92 : 1;',
    '      streetLayers.forEach(function(id){',
    '        map.setLayoutProperty(id, "text-padding", gap);',
    '        var base = streetSize[id];',
    '        if (base === undefined || base === null) return;',
    '        map.setLayoutProperty(id, "text-size", scale === 1 ? base : ["*", base, scale]);',
    '      });',
    '      if (map.getLayer("area-labels")) {',
    '        map.setLayoutProperty("area-labels", "text-padding", z >= 15.2 ? 14 : 4);',
    '      }',
    '    }',
    '    tuneLabels();',
    '    map.on("zoomend", tuneLabels);',
    '    map.resize();',
    '    post({type: "ready"});',
    '  });',
    '  map.on("error", function(e){ if (e && e.error && String(e.error).indexOf("WebGL") >= 0) fail(e.error); });',
    // If nothing at all has painted after 12s, the WebView is not going to show
    // this map; the raster fallback is better than a spinner over a blank card.
    '  var rendered = false;',
    '  var frames = 0;',
    '  (function tick(){ frames++; requestAnimationFrame(tick); })();',
    '  map.on("render", function(){ rendered = true; });',
    '  setTimeout(function(){ if (!rendered) fail("nothing rendered"); }, 12000);',
    // A map that paints its pins but never finishes loading the basemap is
    // worse than a raster map: the person sees an empty white card. If the
    // style has not gone idle with its tiles in 10s, hand over to the fallback.
    '  var idled = false;',
    '  map.on("idle", function(){ idled = true; });',
    // A WebView can hand the page a zero height for its first layout pass, which
    // leaves MapLibre with a canvas that never draws a tile even though its
    // markers and controls are in the DOM. Nudge the size a few times early on
    // and report what the map actually has, so a blank card is diagnosable.
    '  [600, 1600, 3200, 6000, 10000].forEach(function(ms){',
    '    setTimeout(function(){',
    '      try {',
    '        var el = document.getElementById("map");',
    '        map.resize();',
    '        if (ms === 6000 || ms === 10000) {',
    '          var cv = map.getCanvas();',
    '          var gl = map.painter && map.painter.context ? map.painter.context.gl : null;',
    '          post({type: "diag", w: el ? el.clientWidth : -1, h: el ? el.clientHeight : -1,',
    '            zoom: Math.round(map.getZoom() * 100) / 100, loaded: map.loaded(), idled: idled,',
    '            styleLoaded: map.isStyleLoaded(),',
    '            routePts: lastRoute ? lastRoute.length : -1, line: !!map.getLayer("route-line"),',
    '            markers: window.__mk === undefined ? -1 : window.__mk, pins: Object.keys(pins).length,',
    '            canvas: [cv ? cv.width : -1, cv ? cv.height : -1],',
    '            cssBox: [cv ? cv.clientWidth : -1, cv ? cv.clientHeight : -1],',
    '            lost: gl && gl.isContextLost ? gl.isContextLost() : "nogl",',
    '            frames: frames, rendered: rendered,',
    '            cvOpacity: cv ? getComputedStyle(cv).opacity : "na",',
    '            cvVis: cv ? getComputedStyle(cv).visibility : "na",',
    '            topAt: (function(){ var e = document.elementFromPoint(Math.round(cv.clientWidth/2), Math.round(cv.clientHeight/2)); return e ? (e.className || e.tagName) : "none"; })()});',
    // A canvas that has a size but never drew can usually be kicked by asking
    // for a frame again; it costs nothing when the map is already painting.
    '          if (cv && cv.width > 0) { map.triggerRepaint(); setTimeout(function(){ map.triggerRepaint(); }, 400); }',
    '        }',
    '      } catch (e) {}',
    '    }, ms);',
    '  });',
    '  setTimeout(function(){ if (!idled) fail("basemap never loaded"); }, 14000);',
    '  map.on("click", function(e){ post({type: "tap", lat: e.lngLat.lat, lng: e.lngLat.lng}); });',
    '} else if (!failed) { fail("maplibre missing"); }',
    'function onMessage(event){',
    '  var payload = event && event.data;',
    '  if (typeof payload !== "string" || failed) return;',
    '  var msg; try { msg = JSON.parse(payload); } catch (e) { return; }',
    '  if (!msg || !msg.type) return;',
    '  if (msg.type === "markers") setMarkers(msg.markers);',
    '  if (msg.type === "route") setRoute(msg.route, msg.ends !== false, msg.color, msg.casing);',
    '  if (msg.type === "route2") setRoute2(msg.route, msg.color);',
    '  if (msg.type === "fit") { lastFitRide = msg.ride !== false; fitTo(msg.points); }',
    // A camera the screen asks for by number: centre and zoom, eased so the
    // move is a glide and not a jump. Bounds fitting is not used for this.
    '  if (msg.type === "frame" && msg.center) {',
    '    lastFit = null;',
    '    map.easeTo({center: [msg.center.lng, msg.center.lat], zoom: msg.zoom, duration: 900, essential: true});',
    '    setTimeout(function(){ post({type:"framediag", zoom: Math.round(map.getZoom() * 100) / 100, want: msg.zoom}); }, 1150);',
    '  }',
    '  if (msg.type === "center" && msg.center) map.easeTo({center: [msg.center.lng, msg.center.lat], zoom: msg.zoom || map.getZoom(), duration: 400});',
    // Give the WebGL context back before the WebView goes away, so the next
    // screen that opens a map is not left without one.
    '  if (msg.type === "dispose") { try { map.remove(); } catch (e) {} }',
    '}',
    'window.addEventListener("message", onMessage);',
    'document.addEventListener("message", onMessage);',
    '</script></body></html>',
  ].join('\n');
}

// The fallback: the old Leaflet raster map, only used when WebGL is unavailable.
function buildLeafletHtml({ lat, lng, zoom, interactive, draggableId }) {
  return [
    '<!DOCTYPE html>',
    '<html lang="ar" dir="rtl"><head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />',
    '<link rel="stylesheet" href="' + LEAFLET_CSS + '" />',
    '<style>html,body{height:100%;margin:0;background:#F6F6F4}#map{position:absolute;inset:0}',
    '.leaflet-control-attribution{font-size:8px!important;background:transparent!important;color:rgba(20,20,24,.42)!important}',
    '.leaflet-control-attribution a{color:rgba(20,20,24,.48)!important}',
    '.leaflet-tile-pane{filter:grayscale(.35) brightness(1.06) contrast(1.02)}',
    PIN_CSS,
    '</style></head><body><div id="map"></div>',
    '<script src="' + LEAFLET_JS + '"></script>',
    '<script>',
    'function post(msg){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg)); }',
    'var map = L.map("map", {minZoom: 11, maxZoom: 18, zoomControl: false,',
    '  dragging: ' + (interactive ? 'true' : 'false') + ', scrollWheelZoom: false,',
    '  doubleClickZoom: ' + (interactive ? 'true' : 'false') + ', touchZoom: ' + (interactive ? 'true' : 'false') + '})',
    '  .setView([' + lat + ',' + lng + '], ' + zoom + ');',
    // A light grey raster basemap that needs no key and no account. CARTO's
    // light tiles now come back stamped "API KEY REQUIRED" in a WebView, and
    // plain OpenStreetMap tiles come back blank, so this is Esri's light grey.
    'L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",',
    '  {maxZoom: 16, attribution: \'&copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors\'}).addTo(map);',
    'var pins = {}; var routeCase = null, routeLine = null; var routeCase2 = null, routeLine2 = null; var routePoints = [], fitPoints = [];',
    'var VEHICLE_IMG = ' + JSON.stringify(VEHICLE_MARKER) + ';',
    'var DRAGGABLE = ' + JSON.stringify(draggableId || '') + ';',
    'function reportFeatures(){ post({type:"features",engine:"leaflet",zoom:map.getZoom(),pins:Object.keys(pins).length,vehicles:document.querySelectorAll("img.veh").length,headings:Array.from(document.querySelectorAll(".vehpin .ring")).filter(function(r){return r.style.display!=="none";}).length,routePts:routePoints.length}); }',
    'map.on("zoomend",function(){ Object.keys(pins).forEach(function(id){var m=pins[id], d=m._data;if (d && d.type==="driver") m.setIcon(pinIcon(d.type,d.heading,d.vehicle));}); reportFeatures(); });',
    'var DROP_HTML = ' + JSON.stringify(DROP_HTML) + ';',
    'function pinIcon(type, heading, vehicle){',
    '  if (type === "drop") return L.divIcon({className:"", iconSize:[30,30], iconAnchor:[15,28],',
    '    html: DROP_HTML});',
    '  if (type === "pickup") return L.divIcon({className:"", iconSize:[15,15], iconAnchor:[7.5,7.5], html:\'<div class="pickup"></div>\'});',
    '  if (type === "you") return L.divIcon({className:"", iconSize:[18,18], iconAnchor:[9,9], html:\'<div class="you"></div>\'});',
    '  if (type !== "driver") return L.divIcon({className:"",iconSize:[15,15],iconAnchor:[7.5,7.5],html:\'<div class="pin"></div>\'});',
    '  var size = map.getZoom() >= 15 ? 46 : 38;',
    '  var arrow = (typeof heading === "number" && isFinite(heading) && heading >= 0 && heading <= 360);',
    '  var root = document.createElement("div"); root.className="vehpin";',
    '  var ring = root.appendChild(document.createElement("div")); ring.className="ring";',
    '  ring.style.cssText="width:"+Math.round(size+28)+"px;height:"+Math.round(size+28)+"px;display:"+(arrow?"block":"none")+";transform:translate(-50%,-50%) rotate("+(arrow?heading:0)+"deg)";',
    '  var triangle = ring.appendChild(document.createElement("i")); var edge=Math.round(size/6);',
    '  triangle.style.cssText="border-width:0 "+edge+"px "+(edge*2)+"px;margin-left:"+(-edge)+"px";',
    '  var img=root.appendChild(document.createElement("img")); img.className="veh"; img.alt=""; img.src=VEHICLE_IMG[vehicle] || VEHICLE_IMG.tuktuk;',
    '  img.style.width=size+"px"; img.style.height=size+"px";',
    '  return L.divIcon({className:"",iconSize:[0,0],iconAnchor:[0,0],html:root});',
    '}',
    'function setMarkers(list){',
    '  var seen = {};',
    '  (list || []).forEach(function(m){',
    '    if (!m || typeof m.lat !== "number" || typeof m.lng !== "number") return;',
    '    seen[m.id] = true;',
    '    var existing = pins[m.id];',
    '    if (existing) { existing.setLatLng([m.lat, m.lng]); var prior=existing._data; var ring=existing.getElement().querySelector(".ring"); if(prior.type!==m.type || prior.vehicle!==m.vehicle) existing.setIcon(pinIcon(m.type,m.heading,m.vehicle)); else if(ring && prior.heading!==m.heading){var h=m.heading, valid=typeof h==="number" && isFinite(h) && h>=0 && h<=360; ring.style.display=valid?"block":"none"; if(valid) ring.style.transform="translate(-50%,-50%) rotate("+h+"deg)";} existing._data=m; return; }',
    '    var markerOpts = {icon: pinIcon(m.type || "driver", m.heading, m.vehicle)};',
    '    if (DRAGGABLE && m.id === DRAGGABLE) markerOpts.draggable = true;',
    '    var marker = L.marker([m.lat, m.lng], markerOpts).addTo(map);',
    '    if (DRAGGABLE && m.id === DRAGGABLE) {',
    '      marker.on("dragend", function(){ var p = marker.getLatLng(); post({type:"pinDrag", id:m.id, lat:p.lat, lng:p.lng}); });',
    '    }',
    '    marker.on("click", function(){ post({type:"markerTap", id: m.id, label: m.label, kind: m.type}); });',
    '    marker._data=m; pins[m.id] = marker;',
    '  });',
    '  Object.keys(pins).forEach(function(id){ if (!seen[id]) { map.removeLayer(pins[id]); delete pins[id]; } });',
    '  reportFeatures();',
    '}',
    'function setRoute(points, ends, color, casing){',
    '  var latlngs = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; })',
    '    .map(function(p){ return [p.lat, p.lng]; });',
    '  routePoints=latlngs;',
    '  if (latlngs.length < 2) {',
    '    if (routeCase) { map.removeLayer(routeCase); routeCase = null; }',
    '    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }',
    '    return;',
    '  }',
    '  if (!routeCase) routeCase = L.polyline(latlngs, {color:"#FFFFFF", weight:11, opacity:.96, lineCap:"round", lineJoin:"round", interactive:false}).addTo(map);',
    '  else routeCase.setLatLngs(latlngs);',
    '  if (!routeLine) routeLine = L.polyline(latlngs, {color:"#B0131A", weight:6, opacity:.98, lineCap:"round", lineJoin:"round", interactive:false}).addTo(map);',
    '  else routeLine.setLatLngs(latlngs);',
    '  routeLine.setStyle({color: color || "#B0131A"});',
    '  routeCase.setStyle({color: casing || "#FFFFFF"});',
    '  routeCase.bringToBack(); if(fitPoints.length) applyFit(); reportFeatures();',
    '}',
    'function setRoute2(points, color){',
    '  var latlngs = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; })',
    '    .map(function(p){ return [p.lat, p.lng]; });',
    '  if (latlngs.length < 2) {',
    '    if (routeCase2) { map.removeLayer(routeCase2); routeCase2 = null; }',
    '    if (routeLine2) { map.removeLayer(routeLine2); routeLine2 = null; }',
    '    return;',
    '  }',
    '  if (!routeCase2) routeCase2 = L.polyline(latlngs, {color:"#FFFFFF", weight:9, opacity:.9, lineCap:"round", lineJoin:"round", interactive:false}).addTo(map);',
    '  else routeCase2.setLatLngs(latlngs);',
    '  if (!routeLine2) routeLine2 = L.polyline(latlngs, {color:"#B0131A", weight:5, opacity:.9, lineCap:"round", lineJoin:"round", interactive:false}).addTo(map);',
    '  else routeLine2.setLatLngs(latlngs);',
    '  routeLine2.setStyle({color: color || "#B0131A"});',
    '  routeCase2.bringToBack();',
    '}',
    'function fitTo(points){',
    '  var list = (points || []).filter(function(p){ return p && typeof p.lat === "number" && typeof p.lng === "number"; });',
    '  if (!list.length) return; fitPoints=list; applyFit();',
    '}',
    'function applyFit(){',
    '  var pts=fitPoints.map(function(p){return [p.lat,p.lng];}).concat(routePoints);',
    '  if(pts.length===1){map.setView(pts[0],15);return;}',
    '  if(pts.length>1) map.fitBounds(L.latLngBounds(pts),{padding:[40,40],maxZoom:15});',
    '}',
    'function onMessage(event){',
    '  var payload = event && event.data; if (typeof payload !== "string") return;',
    '  var msg; try { msg = JSON.parse(payload); } catch (e) { return; }',
    '  if (!msg || !msg.type) return;',
    '  if (msg.type === "markers") setMarkers(msg.markers);',
    '  if (msg.type === "route") setRoute(msg.route, msg.ends !== false, msg.color, msg.casing);',
    '  if (msg.type === "route2") setRoute2(msg.route, msg.color);',
    '  if (msg.type === "fit") fitTo(msg.points);',
    '  if (msg.type === "center" && msg.center) map.setView([msg.center.lat, msg.center.lng], msg.zoom || map.getZoom());',
    '}',
    'window.addEventListener("message", onMessage);',
    'document.addEventListener("message", onMessage);',
    'map.whenReady(function(){ map.invalidateSize(); post({type:"ready"}); });',
    'setTimeout(function(){ map.invalidateSize(); }, 300);',
    '</script></body></html>',
  ].join('\n');
}

export default function LiveMap({
  center = FUWWAH,
  zoom = DEFAULT_ZOOM,
  markers = [],
  route = [],
  // The colour the line is drawn in. Red is the trip itself; the approach to
  // the customer is blue, so a rider never mistakes one leg for the other.
  routeColor = '#E8232B',
  // The journey's own road, drawn under the active one. While the captain is
  // on his way the rider sees his approach in blue and the way to the
  // destination in red at the same time.
  secondaryRoute = [],
  secondaryColor = '#E8232B',
  // The edge the active line is drawn on. A light edge lifts the blue approach
  // off the dark basemap; the trip keeps its dark one.
  routeCasing = '#0A0A0C',
  // Whether the route draws its own start dot and destination pin. The ride
  // screens already have labelled pickup/drop markers, so they turn this off.
  routeEnds = true,
  fit = [],
  // The camera normally holds still once it has framed the ride, so a car
  // moving around never yanks the view. A tracking screen can hand in a value
  // that changes as the car travels, and the camera re-frames when it does.
  fitSignature = '',
  // Whether the ride itself is part of the frame. While the captain is still far
  // the camera holds the two of them and the destination stays off the edge; as
  // he closes in the screen turns this on and the frame becomes the ride.
  fitRide = true,
  frame = null,
  onTap,
  onMarkerTap,
  height = 240,
  interactive = true,
  // Some screens only need a map they can rely on: a raster map is plain images,
  // so it draws on a phone whose WebView will not show a WebGL canvas.
  raster = false,
  // The marker a screen lets the person drag (the destination pin on the order
  // screen). The map reports where it landed instead of moving the prop itself.
  draggableMarker = null,
  onMarkerDrag,
  // Space the screen's own cards take from the map's edges, so the camera
  // centres on the part of the map the person can actually see.
  padding = null,
  style,
}) {
  const webRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [engine, setEngine] = useState(raster ? 'leaflet' : 'maplibre');
  // A WebView occasionally comes up without a working WebGL context, which
  // leaves a map that never paints a tile. One fresh mount fixes it, and a map
  // that never loads should not leave the person on a spinner forever.
  const [attempt, setAttempt] = useState(0);
  const retried = useRef(false);
  const retry = () => {
    if (retried.current) return;
    retried.current = true;
    setReady(false);
    setAttempt((value) => value + 1);
  };

  const initialCamera = useRef({lat:center.lat, lng:center.lng, zoom});
  const [features, setFeatures] = useState(null);
  // The heading the driver marker was handed, shown in the QA line so a device
  // capture can be pinned to one fixture sample instead of guessed from timing.
  const driverHeading = (() => {
    const driver = markers.find((marker) => marker && marker.type === 'driver');
    const value = driver && driver.heading;
    return typeof value === 'number' && isFinite(value) ? `hd${Math.round(value)}` : 'hdnull';
  })();
  const html = useMemo(
    () =>
      engine === 'maplibre'
        ? buildMaplibreHtml({ ...initialCamera.current, interactive, draggableId: draggableMarker, pad: padding })
        : buildLeafletHtml({ ...initialCamera.current, interactive, draggableId: draggableMarker }),
    [engine, interactive, draggableMarker, padding],
  );

  const send = (message) => {
    webRef.current?.postMessage(JSON.stringify(message));
  };

  useEffect(() => {
    if (ready) return undefined;
    const timer = setTimeout(() => {
      if (!ready) retry();
    }, 9000);
    return () => clearTimeout(timer);
  }, [ready, attempt]);

  useEffect(
    () => () => {
      try {
        webRef.current?.postMessage(JSON.stringify({ type: 'dispose' }));
      } catch {}
    },
    [],
  );

  useEffect(() => {
    if (!ready) return;
    send({ type: 'markers', markers });
  }, [ready, JSON.stringify(markers)]);

  useEffect(() => {
    if (!ready) return;
    send({ type: 'route', route, ends: routeEnds, color: routeColor, casing: routeCasing });
  }, [ready, JSON.stringify(route), routeEnds, routeColor, routeCasing]);

  useEffect(() => {
    if (!ready) return;
    send({ type: 'route2', route: secondaryRoute, color: secondaryColor });
  }, [ready, JSON.stringify(secondaryRoute), secondaryColor]);

  // Keep every driver in frame instead of leaving them outside a fixed zoom.
  // The fit is keyed on which markers exist, not on where they are, so drivers
  // moving around never yank the view while the customer is looking at it.
  const fitKey = useMemo(
    () => `${(fit || []).map((marker) => marker.id).sort().join(',')}|${fitSignature}|${fitRide ? 'ride' : 'both'}`,
    [JSON.stringify((fit || []).map((marker) => marker.id)), fitSignature, fitRide],
  );

  // A tracking screen can drive the camera itself: it hands in the centre and the
  // zoom, and the map glides there. No bounds fitting is involved.
  const frameRef = useRef({ zoom: null, lat: null, lng: null, at: 0 });
  useEffect(() => {
    if (!ready || !frame || !frame.center) return;
    const now = Date.now();
    const last = frameRef.current;
    const moved = last.lat == null
      ? Infinity
      : Math.abs(frame.center.lat - last.lat) + Math.abs(frame.center.lng - last.lng);
    const zoomChanged = last.zoom !== frame.zoom;
    // a band change always goes out; otherwise only a real move, and never more
    // often than about once a second, so the camera glides instead of twitching
    if (!zoomChanged && moved < 0.0006) return;
    if (!zoomChanged && now - last.at < 1200) return;
    frameRef.current = { zoom: frame.zoom, lat: frame.center.lat, lng: frame.center.lng, at: now };
    send({ type: 'frame', center: frame.center, zoom: frame.zoom });
  }, [ready, frame && frame.zoom, frame && frame.center && frame.center.lat, frame && frame.center && frame.center.lng]);

  useEffect(() => {
    if (!ready || !fitKey || frame) return;
    send({ type: 'fit', points: fit, ride: fitRide });
  }, [ready, fitKey, frame ? 'frame' : 'fit']);

  useEffect(() => {
    if (ready && !fitKey) send({type:'center',center,zoom});
  }, [ready, fitKey, center.lat, center.lng, zoom]);

  return (
    <View style={[styles.wrap, { height }, style]}>
      <WebView
        key={`${engine}:${attempt}`}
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
          if (payload.type === 'features') {
            setFeatures(payload);
            console.log('[map features]', JSON.stringify(payload));
          }
          if (payload.type === 'fitdiag') console.log('[map fit]', JSON.stringify(payload));
          if (payload.type === 'framediag') console.log('[map frame]', JSON.stringify(payload));
          // No WebGL in this WebView: fall back to the raster map rather than
          // show a black rectangle to the person holding the phone.
          if (payload.type === 'failed' && engine === 'maplibre') {
            setReady(false);
            setEngine('leaflet');
          }
          if (payload.type === 'diag') {
            console.log('[map diag]', JSON.stringify(payload));
            if (!payload.styleLoaded && !payload.loaded) retry();
          }
          if (payload.type === 'failed') console.log('[map failed]', payload.reason);
          if (payload.type === 'tap' && onTap) onTap({ lat: payload.lat, lng: payload.lng });
          if (payload.type === 'pinDrag' && onMarkerDrag) onMarkerDrag({ id: payload.id, lat: payload.lat, lng: payload.lng });
          if (payload.type === 'markerTap' && onMarkerTap) {
            onMarkerTap({ id: payload.id, label: payload.label, kind: payload.kind });
          }
        }}
      />
      {/* The map's own diagnostics stay in the log, not on the card: a debug
          line across the bottom of the map is clutter on a screen the person
          is reading, and it shipped on every frame until it was pulled. */}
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
    backgroundColor: '#F6F6F4',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  web: { flex: 1, backgroundColor: '#F6F6F4' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F6F6F4',
  },
});
