// The shape of the campus data in campusData.ts.
//
// Positions are in decimetres east and north of the campus centre, which is the origin that the CMUMaps dataset
// uses. A `Line` stores its first point as it is and every later point as the step from the one before, x then y.
// A `Spots` list stores every point as it is.

/** A polyline or a ring of points, delta coded. A ring leaves out the closing point. */
export type Line = number[]
/** Separate points as x, y pairs. */
export type Spots = number[]

export interface CampusBuilding {
  /** The building's code on CMUMaps, such as GHC. */
  code: string
  name: string
  /** Storeys above the lowest ground at the building. */
  floors: number
  /** The outer wall first. A later ring inside it is a courtyard, and one outside it is another part. */
  rings: Line[]
  /** The entrances that CMUMaps lists. */
  doors: Spots
}

/** A building around the campus, from OpenStreetMap. */
export interface ContextBuilding {
  floors: number
  /** 0 is a block, 1 a house, 2 a church, 3 a glasshouse, and 4 a parking deck. */
  kind: number
  rings: Line[]
  name?: string
}

export interface CampusRoad {
  /** 3 is an avenue, 2 a main street, 1 a side street, and 0 a service drive. */
  rank: number
  line: Line
  name?: string
  bridge?: 1
  tunnel?: 1
}

export interface CampusPath {
  line: Line
  steps?: 1
  bridge?: 1
  name?: string
}

export interface CampusLawn {
  /** 0 is mown grass, 1 woodland, 2 a garden, and 3 parkland. */
  kind: number
  /** The outline first, then any holes in it. */
  rings: Line[]
  name?: string
}

/** Ground elevation on a square lattice. Row 0 is the southern row and the rows run west to east. */
export interface ElevationGrid {
  /** Position of the first sample in metres, and the spacing of the lattice in metres. */
  x: number
  y: number
  step: number
  nx: number
  ny: number
  /** Decimetres above sea level. The first value of a row is as it is and the rest are steps along the row. */
  heights: number[]
}

export interface CampusData {
  /** Where the data comes from, with the attribution that OpenStreetMap asks for. */
  source: string
  /** The centre of the sculptable square in metres, and the length of its side in metres. */
  frame: { x: number; y: number; span: number }
  buildings: CampusBuilding[]
  context: ContextBuilding[]
  roads: CampusRoad[]
  paths: CampusPath[]
  plazas: Line[]
  lawns: CampusLawn[]
  /** The outline of Gesling Stadium. */
  stadium: Line
  courts: { sport: string; turf: number; ring: Line }[]
  /** The outer and inner edges of the running track. */
  track: Line[]
  parking: Line[]
  water: Line[]
  rail: Line[]
  treeRows: Line[]
  walls: Line[]
  trees: Spots
  benches: Spots
  lamps: Spots
  racks: Spots
  tables: Spots
  phones: Spots
  flags: Spots
  stops: Spots
  art: { name: string; at: Spots }[]
  /** The summit of Flagstaff Hill. */
  peak: Spots
  /** The two ends of the Fence, and of the Pausch Bridge. */
  fence: Line
  bridge: Line
  /** The outline of the sculpture in the Kraus Campo. */
  campo: Line
  dem: { inner: ElevationGrid; outer: ElevationGrid }
}
