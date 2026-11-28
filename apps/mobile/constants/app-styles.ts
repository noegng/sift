import { StyleSheet } from 'react-native'

// Palette "Stocks.ai × Sooth Blueprint" : noir profond #0D0D0D, surfaces #18191C / #28292B,
// encre chaude #ECEAE4, gris secondaire #929292, vert #05C702, ambre #F59E0B, rouge #FF4F2B.
export const colors = {
  bg: '#0C0C0B',
  card: 'rgba(17,17,16,0.88)',
  cardAlt: 'rgba(236,234,228,0.06)',
  pillDark: 'rgba(236,234,228,0.10)',
  border: 'rgba(236,234,228,0.13)',
  text: '#ECEAE4',
  muted: '#9A988F',
  green: '#3DDC84',
  amber: '#F0A93B',
  red: '#FF4F2B',
  accent: '#ECEAE4',
  killBg: '#FF4F2B',
  white: '#ECEAE4',
  darkInk: '#0C0C0B',
}

// Polices (chargées dans app/_layout.tsx) : grotesque fine pour le texte, serif pour les chiffres clés.
export const fonts = {
  light: 'Archivo_300Light',
  regular: 'Archivo_400Regular',
  medium: 'Archivo_500Medium',
  serif: 'InstrumentSerif_400Regular',
}

export const verdictColor = (v: number | null | undefined) =>
  v === 0 ? colors.green : v === 1 ? colors.amber : v === 2 ? colors.red : colors.muted

export const verdictLabel = (v: number | null | undefined) =>
  v === 0 ? 'Can buy' : v === 1 ? 'You decide' : v === 2 ? 'Refused' : 'Unknown'

export const appStyles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 6,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  screen: {
    backgroundColor: 'transparent',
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
    fontFamily: 'Archivo_400Regular',
    fontSize: 14,
  },
  muted: {
    color: colors.muted,
    fontFamily: 'Archivo_400Regular',
    fontSize: 12,
  },
  serif: {
    color: colors.text,
    fontFamily: 'InstrumentSerif_400Regular',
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
    fontFamily: 'Archivo_300Light',
    fontSize: 26,
    letterSpacing: -1.1,
  },
  subtitle: {
    color: colors.text,
    fontFamily: 'Archivo_500Medium',
    fontSize: 17,
    letterSpacing: -0.4,
  },
  kicker: {
    color: colors.muted,
    fontFamily: 'monospace',
    fontSize: 10,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  input: {
    backgroundColor: colors.cardAlt,
    borderColor: colors.border,
    borderRadius: 4,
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
