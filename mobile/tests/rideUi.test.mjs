import test from 'node:test';
import assert from 'node:assert/strict';
import { activeRideFor, bookingStep, normalizeDigits } from '../src/lib/rideUi.js';

test('Arabic keypad input preserves phone and fare digits', () => {
  assert.equal(normalizeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(normalizeDigits('۱2۳'), '123');
});

test('a trip in progress takes priority over pending and past rides', () => {
  const rides = ['completed', 'cancelled', 'requested', 'started'].map(status => ({ status }));
  assert.equal(activeRideFor(rides), rides[3]);
  assert.equal(activeRideFor(rides.slice(0, 3)), rides[2]);
  assert.equal(activeRideFor(rides.slice(0, 2)), undefined);
});

test('a request needs an explicit pickup and a distinct destination in either order', () => {
  const pickup = { lat: 31, lng: 30 };
  const drop = { lat: 31.01, lng: 30 };
  assert.equal(bookingStep(null, null), 'pickup');
  assert.equal(bookingStep(null, drop), 'pickup');
  assert.equal(bookingStep(pickup, null), 'destination');
  assert.equal(bookingStep(pickup, { ...pickup }), 'same');
  assert.equal(bookingStep(pickup, drop), 'ready');
});

test('booking and routing agree when the destination pin is next to the pickup', () => {
  const pickup = { lat: 31, lng: 30 };
  assert.equal(bookingStep(pickup, { ...pickup, lat: 31.00001 }), 'same');
  assert.equal(bookingStep(pickup, { ...pickup, lat: 31.0002 }), 'ready');
});
