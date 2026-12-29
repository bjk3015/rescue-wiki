export const passwordIterations = 600_000

export function makePasswordSalt() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function derivePasswordProof(password: string, salt: string, iterations: number) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(salt) || iterations !== passwordIterations)
    throw new Error('비밀번호 설정을 확인할 수 없습니다.')
  const bytes = Uint8Array.from(atob(salt.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const proof = new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:bytes,iterations},key,256))
  return btoa(String.fromCharCode(...proof)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
