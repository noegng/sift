// Message d'erreur lisible pour l'utilisateur : les erreurs réseau et de wallet deviennent une phrase claire.
function raw(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message)
  if (typeof error === 'string' && error.trim().length > 0) return error
  return 'Unknown error occurred'
}

export function formatError(error: unknown) {
  const msg = raw(error)
  if (/UnknownHostException|Network request failed|fetch failed|ECONNREFUSED|timed? ?out/i.test(msg)) {
    return 'Network unavailable: could not reach Solana devnet. Check the connection and try again.'
  }
  if (/declined|rejected|cancel/i.test(msg) && /wallet|user|request/i.test(msg)) {
    return 'Cancelled in the wallet. Nothing was signed.'
  }
  if (/-4\/transactions not submitted|not submitted/i.test(msg)) {
    return 'The wallet could not submit the transaction. Try again.'
  }
  return msg
}
