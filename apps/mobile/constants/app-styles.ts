import { StyleSheet } from 'react-native'

// Palette "Stocks.ai × Sooth Blueprint" : noir profond #0D0D0D, surfaces #18191C / #28292B,
// encre chaude #ECEAE4, gris secondaire #929292, vert #05C702, ambre #F59E0B, rouge #FF4F2B.
export const colors = {
  bg: '#0D0D0D',
  card: '#18191C',
  cardAlt: '#242529',
  pillDark: '#313234',
  border: '#26272B',
  text: '#ECEAE4',
  muted: '#929292',
  green: '#05C702',
  amber: '#F59E0B',
  red: '#FF4F2B',
  accent: '#D4D2C8',
  killBg: '#FF4F2B',
  white: '#FFFFFF',
  darkInk: '#17191C',
}

export const verdictColor = (v: number | null | undefined) =>
  v === 0 ? colors.green : v === 1 ? colors.amber : v === 2 ? colors.red : colors.muted

export const verdictLabel = (v: number | null | undefined) =>
  v === 0 ? 'Can buy' : v === 1 ? 'You decide' : v === 2 ? 'Refused' : 'Unknown'

export const appStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 16,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  screen: {
    backgroundColor: colors.bg,
    flex: 1,
  },
  scroll: {
    gap: 14,
    padding: 16,
    paddingBottom: 56,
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
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  kicker: {
    color: colors.muted,
    fontFamily: 'monospace',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  input: {
    backgroundColor: colors.cardAlt,
    borderColor: colors.border,
    borderRadius: 12,
    borderWidth: 1,
    color: colors.text,
    fontFamily: 'monospace',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  link: {
    color: colors.accent,
    textDecorationLine: 'underline',
  },
})
