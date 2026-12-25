/** A country's map: province outlines, boxes for far-away provinces and district markers. */
export interface CountryMap {
  viewBox: { x: number; y: number; width: number; height: number };
  /** Frames [x, y, width, height] around provinces drawn away from their real place. */
  insets: readonly (readonly number[])[];
  /** [province id, SVG path, label x, label y]. */
  outlines: readonly (readonly [string, string, number, number])[];
  /** District markers per province: [district slug, x, y]. */
  points: Readonly<Record<string, readonly (readonly [string, number, number])[]>>;
}
