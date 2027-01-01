// Builds Studio as an app for this computer into the folder `build`: node scripts/build-app.ts [options]
//
//   --version VERSION
//   --identity NAME   Signs with this certificate, such as "Developer ID Application: …". Without it, the app
//                     is signed only so that macOS starts it here. Other Macs then warn about it.
//   --bundle-id ID    What macOS knows the app by. It must never change once people use the app.
//   --no-image        Leaves out the file to pass on, which takes the most time.
//   --platform darwin|linux, --arch arm64|x64   For another computer than this one.
import { FuseV1Options, FuseVersion, flipFuses } from '@electron/fuses'
import { packager } from '@electron/packager'
import { execFileSync, spawnSync } from 'node:child_process'
import { cp, mkdir, readFile, rename, rm, stat, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { compileInto, ROOT, writeJson } from './compile.ts'
import { putNode } from './node-download.ts'

const { values } = parseArgs({
  options: {
    version: { type: 'string', default: '0.1.0' }, identity: { type: 'string' }, 'no-image': { type: 'boolean', default: false }, 'bundle-id': { type: 'string', default: 'local.studio.app' },
    platform: { type: 'string', default: process.platform }, arch: { type: 'string', default: process.arch },
  },
})
const { version, identity, platform, arch } = values
if ((platform !== 'darwin' && platform !== 'linux') || (arch !== 'arm64' && arch !== 'x64')) throw new Error('Studio is an app for macOS and Linux, on arm64 and x64.')
const isMac = platform === 'darwin'
const BUILD = join(ROOT, 'build')
const PARTS = join(BUILD, 'app-parts')
const [engine, window] = [join(PARTS, 'studio'), join(PARTS, 'window')]
const { devDependencies } = JSON.parse(await readFile(join(ROOT, 'packages/app/package.json'), 'utf8')) as { devDependencies: Record<string, string> }

// Finder writes into folders that it shows, also while they are being removed.
const removeParts = () => rm(PARTS, { recursive: true, force: true, maxRetries: 5 })
await removeParts()
await compileInto(join(engine, 'node_modules'), version)
await copyLocked(join(engine, 'node_modules'))

// What runs in Electron itself. It needs no package of others.
await cp(join(engine, 'node_modules/@studio/app/src'), window, { recursive: true })
await rm(join(window, 'engine.js'))
await writeJson(join(window, 'package.json'), { name: 'studio', productName: 'Studio', version, license: 'MIT', type: 'module', main: 'main.js' })

const [packed] = await packager({
  dir: window, out: PARTS, name: 'Studio', platform, arch, electronVersion: devDependencies.electron!, appVersion: version, appBundleId: values['bundle-id'],
  appCategoryType: 'public.app-category.developer-tools', appCopyright: 'MIT', executableName: isMac ? 'Studio' : 'studio',
  icon: join(ROOT, 'packages/app/icon/icon.icns'), extraResource: [engine, join(ROOT, 'packages/app/icon/icon.png')],
  asar: true, prune: false, overwrite: true, quiet: true,
  afterExtract: [async ({ buildPath }) => {
    await switchOff(join(buildPath, isMac ? 'Electron.app' : 'electron'))
    // Here, because the packager would turn the links in Node's folder into ones to this computer.
    await putNode(join(buildPath, isMac ? 'Electron.app/Contents/Resources' : 'resources', 'node'), join(BUILD, 'downloads'), `${platform}-${arch}`)
    for (const [from, name] of [[ROOT, 'LICENSE'], [ROOT, 'NOTICE'], [buildPath, 'LICENSE'], [buildPath, 'LICENSES.chromium.html']] as const) {
      await cp(join(from, name), join(buildPath, isMac ? 'Electron.app/Contents/Resources' : 'resources', 'licences', from === ROOT ? 'studio' : 'electron', name))
    }
  }],
  ...(isMac && {
    // Electron's own texts for the camera and the like. Studio asks for none of them.
    afterCopyExtraResources: [({ buildPath }) => {
      for (const what of ['Camera', 'Microphone', 'AudioCapture', 'BluetoothAlways', 'BluetoothPeripheral']) {
        spawnSync('plutil', ['-remove', `NS${what}UsageDescription`, join(buildPath, 'Studio.app/Contents/Info.plist')], { stdio: 'ignore' })
      }
    }],
    osxSign: {
      identity: identity ?? '-', identityValidation: identity !== undefined, continueOnError: false, preAutoEntitlements: false, preEmbedProvisioningProfile: false,
      // Node comes signed by the people who make it, with the rights that it needs.
      ignore: (path) => path.includes('/Contents/Resources/node/'),
      // Apple's stricter rules refuse parts that no certificate stands for.
      optionsForFile: () => ({ hardenedRuntime: identity !== undefined, entitlements: ['com.apple.security.cs.allow-jit'], ...(identity === undefined && { timestamp: 'none' }) }),
    },
  }),
})
if (!packed) throw new Error('The packager made nothing.')

const [result, download] = isMac ? await forMac(packed) : await forLinux(packed)
await removeParts()
console.log(`Studio is in ${result}`)
if (download) console.log(`To pass on: ${download} (${Math.round((await stat(download)).size / 1e6)} MB)`)

/** Without these, a variable or an option can't turn the app into something else. */
async function switchOff(program: string): Promise<void> {
  await flipFuses(program, {
    version: FuseVersion.V1,
    strictlyRequireAllFuses: true,
    resetAdHocDarwinSignature: false,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    // The page's cookie ends with the engine, so the keychain isn't asked for it.
    [FuseV1Options.EnableCookieEncryption]: false,
    [FuseV1Options.WasmTrapHandlers]: true,
  })
}

/** Copies the packages of others as `package-lock.json` has them, without those for developers. */
async function copyLocked(modules: string): Promise<void> {
  const { packages } = JSON.parse(await readFile(join(ROOT, 'package-lock.json'), 'utf8')) as { packages: Record<string, { dev?: boolean; link?: boolean }> }
  for (const [path, { dev, link }] of Object.entries(packages)) {
    if (dev || link || !path.includes('node_modules/')) continue
    // One that only a single part uses lies in that part.
    const [, part, rest] = /^packages\/([^/]+)\/node_modules\/(.+)$/.exec(path) ?? []
    const to = part ? join(modules, '@studio', part, 'node_modules', rest!) : join(modules, path.slice('node_modules/'.length))
    await cp(join(ROOT, path), to, { recursive: true, filter: (from) => !/\/(srt-win|node_modules)$/.test(from) || from === join(ROOT, path) })
  }
}

async function forMac(folder: string): Promise<[string, string?]> {
  const app = join(BUILD, 'Studio.app')
  await rm(app, { recursive: true, force: true })
  await rename(join(folder, 'Studio.app'), app)
  execFileSync('codesign', ['--verify', '--deep', '--strict', app])
  if (values['no-image']) return [app]
  // The disk image shows the app next to the folder that it belongs in.
  const inside = join(PARTS, 'image')
  await mkdir(inside)
  execFileSync('cp', ['-Rc', app, inside])
  await symlink('/Applications', join(inside, 'Applications'))
  const image = join(BUILD, `Studio-${version}-${arch}.dmg`)
  execFileSync('hdiutil', ['create', '-quiet', '-ov', '-volname', 'Studio', '-srcfolder', inside, '-fs', 'HFS+', '-format', 'ULMO', image])
  if (identity) execFileSync('codesign', ['--sign', identity, '--timestamp', image])
  return [app, image]
}

async function forLinux(folder: string): Promise<[string, string?]> {
  const name = `Studio-${version}-linux-${arch}`
  const result = join(BUILD, name)
  await rm(result, { recursive: true, force: true })
  await rename(folder, result)
  if (values['no-image']) return [result]
  const archive = `${result}.tar.gz`
  execFileSync('tar', ['-czf', archive, '-C', BUILD, name])
  return [result, archive]
}
