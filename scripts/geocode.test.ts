/**
 * Coordenadas para la app: piezas puras, sin red.
 * Correr con: npm run test:geocode
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { addressQuery, localityQuery, parseGeocodeBody, parseNominatim, pickPoint, streetLine } from "../shared/geocode.ts";

const base = { street: "Jaramillo", street_number: "2300", locality: "Nuñez", province: null };

test("parseGeocodeBody valida tipos, largos y campos de más", () => {
  assert.deepEqual(parseGeocodeBody({ ...base }), base);
  assert.equal(parseGeocodeBody({ ...base, locality: null }), null);
  assert.equal(parseGeocodeBody({ ...base, extra: 1 }), null);
  assert.equal(parseGeocodeBody({ ...base, street: "x".repeat(500) }), null);
  assert.equal(parseGeocodeBody({ ...base, street_number: 2300 }), null);
});

test("streetLine limpia la unidad funcional y descarta alturas inútiles", () => {
  assert.equal(streetLine({ ...base, street: "Miguel Cané - UF 10", street_number: "1000" }), "Miguel Cané 1000");
  assert.equal(streetLine({ ...base, street_number: "0" }), null);
  assert.equal(streetLine({ ...base, street_number: null }), null);
  assert.equal(streetLine({ ...base, street: "Barrio Septiembre", street_number: "100" }), null);
});

test("las consultas llevan barrio, provincia y país", () => {
  assert.equal(addressQuery(base), "Jaramillo 2300, Nuñez, Buenos Aires, Argentina");
  assert.equal(localityQuery({ ...base, province: "Córdoba" }), "Nuñez, Córdoba, Argentina");
});

test("parseNominatim descarta lo que cae fuera de Argentina y Uruguay", () => {
  assert.deepEqual(parseNominatim([{ lat: "-34.54", lon: "-58.46", address: { house_number: "2300" } }]), { lat: -34.54, lng: -58.46, exact: true });
  assert.deepEqual(parseNominatim([{ lat: "-34.54", lon: "-58.46", address: {} }]), { lat: -34.54, lng: -58.46, exact: false });
  assert.equal(parseNominatim([{ lat: "40.4", lon: "-3.7" }]), null);
  assert.equal(parseNominatim([]), null);
});

test("pickPoint usa la dirección solo con altura y cerca del barrio", () => {
  const center = { lat: -34.545, lng: -58.463 };
  assert.deepEqual(pickPoint(center, { lat: -34.55, lng: -58.47, exact: true }), { lat: -34.55, lng: -58.47, approximate: false });
  assert.deepEqual(pickPoint(center, { lat: -34.40, lng: -58.60, exact: true }), { ...center, approximate: true });
  assert.deepEqual(pickPoint(center, { lat: -34.55, lng: -58.47, exact: false }), { ...center, approximate: true });
  assert.equal(pickPoint(null, null), null);
});
