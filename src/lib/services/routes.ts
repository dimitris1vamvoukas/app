import { env } from "@/lib/env";
import type { Place } from "@/lib/validation/customer";

export interface RouteResult {
  distanceKm: number;
  durationMinutes: number; // traffic-aware
  source: "google" | "mock";
}

export interface RoutesProvider {
  readonly kind: "google" | "mock";
  drive(origin: Place, destination: Place, departure?: Date): Promise<RouteResult | null>;
}

function waypoint(p: Place) {
  return p.lat != null && p.lng != null
    ? { location: { latLng: { latitude: p.lat, longitude: p.lng } } }
    : { address: p.address };
}

/** Google Routes API (computeRoutes) with TRAFFIC_AWARE routing. */
function googleRoutes(apiKey: string): RoutesProvider {
  return {
    kind: "google",
    async drive(origin, destination, departure) {
      const body: Record<string, unknown> = {
        origin: waypoint(origin),
        destination: waypoint(destination),
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        regionCode: "AU",
        units: "METRIC",
      };
      // The API rejects departure times in the past; only send future ones.
      if (departure && departure.getTime() > Date.now() + 60_000)
        body.departureTime = departure.toISOString();
      const res = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "routes.duration,routes.distanceMeters",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`routes ${res.status}`);
      const json = (await res.json()) as { routes?: { duration?: string; distanceMeters?: number }[] };
      const r = json.routes?.[0];
      if (!r?.duration || r.distanceMeters == null) return null;
      return {
        distanceKm: Math.round(r.distanceMeters / 100) / 10,
        durationMinutes: Math.round(parseFloat(r.duration) / 60),
        source: "google",
      };
    },
  };
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Mock: straight-line distance × 1.35 road factor at a traffic-adjusted 32 km/h for urban trips (55 km/h beyond
 * 40 km). Without coordinates it assumes a typical 12 km cross-suburb move.
 */
export function mockRoute(origin: Place, destination: Place): RouteResult {
  const km =
    origin.lat != null && origin.lng != null && destination.lat != null && destination.lng != null
      ? haversineKm({ lat: origin.lat, lng: origin.lng }, { lat: destination.lat, lng: destination.lng }) *
        1.35
      : 12;
  const speed = km > 40 ? 55 : 32;
  return {
    distanceKm: Math.round(km * 10) / 10,
    durationMinutes: Math.max(5, Math.round((km / speed) * 60)),
    source: "mock",
  };
}

const mockRoutes: RoutesProvider = {
  kind: "mock",
  async drive(origin, destination) {
    return mockRoute(origin, destination);
  },
};

export function routes(): RoutesProvider {
  const key = env().GOOGLE_MAPS_API_KEY;
  return key ? googleRoutes(key) : mockRoutes;
}
