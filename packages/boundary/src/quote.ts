/** Joins arguments into one command line that a POSIX shell splits back into exactly the same arguments. */
export function shellQuote(args: string[]): string {
  return args.map((arg) => `'${arg.replaceAll("'", `'\\''`)}'`).join(' ')
}
