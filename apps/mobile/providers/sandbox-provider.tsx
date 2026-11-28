// Clé de bac à sable : générée dans l'appareil (jamais envoyée au serveur), stockée sur l'appareil.
// Elle sert uniquement sur devnet : le visiteur crée SON coffre et signe lui-même Approve / Reject / Kill / Unkill.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Keypair } from '@solana/web3.js'
import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'

const STORAGE_KEY = 'sift.sandbox.v1'

interface SandboxContextValue {
  keypair: Keypair | null
  loading: boolean
  create: () => Promise<Keypair>
  reset: () => Promise<void>
}

const SandboxContext = createContext<SandboxContextValue>({
  keypair: null,
  loading: true,
  create: async () => Keypair.generate(),
  reset: async () => {},
})

function isWeb() {
  return Platform.OS === 'web' && typeof window !== 'undefined' && !!window.localStorage
}

async function readSecret(): Promise<string | null> {
  if (isWeb()) return window.localStorage.getItem(STORAGE_KEY)
  return AsyncStorage.getItem(STORAGE_KEY)
}

async function writeSecret(value: string | null): Promise<void> {
  if (isWeb()) {
    if (value === null) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, value)
    return
  }
  if (value === null) await AsyncStorage.removeItem(STORAGE_KEY)
  else await AsyncStorage.setItem(STORAGE_KEY, value)
}

function decode(base64: string): Keypair | null {
  try {
    const bytes = Uint8Array.from(Buffer.from(base64, 'base64'))
    if (bytes.length !== 64) return null
    return Keypair.fromSecretKey(bytes)
  } catch {
    return null
  }
}

export function SandboxProvider({ children }: PropsWithChildren) {
  const [keypair, setKeypair] = useState<Keypair | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    readSecret()
      .then((saved) => {
        if (saved) setKeypair(decode(saved))
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  const create = useCallback(async () => {
    const kp = Keypair.generate()
    await writeSecret(Buffer.from(kp.secretKey).toString('base64'))
    setKeypair(kp)
    return kp
  }, [])

  const reset = useCallback(async () => {
    await writeSecret(null)
    setKeypair(null)
  }, [])

  const value = useMemo<SandboxContextValue>(
    () => ({ keypair, loading, create, reset }),
    [keypair, loading, create, reset],
  )
  return <SandboxContext.Provider value={value}>{children}</SandboxContext.Provider>
}

export function useSandbox() {
  return useContext(SandboxContext)
}
