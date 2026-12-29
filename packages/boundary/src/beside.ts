import { extname, join } from 'node:path'

/** A program of this folder that runs as a process of its own. Its name ends in `.js` in the published package. */
export const beside = (name: string) => join(import.meta.dirname, name + extname(import.meta.filename))
