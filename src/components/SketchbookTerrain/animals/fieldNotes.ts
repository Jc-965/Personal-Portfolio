import type { Creature } from './animalDefinitions.ts'

/** What an adult and a young animal of each species are called, in lower case. */
const NAMES: Record<Creature, readonly [string, string]> = {
  deer: ['deer', 'fawn'],
  capybara: ['capybara', 'capybara pup'],
  rabbit: ['rabbit', 'rabbit kit'],
  tasmanianDevil: ['Tasmanian devil', 'Tasmanian devil'],
  scotty: ['terrier', 'terrier'],
  bird: ['songbird', 'songbird'],
  fox: ['fox', 'fox'],
  squirrel: ['squirrel', 'squirrel'],
  goat: ['mountain goat', 'goat kid'],
  penguin: ['penguin', 'penguin chick'],
  tortoise: ['tortoise', 'tortoise'],
  heron: ['heron', 'heron'],
}

/** The name of an animal as it appears in a prompt, such as 'deer' or 'fawn'. */
export const nameOf = (type: Creature, young = false) => NAMES[type][young ? 1 : 0]
