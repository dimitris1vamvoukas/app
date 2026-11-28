import { describe, expect, it } from "vitest";
import {
  accessFactor,
  estimateMove,
  handlingHours,
  M3_PER_MAN_HOUR,
  priceCents,
  recommendMen,
  recommendTruck,
  roundUpToIncrement,
  UNLOAD_SPEED_FACTOR,
} from "@/lib/pricing/estimate";
import { haversineKm, mockRoute } from "@/lib/services/routes";
import { sydneyMorning } from "@/lib/analysis/estimate";
import type { Access } from "@/lib/validation/customer";

const rates = { hourlyRateCents: 15000, fixedFeeCents: 15000, extraManHourlyCents: 5500 };
const groundHouse: Access = {
  propertyType: "house",
  floor: 0,
  lift: false,
  stairsFlights: 0,
  parking: "driveway",
  carryMetres: 10,
  notes: "",
};

describe("price formula", () => {
  it("known case: 2 h load + 30 min travel + 1.5 h unload at $150/h + $150 fixed = $750", () => {
    const total = 2 + 0.5 + 1.5;
    expect(priceCents(total, 2, rates)).toBe(75000);
  });

  it("extra men are charged on top of the 2-men rate for every hour", () => {
    // 4 h × ($150 + 1 × $55) + $150 = $970
    expect(priceCents(4, 3, rates)).toBe(97000);
    // 4 h × ($150 + 2 × $55) + $150 = $1,190
    expect(priceCents(4, 4, rates)).toBe(119000);
  });

  it("never charges negative extra men", () => {
    expect(priceCents(1, 1, rates)).toBe(30000);
  });
});

describe("hours", () => {
  it("handling hours = m³ / (men × rate) × access factor", () => {
    // 10 m³, 2 men at 2.5 m³/man-hour = 2 h
    expect(handlingHours(10, 2, 1)).toBe(10 / (2 * M3_PER_MAN_HOUR));
    expect(handlingHours(10, 2, 1)).toBe(2);
    expect(handlingHours(10, 2, 1.5)).toBe(3);
    expect(handlingHours(0, 2, 1)).toBe(0);
  });

  it("rounds up to the next quarter hour", () => {
    expect(roundUpToIncrement(3.01)).toBe(3.25);
    expect(roundUpToIncrement(3)).toBe(3);
    expect(roundUpToIncrement(0.1)).toBe(0.25);
  });

  it("end to end: 10 m³ house to house, 30 min drive → 2 h load + 0.5 h + 1.6 h unload → 4.25 h", () => {
    const e = estimateMove({
      volume: { expectedM3: 10, minM3: 8.5, maxM3: 11.5, extraMinutes: 0 },
      originAccess: groundHouse,
      destinationAccess: groundHouse,
      travelMinutes: 30,
      specials: [],
      rates,
    });
    expect(e.men).toBe(2);
    expect(e.hours.load).toBe(2);
    expect(e.hours.travel).toBe(0.5);
    expect(e.hours.unload).toBe(1.6); // 2 / 1.25
    expect(e.hours.total).toBe(4.25);
    expect(e.priceCents).toBe(4.25 * 15000 + 15000);
    expect(e.hours.range[0]).toBeLessThanOrEqual(e.hours.total);
    expect(e.hours.range[1]).toBeGreaterThanOrEqual(e.hours.total);
    expect(e.truck).toBe("3 tonne truck");
    expect(UNLOAD_SPEED_FACTOR).toBe(1.25);
  });

  it("extra handling minutes (dismantling, piano) are added and shared by the crew", () => {
    const base = {
      volume: { expectedM3: 10, minM3: 10, maxM3: 10, extraMinutes: 0 },
      originAccess: groundHouse,
      destinationAccess: groundHouse,
      travelMinutes: 0,
      specials: [],
      rates,
    };
    const withExtra = estimateMove({ ...base, volume: { ...base.volume, extraMinutes: 60 } });
    expect(withExtra.hours.extra).toBe(1);
    expect(withExtra.hours.total - estimateMove(base).hours.total).toBe(1);
  });
});

describe("access", () => {
  it("ground floor house with a driveway is the baseline", () => {
    expect(accessFactor(groundHouse)).toBe(1);
    expect(accessFactor(null)).toBe(1);
  });
  it("stairs without a lift cost 10% per flight", () => {
    expect(accessFactor({ ...groundHouse, propertyType: "apartment", floor: 3, stairsFlights: 0 })).toBe(1.3);
    expect(accessFactor({ ...groundHouse, stairsFlights: 2 })).toBe(1.2);
  });
  it("a lift is cheaper than stairs but slower than ground level", () => {
    const lift = accessFactor({ ...groundHouse, floor: 3, lift: true });
    expect(lift).toBeCloseTo(1.16);
    expect(lift).toBeLessThan(accessFactor({ ...groundHouse, floor: 3 }));
  });
  it("parking and long carries add time", () => {
    expect(accessFactor({ ...groundHouse, parking: "street" })).toBe(1.05);
    expect(accessFactor({ ...groundHouse, parking: "none" })).toBe(1.2);
    expect(accessFactor({ ...groundHouse, carryMetres: 60 })).toBe(1.1);
    expect(accessFactor({ ...groundHouse, carryMetres: 500 })).toBe(1.4); // capped
  });
  it("load uses origin access and unload uses destination access", () => {
    const e = estimateMove({
      volume: { expectedM3: 10, minM3: 10, maxM3: 10, extraMinutes: 0 },
      originAccess: groundHouse,
      destinationAccess: { ...groundHouse, floor: 2 },
      travelMinutes: 0,
      specials: [],
      rates,
    });
    expect(e.factors).toEqual({ origin: 1, destination: 1.2 });
    expect(e.hours.load).toBe(2);
    expect(e.hours.unload).toBe(1.92);
  });
});

describe("crew and truck", () => {
  it.each([
    [10, 2],
    [30, 2],
    [31, 3],
    [55, 3],
    [56, 4],
  ])("%d m³ → %d men", (m3, men) => expect(recommendMen(m3)).toBe(men));

  it("heavy specials need a bigger crew", () => {
    expect(recommendMen(10, ["piano_upright"])).toBe(3);
    expect(recommendMen(10, ["safe"])).toBe(3);
    expect(recommendMen(10, ["piano_grand"])).toBe(4);
    expect(recommendMen(10, ["fragile"])).toBe(2);
  });

  it("picks the smallest truck that fits the upper volume with packing allowance", () => {
    expect(recommendTruck(14).truck.name).toBe("3 tonne truck"); // 14 / 0.9 = 15.6 ≤ 16
    expect(recommendTruck(15).truck.name).toBe("4.5 tonne truck"); // 16.7 > 16
    expect(recommendTruck(49).truck.name).toBe("10 tonne truck");
    expect(recommendTruck(80)).toEqual({ truck: expect.objectContaining({ capacityM3: 55 }), loads: 2 });
  });

  it("two loads mean the truck drives the route three times", () => {
    const e = estimateMove({
      volume: { expectedM3: 70, minM3: 60, maxM3: 80, extraMinutes: 0 },
      originAccess: groundHouse,
      destinationAccess: groundHouse,
      travelMinutes: 30,
      specials: [],
      rates,
    });
    expect(e.loads).toBe(2);
    expect(e.hours.travel).toBe(1.5);
  });
});

describe("routes", () => {
  it("mock route: Parramatta → Bondi ≈ 26 km by road, about 50 minutes", () => {
    const r = mockRoute(
      { address: "Parramatta", lat: -33.8136, lng: 151.0034 },
      { address: "Bondi Beach", lat: -33.8915, lng: 151.2767 },
    );
    expect(haversineKm({ lat: -33.8136, lng: 151.0034 }, { lat: -33.8915, lng: 151.2767 })).toBeCloseTo(
      26.8,
      0,
    );
    expect(r.distanceKm).toBeGreaterThan(30);
    expect(r.durationMinutes).toBeGreaterThan(45);
    expect(r.source).toBe("mock");
  });
  it("mock route without coordinates assumes a 12 km move", () => {
    expect(mockRoute({ address: "a" }, { address: "b" })).toEqual({
      distanceKm: 12,
      durationMinutes: 23,
      source: "mock",
    });
  });
  it("departure time is 8am Sydney time in both AEST and AEDT", () => {
    expect(sydneyMorning("2027-07-15").toISOString()).toBe("2027-07-14T22:00:00.000Z"); // AEST +10
    expect(sydneyMorning("2027-01-15").toISOString()).toBe("2027-01-14T21:00:00.000Z"); // AEDT +11
  });
});
