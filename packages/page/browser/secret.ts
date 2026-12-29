import { read, write } from './stored.ts'

const NAME = 'studio-secret'

export const keepSecret = (secret: string): boolean => write(NAME, secret)
export const isSecret = (name: string | null) => name === NAME

/** Shows Studio that a request comes from this page. Other addresses can't read it, while a cookie would reach them too. */
export const withSecret = (headers: Record<string, string> = {}): Record<string, string> => ({ ...headers, 'studio-secret': read<string>(NAME) ?? '' })
