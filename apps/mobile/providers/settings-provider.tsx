// Réglages modifiables dans l'app (URL du serveur de risque, marché du KILL), persistés sur l'appareil.
// Utile au juré qui installe l'APK : il peut pointer l'app vers le serveur public sans recompiler.
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react'
import { AppConfig } from '@/constants/app-config'

const KEY = 'sift.settings.v1'

export interface Settings {
  apiUrl: string
  market: string
  /** Clé publique du propriétaire de démo inspecté sans wallet MWA (lecture on-chain réelle). */
  demoOwner: string
}

interface SettingsContextValue extends Settings {
  loaded: boolean
  update: (patch: Partial<Settings>) => void
  reset: () => void
}

const defaults: Settings = { apiUrl: AppConfig.defaultApiUrl, market: AppConfig.defaultMarket, demoOwner: '' }

const SettingsContext = createContext<SettingsContextValue>({
  ...defaults,
  loaded: false,
  update: () => {},
  reset: () => {},
})

export function SettingsProvider({ children }: PropsWithChildren) {
  const [settings, setSettings] = useState<Settings>(defaults)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) setSettings({ ...defaults, ...(JSON.parse(raw) as Partial<Settings>) })
      })
      .catch(() => {})
      .finally(() => setLoaded(true))
  }, [])

  const value = useMemo<SettingsContextValue>(
    () => ({
      ...settings,
      loaded,
      update: (patch) => {
        setSettings((prev) => {
          const next = { ...prev, ...patch, apiUrl: (patch.apiUrl ?? prev.apiUrl).trim().replace(/\/+$/, '') }
          AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {})
          return next
        })
      },
      reset: () => {
        setSettings(defaults)
        AsyncStorage.removeItem(KEY).catch(() => {})
      },
    }),
    [settings, loaded],
  )
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings() {
  return useContext(SettingsContext)
}
