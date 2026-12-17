/** Market queries derived from state, used by reducers and the UI preview. */
import { QUALITY_PRICE_FACTOR_BP, unitMarketPrice } from '@tycoon/economy';
import { mustFind } from './errors';
import type { GameState, Unit } from './types';

/** Units of the same type currently listed for sale in the same district (excluding `exceptId`). */
export function unitsOnSale(state: GameState, unit: Unit): number {
  let count = 0;
  for (const other of Object.values(state.units)) {
    if (
      other.id !== unit.id &&
      other.status === 'listed' &&
      other.districtId === unit.districtId &&
      other.type === unit.type
    ) {
      count++;
    }
  }
  return count;
}

/** Current market value of a unit, with or without the saturation from competing listings. */
export function unitValue(state: GameState, unit: Unit, withSaturation: boolean): bigint {
  const district = mustFind(state.districts, unit.districtId, 'District');
  return unitMarketPrice({
    demand: district.demand[unit.type],
    netM2: unit.netM2,
    unitsOnSale: withSaturation ? unitsOnSale(state, unit) : 0,
    qualityFactorBp: QUALITY_PRICE_FACTOR_BP[unit.quality],
  });
}
