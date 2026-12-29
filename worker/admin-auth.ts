export interface AccessConfig {
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
  ADMIN_EMAILS?: string
  ADMIN_ORIGIN?: string
}

export interface AdminIdentity {
  sub: string
  email: string
  expiresAt: number
  authMethod?: 'access' | 'access-session' | 'shared'
  stationId?: string
  sessionHash?: string
}

type SigningKey = JsonWebKey & { kid: string }
export type KeyResolver = (issuer: string, kid: string) => Promise<SigningKey | undefined>

const certificates = new Map<string, { keys: SigningKey[]; expires: number }>()

const accessKey: KeyResolver = async (issuer, kid) => {
  const cached = certificates.get(issuer)
  if (cached && cached.expires > Date.now()) return cached.keys.find((key) => key.kid === kid)
  const response = await fetch(issuer + '/cdn-cgi/access/certs', { redirect: 'manual' })
  if (!response.ok) throw new Error('Access signing keys unavailable')
  const { keys } = await response.json<{ keys: SigningKey[] }>()
  certificates.set(issuer, { keys, expires: Date.now() + 60_000 })
  return keys.find((key) => key.kid === kid)
}

function decode(part: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error('Malformed JWT')
  return Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0))
}

export function verifyAccess(resolveKey: KeyResolver = accessKey) {
  return async (request: Request, config: AccessConfig): Promise<AdminIdentity | 401 | 403 | 503> => {
    const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: audience, ADMIN_ORIGIN: origin, ADMIN_EMAILS: emails } = config
    if (!team || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !audience || !origin || !emails) return 503
    if (new URL(request.url).origin !== origin) return 403
    const token = request.headers.get('Cf-Access-Jwt-Assertion')
    if (!token || token.length > 8192) return 401
    const issuer = 'https://' + team
    try {
      const parts = token.split('.')
      if (parts.length !== 3) return 401
      const [header, payload, signature] = parts
      const decoder = new TextDecoder()
      const { alg, kid } = JSON.parse(decoder.decode(decode(header)))
      if (alg !== 'RS256' || typeof kid !== 'string' || !kid) return 401
      const claims = JSON.parse(decoder.decode(decode(payload)))
      const now = Math.floor(Date.now() / 1000)
      if (claims.iss !== issuer || !Array.isArray(claims.aud) || !claims.aud.includes(audience)
        || !Number.isSafeInteger(claims.exp) || claims.exp <= now
        || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > now))
        || typeof claims.sub !== 'string' || !claims.sub
        || typeof claims.email !== 'string' || !claims.email) return 401
      const key = await resolveKey(issuer, kid)
      if (!key || key.kty !== 'RSA') return 401
      const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
      const publicKey = await crypto.subtle.importKey('jwk', key, algorithm, false, ['verify'])
      const valid = await crypto.subtle.verify(algorithm, publicKey, decode(signature), new TextEncoder().encode(header + '.' + payload))
      if (!valid) return 401
      const email = claims.email.toLowerCase()
      if (!emails.split(',').some((entry) => entry.trim().toLowerCase() === email)) return 403
      return { sub: claims.sub, email, expiresAt: claims.exp, authMethod: 'access' }
    } catch {
      return 401
    }
  }
}
