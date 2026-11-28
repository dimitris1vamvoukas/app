/**
 * Time and price estimate. Pure functions only (no I/O) so every number can be tested and explained.
 *
 *   suggested price = total hours × (hourly rate for 2 men + truck + extra men × extra-man rate) + fixed fee
 *   total hours     = loading + travel between addresses + unloading, rounded up to the next quarter hour
 */
import type { Access } from "@/lib/validation/customer";

/** Cubic metres one mover loads per hour at a standard ground-floor house with a driveway. */
export const M3_PER_MAN_HOUR = 2.5;
/** Unloading is a bit faster than loading (no wrapping, no packing decisions). */
export const UNLOAD_SPEED_FACTOR = 1.25;
export const BILLING_INCREMENT_HOURS = 0.25;

export interface Truck {
  name: string;
  capacityM3: number;
}

/** Typical Australian removal trucks (usable cubic capacity). */
export const TRUCKS: Truck[] = [
  { name: "3 tonne truck", capacityM3: 16 },
  { name: "4.5 tonne truck", capacityM3: 25 },
  { name: "6 tonne truck", capacityM3: 35 },
  { name: "8 tonne truck", capacityM3: 45 },
  { name: "10 tonne truck", capacityM3: 55 },
];
/** Usable fraction of a truck once loaded (furniture never packs perfectly). */
export const PACKING_EFFICIENCY = 0.9;

export type SpecialType = "piano_upright" | "piano_grand" | "safe" | "pool_table" | "fragile" | "disassembly";

export function recommendTruck(maxM3: number): { truck: Truck; loads: number } {
  const needed = maxM3 / PACKING_EFFICIENCY;
  const fit = TRUCKS.find((t) => t.capacityM3 >= needed);
  if (fit) return { truck: fit, loads: 1 };
  const biggest = TRUCKS[TRUCKS.length - 1]!;
  return { truck: biggest, loads: Math.ceil(needed / biggest.capacityM3) };
}

export function recommendMen(expectedM3: number, specials: SpecialType[] = []): number {
  let men = expectedM3 <= 30 ? 2 : expectedM3 <= 55 ? 3 : 4;
  if (specials.includes("piano_grand") || specials.includes("pool_table")) men = Math.max(men, 4);
  else if (specials.includes("piano_upright") || specials.includes("safe")) men = Math.max(men, 3);
  return men;
}

/**
 * Multiplier on handling time for one address. 1 = ground floor house, driveway, ≤10 m carry.
 * Stairs dominate; a lift helps but is slower than walking straight out.
 */
export function accessFactor(a: Access | null | undefined): number {
  if (!a) return 1;
  let f = 1;
  const flights = a.lift ? 0 : Math.max(a.stairsFlights, a.floor);
  f += 0.1 * Math.min(flights, 10);
  if (a.lift && a.floor > 0) f += 0.1 + 0.02 * Math.min(a.floor, 20);
  f += { driveway: 0, street: 0.05, loading_dock: 0.1, none: 0.2 }[a.parking];
  if (a.carryMetres > 10) f += Math.min(0.4, ((a.carryMetres - 10) / 5) * 0.01);
  return Math.round(f * 1000) / 1000;
}

export function handlingHours(volumeM3: number, men: number, factor: number, speed = 1): number {
  if (volumeM3 <= 0) return 0;
  return (volumeM3 / (men * M3_PER_MAN_HOUR * speed)) * factor;
}

export function roundUpToIncrement(hours: number, inc = BILLING_INCREMENT_HOURS): number {
  return Math.ceil(hours / inc - 1e-9) * inc;
}

export interface Rates {
  hourlyRateCents: number; // 2 men + truck
  fixedFeeCents: number;
  extraManHourlyCents: number;
}

/** price = hours × (hourly + extra men × extra rate) + fixed fee. Cents, integers. */
export function priceCents(totalHours: number, men: number, rates: Rates): number {
  const extraMen = Math.max(0, men - 2);
  return Math.round(
    totalHours * (rates.hourlyRateCents + extraMen * rates.extraManHourlyCents) + rates.fixedFeeCents,
  );
}

export interface EstimateInput {
  volume: { expectedM3: number; minM3: number; maxM3: number; extraMinutes: number };
  originAccess: Access | null;
  destinationAccess: Access | null;
  travelMinutes: number;
  specials: SpecialType[];
  rates: Rates;
}

export interface Estimate {
  men: number;
  truck: string;
  truckCapacityM3: number;
  loads: number;
  hours: {
    load: number;
    travel: number;
    unload: number;
    extra: number;
    total: number;
    range: [number, number];
  };
  factors: { origin: number; destination: number };
  priceCents: number;
  priceRangeCents: [number, number];
  rates: Rates;
}

/** Wall-clock handling minutes for specials/dismantling are split across the crew (two people per task). */
function extraHours(extraMinutes: number, men: number) {
  return extraMinutes / 60 / Math.max(1, men / 2);
}

export function estimateMove(input: EstimateInput): Estimate {
  const men = recommendMen(input.volume.expectedM3, input.specials);
  const { truck, loads } = recommendTruck(input.volume.maxM3);
  const fo = accessFactor(input.originAccess);
  const fd = accessFactor(input.destinationAccess);
  const travel = (input.travelMinutes / 60) * (2 * loads - 1); // extra loads drive back and forth
  const extra = extraHours(input.volume.extraMinutes, men);
  const hoursFor = (m3: number) => {
    const load = handlingHours(m3, men, fo);
    const unload = handlingHours(m3, men, fd, UNLOAD_SPEED_FACTOR);
    return { load, unload, total: roundUpToIncrement(load + unload + travel + extra) };
  };
  const expected = hoursFor(input.volume.expectedM3);
  const low = hoursFor(input.volume.minM3).total;
  const high = hoursFor(input.volume.maxM3).total;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    men,
    truck: truck.name,
    truckCapacityM3: truck.capacityM3,
    loads,
    hours: {
      load: r2(expected.load),
      travel: r2(travel),
      unload: r2(expected.unload),
      extra: r2(extra),
      total: expected.total,
      range: [low, high],
    },
    factors: { origin: fo, destination: fd },
    priceCents: priceCents(expected.total, men, input.rates),
    priceRangeCents: [priceCents(low, men, input.rates), priceCents(high, men, input.rates)],
    rates: input.rates,
  };
}
