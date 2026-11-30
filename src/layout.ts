/**
 * Centreline of the circuit: [x, z, y] in metres (y is height).
 *
 * A fictional ~2 km forest circuit modelled on the great Ardennes sequence:
 * a tight right-hand hairpin at the end of the start straight, a plunge
 * downhill into a left-right compression and a steep climb to a blind crest,
 * a long uphill straight, a chicane at the top of the hill, a descending
 * hairpin, a fast double-left, a chicane, a long flat-out return leg, and a
 * slow chicane back onto the straight. Inspired by Spa-Francorchamps; not a
 * replica of it.
 *
 * Points are listed in driving order; the loop is closed automatically.
 */
export const CENTRELINE: ReadonlyArray<readonly [number, number, number]> = [
  // Start / finish straight, climbing gently towards the hairpin.
  [0, 20, 2],
  [0, -40, 3.5],
  [0, -95, 4.5],
  // "La Source" — tight right hairpin.
  [3, -128, 5],
  [16, -146, 5],
  [35, -143, 5],
  [43, -124, 4.6],
  [45, -98, 3.4],
  // The plunge downhill.
  [49, -50, -1.5],
  [55, 0, -7.5],
  [60, 40, -12],
  // "Eau Rouge" compression, then "Raidillon" climbing to a blind crest.
  [64, 70, -14.5],
  [72, 92, -14],
  [83, 112, -12],
  [84, 134, -8.5],
  [78, 156, -4.5],
  [75, 182, -1.5],
  // "Kemmel" — long uphill straight.
  [78, 225, 2],
  [88, 300, 7],
  [100, 375, 12],
  [110, 432, 15],
  // "Les Combes" — chicane at the top of the hill.
  [122, 458, 16],
  [141, 467, 16],
  [153, 488, 15.5],
  // "Malmedy" and down to the hairpin.
  [155, 520, 14],
  [151, 552, 12],
  [161, 586, 9],
  // "Rivage" — descending right hairpin.
  [174, 612, 7],
  [165, 634, 5.5],
  [142, 632, 4],
  [128, 612, 3],
  // "Pouhon" — fast double left, downhill.
  [114, 588, 1],
  [90, 582, -2],
  [66, 598, -5.5],
  [55, 630, -8],
  // "Fagnes" chicane.
  [60, 672, -10],
  [47, 698, -11.5],
  [50, 726, -12.5],
  // "Stavelot" — right, at the bottom of the valley.
  [41, 760, -13.5],
  [20, 785, -14],
  [-10, 790, -14],
  [-35, 774, -13.5],
  // "Blanchimont" — the long flat-out return, with fast kinks.
  [-50, 738, -13],
  [-60, 650, -11],
  [-56, 550, -8.5],
  [-66, 450, -6],
  [-58, 350, -3.5],
  [-52, 250, -1.5],
  [-46, 175, 0],
  // Bus-stop chicane onto the straight.
  [-42, 140, 0.6],
  [-32, 112, 1.2],
  [-18, 96, 1.6],
  [-6, 76, 1.9],
  [-1, 50, 2],
];

export const ROAD_HALF_WIDTH = 7;
export const RUNOFF = 6;
export const BARRIER_OFFSET = ROAD_HALF_WIDTH + RUNOFF;

/** Fractions of the lap where each sector gantry sits. */
export const SECTOR_MARKS = [0.0, 0.3, 0.55] as const;

/** Fraction of the lap where the LED canopy straddles the track. */
export const CANOPY_AT = 0.86;
