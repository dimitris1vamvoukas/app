import "server-only";
import { env } from "@/lib/env";

export interface PlaceSuggestion {
  placeId: string;
  description: string;
}

export interface PlaceDetails {
  placeId: string;
  address: string;
  lat: number;
  lng: number;
}

export interface PlacesProvider {
  readonly kind: "google" | "mock";
  autocomplete(input: string, sessionToken: string): Promise<PlaceSuggestion[]>;
  details(placeId: string, sessionToken: string): Promise<PlaceDetails | null>;
}

/** Google Places API (New), restricted to Australia. The key stays on the server. */
function googlePlaces(apiKey: string): PlacesProvider {
  return {
    kind: "google",
    async autocomplete(input, sessionToken) {
      const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey },
        body: JSON.stringify({ input, sessionToken, includedRegionCodes: ["au"], languageCode: "en-AU" }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`places autocomplete ${res.status}`);
      const json = (await res.json()) as {
        suggestions?: { placePrediction?: { placeId: string; text?: { text: string } } }[];
      };
      return (json.suggestions ?? [])
        .map((s) => s.placePrediction)
        .filter((p): p is { placeId: string; text: { text: string } } => !!p?.placeId && !!p.text?.text)
        .slice(0, 5)
        .map((p) => ({ placeId: p.placeId, description: p.text.text }));
    },
    async details(placeId, sessionToken) {
      const url = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?sessionToken=${encodeURIComponent(sessionToken)}`;
      const res = await fetch(url, {
        headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "id,formattedAddress,location" },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const p = (await res.json()) as {
        id: string;
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
      };
      if (!p.formattedAddress || !p.location) return null;
      return {
        placeId: p.id,
        address: p.formattedAddress,
        lat: p.location.latitude,
        lng: p.location.longitude,
      };
    },
  };
}

/** Realistic Australian addresses for local dev and tests. */
export const MOCK_ADDRESSES: PlaceDetails[] = [
  { placeId: "mock-syd-1", address: "12 Church St, Parramatta NSW 2150", lat: -33.8136, lng: 151.0034 },
  { placeId: "mock-syd-2", address: "48 Oxford St, Paddington NSW 2021", lat: -33.8846, lng: 151.2268 },
  { placeId: "mock-syd-3", address: "7 Beach Rd, Bondi Beach NSW 2026", lat: -33.8915, lng: 151.2767 },
  { placeId: "mock-syd-4", address: "150 George St, Sydney NSW 2000", lat: -33.8615, lng: 151.2087 },
  { placeId: "mock-syd-5", address: "33 Victoria Rd, Ryde NSW 2112", lat: -33.8149, lng: 151.1043 },
  { placeId: "mock-syd-6", address: "21 Pacific Hwy, Hornsby NSW 2077", lat: -33.7041, lng: 151.0993 },
  { placeId: "mock-syd-7", address: "5 Crown St, Wollongong NSW 2500", lat: -34.4251, lng: 150.8931 },
  { placeId: "mock-syd-8", address: "88 King St, Newtown NSW 2042", lat: -33.8971, lng: 151.1793 },
  { placeId: "mock-mel-1", address: "10 Acland St, St Kilda VIC 3182", lat: -37.8676, lng: 144.9786 },
  { placeId: "mock-mel-2", address: "200 Bourke St, Melbourne VIC 3000", lat: -37.8136, lng: 144.9654 },
  { placeId: "mock-mel-3", address: "45 Sydney Rd, Brunswick VIC 3056", lat: -37.7667, lng: 144.9605 },
  { placeId: "mock-bne-1", address: "9 Boundary St, West End QLD 4101", lat: -27.4818, lng: 153.0121 },
  { placeId: "mock-bne-2", address: "120 Queen St, Brisbane City QLD 4000", lat: -27.4698, lng: 153.0251 },
  { placeId: "mock-per-1", address: "14 Hay St, Perth WA 6000", lat: -31.9535, lng: 115.8605 },
  { placeId: "mock-adl-1", address: "30 Rundle Mall, Adelaide SA 5000", lat: -34.9228, lng: 138.6007 },
  { placeId: "mock-cbr-1", address: "2 Northbourne Ave, Braddon ACT 2612", lat: -35.2735, lng: 149.1331 },
];

const mockPlaces: PlacesProvider = {
  kind: "mock",
  async autocomplete(input) {
    const q = input.toLowerCase().trim();
    if (q.length < 2) return [];
    const words = q.split(/\s+/);
    return MOCK_ADDRESSES.filter((a) => words.every((w) => a.address.toLowerCase().includes(w)))
      .slice(0, 5)
      .map((a) => ({ placeId: a.placeId, description: a.address }));
  },
  async details(placeId) {
    return MOCK_ADDRESSES.find((a) => a.placeId === placeId) ?? null;
  },
};

export function places(): PlacesProvider {
  const key = env().GOOGLE_MAPS_API_KEY;
  return key ? googlePlaces(key) : mockPlaces;
}
