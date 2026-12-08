import QRCode from 'qrcode'

export function equipmentAddress(configuredOrigin: string | undefined, slug: string) {
  const origin = configuredOrigin ? new URL(configuredOrigin) : new URL('https://rescue-wiki.example')
  if (!['http:', 'https:'].includes(origin.protocol) || origin.pathname !== '/' || origin.search || origin.hash
    || origin.username || origin.password || !/^[a-z0-9-]+$/.test(slug)) throw new Error('장비 고유 주소 설정을 확인하세요.')
  return { url: new URL(`/equipment/${slug}`, origin).href, origin: origin.origin, test: !configuredOrigin || origin.protocol !== 'https:' || /(^localhost$|\.(test|example|invalid|localhost)$|(^|\.)example\.(com|net|org)$|^\d+\.|^\[)/.test(origin.hostname) }
}

export function equipmentQrSvg(url: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
  const size = modules.size + 8
  const squares: string[] = []
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(row, col)) squares.push(`M${col + 4} ${row + 4}h1v1h-1z`)
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="white"/><path d="${squares.join('')}"/></svg>`
}
