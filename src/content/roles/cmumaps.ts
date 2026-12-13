import type { RoleStory } from '../../components/roles/types.ts'

export const CMUMAPS: RoleStory = {
  id: 'cmumaps',
  acts: [
    {
      key: 'arrival',
      span: 1.4,
      lines: [
        'CMUMaps',
        'Data & Software Engineer',
        'CMUMaps is Carnegie Mellon’s campus navigation platform for locating buildings, floors, and entrances. Its map depends on accurate building geometry and facility data.',
      ],
      callouts: [],
    },
    {
      key: 'work',
      span: 2.6,
      eyebrow: 'geospatial data processing',
      lines: [
        'Developed the Python geospatial ETL pipeline behind the map, which parses more than 15,000 OpenStreetMap nodes and ArcGIS facility records into building footprints, floor counts, and entrances for 74 campus buildings.',
        'The pipeline converts facility floor-plan SVGs to GeoJSON and pairs each OpenStreetMap entrance with the nearest floor-plan node on every level.',
      ],
      readout: ['Building footprints', 'Floor counts', 'Entrance coordinates'],
      callouts: [
        { text: 'Hover over a building to see its name', anchor: 'campus' },
      ],
    },
    {
      key: 'impact',
      span: 1.6,
      eyebrow: 'campus navigation infrastructure',
      lines: [
        'The pipeline publishes its output to AWS S3, supplying the building geometry and entrance data that CMUMaps serves to more than 12,000 users.',
      ],
      callouts: [],
    },
  ],
  restLocal: [0.62, 0.88, 0.92],
  // One label per building, in campus.json order. Wings that share a name carry their code's number.
  panels: ['Scott Hall', 'Mellon Institute', 'Porter Hall', 'Scaife Hall', 'Hamerschlag Hall', 'Wean Hall', 'Newell-Simon Hall', 'Hunt Library', 'Cohon University Center', 'Purnell Center for the Arts', 'Doherty Hall', 'Warner Hall', 'Cyert Hall', 'Roberts Engineering Hall', 'Baker Hall', 'Facilities Management Services Building', 'Collaborative Innovation Center', 'Hamburg Hall', 'Smith Hall', 'College of Fine Arts', 'Posner Hall', 'Margaret Morrison Carnegie Hall', 'Donner House', 'West Wing', 'Resnik House', 'Boss House', 'McGill House', 'Hamerschlag House', 'Scobell House', 'Welch House', 'Henderson House', 'Spirit House', 'Woodlawn Apartments', 'Roselawn Terrace 3', 'Roselawn Terrace 1', 'Roselawn Terrace 2', 'Margaret Morrison Apartments Greek Housing', 'Stever House', 'Mudge House', 'Gates & Hillman Centers', 'Greek Quad 1', 'Greek Quad 3', 'Greek Quad 2', 'Greek Quad 4', 'Alumni House', 'Greek Quad 5', 'Greek Quad 6', 'Bramer House', '4516 Henry (UTDC)', '300 S. Craig (Police)', '4616 Henry', 'Whitfield Hall', '407 S. Craig', '4615 Forbes (CTTEC)', 'Fairfax Apartments', '417 S. Craig', '205 S. Craig', '620 Henry', 'WQED Building', 'Morewood Gardens', 'Neville Apartments', 'Fifth Neville Apartments', 'Clyde House', 'Highlands Apartments', '4721 Fifth Ave (CDFD)', 'Tepper Building', 'Residence on Fifth', 'TCS Hall', 'Ansys Hall', 'Morewood E-Tower', 'Hall of the Arts', 'Fifth and Clyde House', 'Forbes Beeler Apartments'],
  // Cream card glyphs as the model forms.
  look: { tint: [0.86, 0.79, 0.62] },
  links: [],
  credit: 'Map data © OpenStreetMap contributors',
  poster: {
    src: '/roles/cmumaps/poster.webp',
    alt: 'A cut-paper model of Carnegie Mellon’s campus on a green cutting mat: buildings stacked from card layers, one per floor, on grey card streets and green card lawns, with red map pins at the entrances and a craft knife and a steel ruler beside it',
  },
  scene: () => import('../../components/roles/worlds/cmumaps.ts'),
}
