import { StyleSheet } from 'react-native'

// Palette sombre ; vert / ambre / rouge = les trois verdicts.
export const colors = {
  bg: '#0B0F14',
  card: '#141B23',
  cardAlt: '#1B2530',
  border: '#26323F',
  text: '#E8EEF4',
  muted: '#8A99A8',
  green: '#22C55E',
  amber: '#F59E0B',
  red: '#EF4444',
  accent: '#9FB4C8',
  killBg: '#B91C1C',
}

export const verdictColor = (v: number | null | undefined) =>
  v === 0 ? colors.green : v === 1 ? colors.amber : v === 2 ? colors.red : colors.muted

export const verdictLabel = (v: number | null | undefined) =>
  v === 0 ? 'Can buy' : v === 1 ? 'You decide' : v === 2 ? 'Refused' : 'Unknown'

export const appStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
    padding: 12,
  },
  screen: {
    backgroundColor: colors.bg,
    flex: 1,
  },
  scroll: {
    gap: 12,
    padding: 12,
    paddingBottom: 48,
  },
  stack: {
    gap: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  between: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  text: {
    color: colors.text,
    fontSize: 14,
  },
  muted: {
    color: colors.muted,
    fontSize: 12,
  },
  mono: {
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 12,
  },
  textDanger: {
    color: colors.red,
  },
  textSuccess: {
    color: colors.green,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: 'bold',
  },
  subtitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
  },
  input: {
    backgroundColor: colors.cardAlt,
    borderColor: colors.border,
    borderRadius: 8,
    borderWidth: 1,
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  link: {
    color: colors.accent,
    textDecorationLine: 'underline',
  },
})
