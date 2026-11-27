const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// Client du programme guard, partagé avec l'agent et les scripts (packages/guard-client, lecture seule).
// On l'importe sous le nom « @sift/guard-client » sans l'installer : Metro doit voir son dossier.
const guardClientDir = path.resolve(__dirname, '../../packages/guard-client')
const guardClientEntry = path.join(guardClientDir, 'src', 'index.js')
config.watchFolders = [...(config.watchFolders ?? []), guardClientDir]

// Les imports faits DEPUIS le client (ex. @solana/web3.js) doivent se résoudre dans les node_modules
// de l'app : une seule copie de web3.js, sinon deux classes PublicKey/TransactionInstruction coexistent.
const upstreamResolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstreamResolve ?? context.resolveRequest
  if (moduleName === '@sift/guard-client') {
    return { type: 'sourceFile', filePath: guardClientEntry }
  }
  if (context.originModulePath.startsWith(guardClientDir + path.sep) && !moduleName.startsWith('.')) {
    return resolve({ ...context, originModulePath: path.join(__dirname, 'index.js') }, moduleName, platform)
  }
  return resolve(context, moduleName, platform)
}

module.exports = config
