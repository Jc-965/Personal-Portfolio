export const WORLDS = [
  { name: 'Cedar Lake', description: 'Pine forest, marsh and open meadow', sky: '#77aec2', light: '#ffcf91', stone: '#678195', trees: '#34735e', snow: 28 },
  { name: 'Copper Bend', description: 'Terraced mesas and a river oasis', sky: '#9ab9c1', light: '#ffbd79', stone: '#ba6444', trees: '#80853d', snow: 100 },
  { name: 'Glacier Pass', description: 'Snowfields and a glacial inlet', sky: '#709cd1', light: '#ffd9c4', stone: '#546a91', trees: '#275460', snow: 12 },
] as const

export type World = { kind: number; seed: number }
export const WATER_LEVEL = -.55
export const newWorld = (kind: number): World => ({ kind, seed: Math.floor(Math.random() * 99999) + 1 })

