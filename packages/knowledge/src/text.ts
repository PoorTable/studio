// Lessons are untrusted text: they reach the terminal, the page and other agents.
const HIDDEN = /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cs}]|(?![\n\t])\p{Cc}/gu

/** Without characters that can't be seen or that steer a terminal. */
export function clean(text: string): string {
  return text.replace(/\r\n?|\u2028|\u2029/g, '\n').replace(HIDDEN, '').trim()
}

export const oneLine = (text: string): string => clean(text).replace(/\s+/g, ' ')
