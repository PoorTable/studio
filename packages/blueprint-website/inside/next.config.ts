import config from './.studio/project.next.config'

/** The project's own settings, with packages that lie above this folder. The code check looks at the types. */
export default { ...config, turbopack: { root: process.env.STUDIO_PACKAGES }, typescript: { ignoreBuildErrors: true } }
