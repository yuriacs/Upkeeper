// O app reaproveita código do site (frontend/src/lib: deckbuilder, nomes e edições do Scryfall,
// identificação da carta lida). O Metro precisa enxergar essa pasta fora de mobile/.
const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)
const site = path.resolve(__dirname, '../frontend/src/lib')

config.watchFolders = [...(config.watchFolders ?? []), site]
// Os arquivos do site resolvem pacotes pelos node_modules do app
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')]

module.exports = config
