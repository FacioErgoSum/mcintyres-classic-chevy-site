import { EXTRA_LONG_USD, FREIGHT_ZONES, GROUND_FIRST_USD, LONG_FIRST_USD, type ShipClass } from './shipping';

// Names for the admin pages (safe to import from client components).
export const SHIP_NAME: Record<ShipClass, string> = { freight: 'Freight', long: 'Oversize ground', ground: 'Ground' };
export const SHIP_NOTE: Record<ShipClass, string> = {
  freight: `Truck freight, from $${FREIGHT_ZONES[0].usd} per order`,
  long: `Long box, $${LONG_FIRST_USD} first + $${EXTRA_LONG_USD} each extra`,
  ground: `Boxed, $${GROUND_FIRST_USD} first part`,
};
