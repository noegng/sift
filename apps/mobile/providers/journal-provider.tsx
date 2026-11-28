// Journal de l'agent : sondage de GET /activity toutes les 4 s (pas de push), à la racine de l'app
// pour que le téléphone vibre quel que soit l'onglet ouvert quand un refus arrive.
import * as Haptics from 'expo-haptics'
import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Vibration } from 'react-native'
import { AppConfig } from '@/constants/app-config'
import { api, type JournalEvent } from '@/lib/api'
import { useSettings } from '@/providers/settings-provider'

/** Identifiant stable d'un événement (le serveur n'en fournit pas). */
export const eventKey = (e: JournalEvent) => `${e.t}|${e.kind}|${e.mint}|${e.signature ?? ''}|${e.message}`

interface JournalContextValue {
  events: JournalEvent[]
  error: string | null
  lastFetch: number | null
  /** Dernier refus arrivé depuis l'ouverture de l'app (bannière d'alerte). */
  alert: JournalEvent | null
  dismissAlert: () => void
  refresh: () => Promise<void>
}

const JournalContext = createContext<JournalContextValue>({
  events: [],
  error: null,
  lastFetch: null,
  alert: null,
  dismissAlert: () => {},
  refresh: async () => {},
})

function buzz() {
  // Double vibration nette + retour haptique « erreur » : on doit le sentir pendant la démo.
  Vibration.vibrate([0, 400, 150, 400])
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {})
}

export function JournalProvider({ children }: PropsWithChildren) {
  const { apiUrl, loaded } = useSettings()
  const [events, setEvents] = useState<JournalEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lastFetch, setLastFetch] = useState<number | null>(null)
  const [alert, setAlert] = useState<JournalEvent | null>(null)
  // Le bandeau de refus disparaît seul après 8 s (le journal garde l'événement).
  useEffect(() => {
    if (!alert) return
    const t = setTimeout(() => setAlert(null), 8000)
    return () => clearTimeout(t)
  }, [alert])
  // null = premier chargement pas encore fait : on n'alerte pas sur l'historique.
  const seen = useRef<Set<string> | null>(null)
  const inFlight = useRef(false)

  const refresh = useCallback(async () => {
    if (inFlight.current) return
    inFlight.current = true
    try {
      const list = await api.activity(apiUrl, 200)
      const sorted = [...list].sort((a, b) => b.t - a.t)
      if (seen.current) {
        const fresh = sorted.filter((e) => !seen.current!.has(eventKey(e)))
        const refused = fresh.find((e) => e.kind === 'refused')
        const bought = fresh.find((e) => e.kind === 'buy')
        if (refused) {
          setAlert(refused)
          buzz()
        } else if (bought) {
          // Achat : retour léger, on ne confond pas avec un refus.
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
        }
      }
      seen.current = new Set(sorted.map(eventKey))
      setEvents(sorted)
      setError(null)
      setLastFetch(Math.floor(Date.now() / 1000))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      inFlight.current = false
    }
  }, [apiUrl])

  useEffect(() => {
    if (!loaded) return
    seen.current = null // nouvelle URL : nouvel historique, pas d'alerte sur l'existant
    void refresh()
    const id = setInterval(() => {
      if (AppState.currentState === 'active') void refresh()
    }, AppConfig.journalPollMs)
    return () => clearInterval(id)
  }, [loaded, refresh])

  const value = useMemo(
    () => ({ events, error, lastFetch, alert, dismissAlert: () => setAlert(null), refresh }),
    [events, error, lastFetch, alert, refresh],
  )
  return <JournalContext.Provider value={value}>{children}</JournalContext.Provider>
}

export function useJournal() {
  return useContext(JournalContext)
}
