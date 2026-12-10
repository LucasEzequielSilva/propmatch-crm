/**
 * Geocodificación de la dirección de una propiedad, para que llegue a la app
 * PropMatch con `lat`/`lng`. Piezas puras (sin red): las usa el servidor
 * (api/_lib/crm/geocode.ts, que le pega a Nominatim de OpenStreetMap).
 */

export interface GeocodeInput {
  street: string | null;
  street_number: string | null;
  locality: string | null;
  province: string | null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

const MAX_LEN = 120;

const str = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.length <= MAX_LEN ? s : null;
};

/** Valida el cuerpo del pedido. Sin barrio no se geocodifica (no hay contra qué comparar). */
export function parseGeocodeBody(body: Record<string, unknown>): GeocodeInput | null {
  const allowed = new Set(["street", "street_number", "locality", "province"]);
  if (Object.keys(body).some((k) => !allowed.has(k))) return null;
  for (const k of allowed) if (body[k] != null && str(body[k]) === null) return null;
  const input = { street: str(body.street), street_number: str(body.street_number), locality: str(body.locality), province: str(body.province) };
  return input.locality ? input : null;
}

/** "Miguel Cané - UF 10" → "Miguel Cané"; altura 0 o vacía no sirve. */
export function streetLine(input: GeocodeInput): string | null {
  const street = input.street?.replace(/\s+[-–]\s+.*$/, "").replace(/\bUF\b.*$/i, "").trim();
  const number = Number(input.street_number?.match(/^\d{1,5}$/)?.[0] ?? 0);
  if (!street || !number || /^(barrio|casa|lote|acceso|ruta|autop|km)\b/i.test(street)) return null;
  return `${street} ${number}`;
}

const region = (input: GeocodeInput) => `${input.province ?? "Buenos Aires"}, Argentina`;

export const localityQuery = (input: GeocodeInput) => `${input.locality}, ${region(input)}`;

export function addressQuery(input: GeocodeInput): string | null {
  const line = streetLine(input);
  return line ? `${line}, ${input.locality}, ${region(input)}` : null;
}

/** Argentina y Uruguay: lo que caiga afuera es un error de geocodificación. */
export function inRegion({ lat, lng }: LatLng): boolean {
  return lat > -55.5 && lat < -21.5 && lng > -73.6 && lng < -53;
}

export interface NominatimHit extends LatLng {
  /** Solo con altura encontrada el punto es la dirección; si no, es la calle entera o la zona. */
  exact: boolean;
}

export function parseNominatim(json: unknown): NominatimHit | null {
  const first = Array.isArray(json) ? (json[0] as Record<string, unknown> | undefined) : undefined;
  if (!first) return null;
  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !inRegion({ lat, lng })) return null;
  const address = first.address as Record<string, unknown> | undefined;
  return { lat, lng, exact: typeof address?.house_number === "string" };
}

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** Más lejos que esto del centro del barrio, la dirección se descarta (calle homónima en otra zona). */
export const MAX_KM_FROM_LOCALITY = 4;

/**
 * Punto final: la dirección si se encontró con altura y cae cerca del barrio;
 * si no, el centro del barrio (aproximado).
 */
export function pickPoint(locality: LatLng | null, address: NominatimHit | null): (LatLng & { approximate: boolean }) | null {
  if (address?.exact && (!locality || distanceKm(locality, address) <= MAX_KM_FROM_LOCALITY)) {
    return { lat: address.lat, lng: address.lng, approximate: false };
  }
  return locality ? { lat: locality.lat, lng: locality.lng, approximate: true } : null;
}
