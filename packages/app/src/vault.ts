import { safeStorage } from 'electron'
import type { Vault } from './keys.ts'

/** How Chromium marks what it encrypted with a password that is the same everywhere. On a Mac, the same mark stands for the keychain. */
const KNOWN_TO_ALL = 'v10'
const isLinux = process.platform === 'linux'

/** The keychain on a Mac, and the desktop's key store on Linux. It isn't touched before there's a key. */
export const systemVault: Vault = {
  async lock(text) {
    if (isLinux && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())) return null
    if (!await safeStorage.isAsyncEncryptionAvailable()) return null
    const locked = await safeStorage.encryptStringAsync(text)
    return isLinux && locked.subarray(0, 3).toString() === KNOWN_TO_ALL ? null : locked
  },
  unlock: async (locked) => (await safeStorage.decryptStringAsync(locked)).result,
}

/** For `--no-keychain`: keys last until Studio quits, and the system's store is never asked. `try-app` starts Studio like this. */
export const noVault: Vault = {
  lock: async () => null,
  unlock: async () => { throw new Error('Studio was started without the system\'s key store.') },
}
