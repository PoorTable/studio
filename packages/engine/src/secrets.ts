import { basename } from 'node:path'

const NAMES = /^(?:\.env.*|\.netrc|_netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?|(?:credentials|secrets?)(?:\.(?:json|ya?ml|toml|ini|csv|txt))?|service[-_]?account.*\.json)$/i
const ENDINGS = /\.(?:pem|key|p8|p12|pfx|ppk|jks|keystore|kdbx?)$/i
/** Shows which names are needed, without what belongs there. */
const EXAMPLE = /\.(?:example|sample|template|dist)$/i

/** Whether a file has a name under which people keep keys and passwords. */
export function looksSecret(path: string): boolean {
  const name = basename(path)
  return !EXAMPLE.test(name) && (NAMES.test(name) || ENDINGS.test(name))
}
