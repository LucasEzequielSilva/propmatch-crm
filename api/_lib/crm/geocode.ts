/**
 * POST geocode { street, street_number, locality, province } → { lat, lng, approximate } | { lat: null, lng: null }
 *
 * Coordenadas de una propiedad que no tiene pin cargado, para mandarlas a la
 * app PropMatch al sincronizar. Usa Nominatim (OpenStreetMap) respetando su
 * política: User-Agent genérico, sin datos personales, 1 pedido por segundo
 * por instancia y resultados en memoria. Solo para cuentas vinculadas a una
 * inmobiliaria, con tope por usuario.
 */
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireUser } from "../auth.js";
import { allowMethod, fail, json } from "../http.js";
import { authConfigured } from "../gcal/env.js";
import { addressQuery, localityQuery, parseGeocodeBody, parseNominatim, pickPoint, type NominatimHit } from "../../../shared/geocode.js";

const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const MIN_GAP_MS = 1100;
const PER_USER_PER_MIN = 60;
const CACHE_MAX = 2000;

const cache = new Map<string, NominatimHit | null>();
const hits = new Map<string, number[]>();
let queue: Promise<unknown> = Promise.resolve();
let lastCall = 0;

function overLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > PER_USER_PER_MIN;
}

/** De a uno y con un segundo de separación (política de uso de Nominatim). */
function lookup(q: string): Promise<NominatimHit | null> {
  if (cache.has(q)) return Promise.resolve(cache.get(q) ?? null);
  const run = queue.then(async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    const url = `${NOMINATIM}?format=jsonv2&addressdetails=1&limit=1&countrycodes=ar,uy&q=${encodeURIComponent(q)}`;
    const r = await fetch(url, { headers: { "User-Agent": "PropMatchBot", "Accept-Language": "es" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`nominatim_${r.status}`);
    const hit = parseNominatim(await r.json());
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(q, hit);
    return hit;
  });
  queue = run.catch(() => undefined);
  return run;
}

export async function geocode(req: VercelRequest, res: VercelResponse) {
  if (!allowMethod(req, res, "POST")) return;
  if (!authConfigured()) return fail(res, 503, "not_configured");
  const ctx = await requireUser(req, res);
  if (!ctx) return;
  if (!ctx.agencyId) return fail(res, 403, "forbidden");
  const input = parseGeocodeBody(req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});
  if (!input) return fail(res, 400, "bad_request");
  if (overLimit(ctx.userId)) return fail(res, 429, "rate_limited");
  try {
    const locality = await lookup(localityQuery(input));
    const q = addressQuery(input);
    const address = q ? await lookup(q) : null;
    const point = pickPoint(locality, address);
    json(res, 200, point ?? { lat: null, lng: null });
  } catch {
    fail(res, 502, "geocode_failed");
  }
}
