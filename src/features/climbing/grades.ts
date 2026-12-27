export const GRADES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

/** The grades to offer first: a few below last time's hardest up to one above, plus anything already
 *  entered. All of them for someone with no saved session yet. */
export function gradesToShow(lastTop: number | undefined, entered: number[]): number[] {
  if (lastTop == null) return GRADES
  return GRADES.filter((g) => (g >= lastTop - 4 && g <= lastTop + 1) || entered.includes(g))
}
