/** Raised when the spine refuses a move. The message always says why. */
export class Refused extends Error {
  override readonly name = "Refused";
}
