/** Errors a reducer raises when an action is not allowed in the current state. */
export type GameErrorCode =
  | 'NOT_FOUND'
  | 'NOT_FOR_SALE'
  | 'NOT_OWNED'
  | 'INSUFFICIENT_CASH'
  | 'SURVEY_PENDING'
  | 'PLOT_HAS_PROJECT'
  | 'INVALID_MIX'
  | 'MIX_TOO_LARGE'
  | 'UNIT_NOT_AVAILABLE'
  | 'UNIT_NOT_BUILT'
  | 'INVALID_INPUT'
  | 'OWNER_REFUSES'
  | 'NO_FLOOR_FOR_LAND_OFFER'
  | 'NO_DEFECT'
  | 'OPEN_DEFECT'
  | 'OFFICE_OPEN'
  | 'NO_OFFICE'
  | 'NOTHING_TO_SELL'
  | 'NO_BUYER_WAITING'
  | 'TALK_IN_PROGRESS'
  | 'NO_TALK'
  | 'LOAN_LIMIT'
  | 'NOT_ENOUGH_CREDIT'
  | 'POSITION_TAKEN'
  | 'NOT_UNDER_CONSTRUCTION'
  | 'SPEED_UP_LIMIT'
  | 'POSITION_LIMIT'
  | 'NOT_ENOUGH_HOLDINGS'
  | 'CHALLENGE_OVER'
  | 'TIER_LOCKED'
  | 'TIER_REQUIREMENTS'
  | 'INSUFFICIENT_GOLD'
  | 'AD_LIMIT'
  | 'ALREADY_OWNED'
  | 'SITE_NOT_ALLOWED'
  | 'CONTRACTING_BANNED'
  | 'NO_PROTEST'
  | 'NOT_BANNED'
  | 'ALREADY_USED'
  | 'RESEARCH_BUSY'
  | 'NOT_RESEARCHING'
  | 'HOLDING_NOT_READY'
  | 'UNIT_DAMAGED'
  | 'NOT_DAMAGED'
  | 'ALREADY_INSURED'
  | 'NOTHING_TO_INSURE'
  | 'IN_AUCTION'
  | 'NO_AUCTION'
  | 'BID_TOO_LOW'
  | 'NO_POACH'
  | 'NO_STATE_OFFER'
  | 'NOT_LATE'
  | 'DESK_FULL'
  | 'BACKS_LOANS'
  | 'WASTE_FULL';

export class GameError extends Error {
  readonly code: GameErrorCode;

  constructor(code: GameErrorCode, message: string) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

/** Returns the value or throws NOT_FOUND. */
export function mustFind<T>(record: Record<string, T>, id: string, what: string): T {
  const value = record[id];
  if (value === undefined) {
    throw new GameError('NOT_FOUND', `${what} ${id} not found`);
  }
  return value;
}
