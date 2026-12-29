/**
 * Durations the Journey's view (useRolesView) and its stage (RolesStage) share. They are here, outside the stage,
 * so the section can wait on them without loading the stage's three.js chunk.
 */

/** Milliseconds a world takes to fly from its row's slot to the journey page, and back. */
export const FLIGHT_MS = 900
/** Milliseconds the world's parts take, after a flight, to move between the row's arrangement and the story's. */
export const SETTLE_MS = 1300
/**
 * Milliseconds into an opening flight at which the page changes to the journey. The home content has faded out by
 * then, and the flight has all but settled, so the change's layout work falls where little moves.
 */
export const DEPART_MS = 560
/** Milliseconds the home content takes to fade when no world flies, before the page changes. */
export const FADE_MS = 380
/** Milliseconds into a closing flight at which the page changes back, once the journey's copy has faded. */
export const RETURN_MS = 260
/** Milliseconds a journey dissolves into glyphs, with its copy fading, before a switch to another role. */
export const LEAVE_MS = 450
/** Milliseconds a world takes to form from glyphs: a role's journey after a switch, and a row's world on first show. */
export const FORM_MS = 1100
