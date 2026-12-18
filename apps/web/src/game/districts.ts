/** Display helpers for districts: accent colours and map shapes. */
import { DEFAULT_DISTRICT_COLOR, DISTRICT_SHAPES } from '../assets/placeholder/istanbul-map';

/** Accent colour of a district. */
export function districtColor(districtId: string): string {
  return DISTRICT_SHAPES[districtId]?.color ?? DEFAULT_DISTRICT_COLOR;
}
