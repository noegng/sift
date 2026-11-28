# Attestation v1 — contrat partagé (gelé le 27/11 à 20:50)

Un seul fichier de vérité entre le programme (Rust), le serveur de risque (TS) et les tests.
Tout changement ici casse les deux côtés : c'est le point de gel du couloir L0.

## Message signé (115 octets)

| Offset | Taille | Champ | Sens |
|---:|---:|---|---|
| 0 | 5 | `magic` | ASCII `SIFT1` |
| 5 | 32 | `config` | PDA `cfg` du coffre : lie l'attestation à ce coffre, et donc à ce programme |
| 37 | 32 | `mint` | token concerné |
| 69 | 1 | `verdict` | 0 vert, 1 ambre, 2 rouge |
| 70 | 32 | `reasons_hash` | `SHA-256` du JSON canonique des raisons (voir plus bas) |
| 102 | 4 | `price_mantissa` | prix de référence, u32 little-endian |
| 106 | 1 | `price_exponent` | i8 |
| 107 | 8 | `expires_at` | i64 little-endian, unix secondes, ≤ 120 s après émission |

`MSG_LEN = 115`.

Le spike (`spikes/guard_attest`) signait 51 octets : `"SIFT1" | mint | verdict | prix | exp | expire`.
La v1 ajoute `config` (anti-rejeu inter-coffre) et `reasons_hash` (le journal peut prouver
*pourquoi* le verdict a été rendu, pas seulement *lequel*).

## Vérification on-chain (précompilé Ed25519)

L'agent construit la transaction :

```
[0] Ed25519SigVerify : 1 signature, clé = config.oracle, message = les 115 octets ci-dessus
[1] guard.buy(...)
```

Le programme lit l'instruction `current - 1` via le sysvar Instructions et **refuse** :
- une instruction Ed25519 dont un index pointe vers une autre instruction (≠ `u16::MAX`) ;
- une clé publique qui n'est pas `config.oracle` ;
- une longueur de message ≠ 115 ;
- un `config` différent du sien ;
- `expires_at < Clock::unix_timestamp`.

Une attestation ne vaut que pour un achat : elle est consommée par l'instruction qui la lit
(le programme ne stocke rien, mais l'expiration à 120 s et le lien au coffre bornent le rejeu).

## JSON canonique des raisons (`reasons_hash`)

Le hash est un **SHA-256** (pas keccak256) : `node:crypto` le fournit sans dépendance, la crate
Rust `sha2` aussi, et aucune vérification on-chain n'en dépend (le programme transport les 32 octets).
keccak256 aurait imposé une bibliothèque de plus des deux côtés pour un gain nul.

```json
[
  {"code":"ORGANIC_SHARE_LOW","value":0.0024,"text":"0,24 % du volume d'achat est organique"},
  {"code":"MINT_AUTHORITY_ACTIVE","value":true,"text":"le créateur peut encore créer des tokens"}
]
```

Règles : clés dans l'ordre `code`, `value`, `text` ; pas d'espace superflu ; `value` est un
nombre ou un booléen, jamais une chaîne formatée. Le hash porte sur ces octets UTF-8.
Un humain qui relit le journal peut recalculer le hash et vérifier qu'on n'a pas réécrit l'histoire.

## Verdict JSON (réponse `POST /attest`)

```json
{
  "mint": "<base58>",
  "replicaOf": "<base58|null>",
  "verdict": 2,
  "reasons": [{"code":"...","value":0,"text":"..."}],
  "numbers": {"volume1h":0,"organicShare1h":0,"top10Pct":0,"holders":0,
              "mintAuthority":false,"freezeAuthority":false,"creatorRugs":0,"ageMin":0},
  "sources": {"jupiter":"ok","rugcheck":"ok","rpc":"ok"},
  "computedAt": 0,
  "expiresAt": 0,
  "ed25519Ix": {"programId":"Ed25519SigVerify111111111111111111111111111","data":"<base64>","message":"<base64>"}
}
```

`ed25519Ix` est l'instruction précompilée **complète**, prête à être placée juste avant `buy`.
Le client ne re-signe rien : il colle l'octet-string tel quel.

## Événements du journal

Un événement par décision, y compris les refus :

```json
{"t":1764270000,"kind":"refused","mint":"<base58>","size":0.5,"price":null,
 "verdict":2,"reasons":["MINT_AUTHORITY_ACTIVE"],"signature":"<base58|null>",
 "message":"j'ai voulu acheter X, le programme a refusé : le créateur peut encore créer des tokens"}
```

`kind` ∈ `buy | sell | refused | approval | kill`. `signature` est nulle pour un refus *avant*
envoi (l'agent a lu le verdict) et renseignée pour un refus **on-chain** (la tx a échoué mais
existe) : c'est cette seconde catégorie qui prouve que la garde est dans le programme.

## Codes d'erreur

Les codes de `G` (voir `programs/guard`) sont l'API publique du refus : le serveur mappe
`custom program error: 0x...` vers un texte lisible pour le journal. Ne jamais renuméroter
un code existant ; en ajouter à la fin.
