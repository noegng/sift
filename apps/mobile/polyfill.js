import { install } from 'react-native-quick-crypto'
import { Buffer } from 'buffer'

install()

// web3.js et le client guard s'appuient sur Buffer ; on garantit sa présence globale.
if (typeof global.Buffer === 'undefined') {
  global.Buffer = Buffer
}
