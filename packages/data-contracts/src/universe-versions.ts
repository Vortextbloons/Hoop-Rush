export const UNIVERSE_STATE_SCHEMA_VERSION = 1 as const;
/**
 * Current synthetic draft-class generator version (starting-quality curve).
 * Drafts started under an older version keep generating under that curve:
 * the draft state stamps its version at creation, and saves predating the
 * stamp resolve to the previous version, so a scouted board never silently
 * rerolls when the generator is retuned.
 */
export const UNIVERSE_DRAFT_CLASS_VERSION = 'hot-seat-draft-class-v3' as const;
export const UNIVERSE_DRAFT_CLASS_VERSION_PREVIOUS = 'hot-seat-draft-class-v2' as const;
/**
 * The pre-audit generator (legacy attribute scale, pre-audit scouting fog).
 * Drafts already underway when the calibrated overhaul landed keep
 * generating and scouting under this version until they finish; saves
 * predating class versioning resolve to it.
 */
export const UNIVERSE_DRAFT_CLASS_VERSION_LEGACY = 'hot-seat-draft-class-v1' as const;
export const UNIVERSE_TRADE_DEADLINE_SLOT = 52 as const;
/** Standard (NBA) roster slots: every team carries 12-15 standard players. */
export const UNIVERSE_MIN_ROSTER_SIZE = 12 as const;
export const UNIVERSE_MAX_ROSTER_SIZE = 15 as const;
/** Two-way slots sit outside the standard count; a team may hold at most two. */
export const UNIVERSE_TWO_WAY_MAX = 2 as const;
/** Regular-season appearances a two-way player may make before rotation lockout. */
export const UNIVERSE_TWO_WAY_GAME_LIMIT = 50 as const;
/** A 10-day contract runs for ten regular-season slots after signing. */
export const UNIVERSE_TEN_DAY_SLOTS = 10 as const;
/** Consecutive 10-day stints one team may give a player in a season. */
export const UNIVERSE_TEN_DAY_MAX_CONSECUTIVE_STINTS = 2 as const;
/** Buyout discount a waived player accepts when the team negotiates a release. */
export const UNIVERSE_BUYOUT_DISCOUNT_RATE = 0.15 as const;
export const UNIVERSE_DRAFT_WORKOUT_LIMIT = 3 as const;
export const UNIVERSE_MAX_HISTORY_SEASONS = 60 as const;
/** Undrafted prospects generated beyond the 60 draft slots (UDFA pool). */
export const UNIVERSE_UDFA_POOL_SIZE = 15 as const;
/** Summer-league roster spots the user can fill from the class/UDFA pool. */
export const UNIVERSE_SUMMER_LEAGUE_INVITE_LIMIT = 10 as const;
/** Maximum UDFAs the user may sign to guaranteed roster spots after the draft. */
export const UNIVERSE_UDFA_SIGN_LIMIT = 3 as const;
