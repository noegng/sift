// Adresses des API. En production, remplacer par les URL publiques (Railway / Vercel).
// Surcharge possible par l'URL : ?api=https://…&demo=https://…&cluster=devnet
window.SIFT_CONFIG = {
  riskApi: 'http://127.0.0.1:8790',
  demoApi: 'http://127.0.0.1:8791',
  cluster: 'custom&customUrl=http%3A%2F%2F127.0.0.1%3A8899',
};
