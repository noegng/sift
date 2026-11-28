// Variante web (aperçu dans un navigateur seulement) : pas de module natif quick-crypto.
// L'app livrée est l'APK Android ; la signature MWA n'existe pas sur le web.
import { Buffer } from 'buffer'

if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer
}
