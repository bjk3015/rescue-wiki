// Decode only known raster containers. The Worker verifies the resulting JPEG/PNG again.
export async function preparePhoto(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer())
  const signature = new TextDecoder('latin1').decode(bytes)
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const webp = signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP'
  const gif = /^GIF8[79]a/.test(signature)
  const bmp = signature.startsWith('BM')
  const heif = signature.slice(4, 8) === 'ftyp' && /heic|heix|hevc|hevx|mif1|msf1/.test(signature.slice(8))
  if (!(png || jpeg || webp || gif || bmp || heif)) throw new Error('JPG, PNG, WebP, HEIC·HEIF, GIF 또는 BMP 사진을 선택하세요.')
  const mime = png ? 'image/png' : jpeg ? 'image/jpeg' : webp ? 'image/webp' : gif ? 'image/gif' : bmp ? 'image/bmp' : 'image/heic'
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([file], { type: mime }))
  } catch {
    throw new Error(heif ? '이 브라우저에서 HEIC·HEIF를 읽을 수 없습니다. JPG로 저장한 뒤 다시 선택하세요.'
      : '사진 파일이 손상되었거나 이 브라우저에서 읽을 수 없습니다.')
  }
  try {
    if (bitmap.width * bitmap.height > 50_000_000) throw new Error('사진 해상도가 5,000만 픽셀을 초과했습니다.')
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d', { alpha: png || webp || gif })
    if (!context) throw new Error('사진을 변환할 수 없습니다.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const outputType = png || webp || gif ? 'image/png' : 'image/jpeg'
    const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, outputType, .86))
    if (!result || result.size > 10 * 1024 ** 2) throw new Error('변환한 사진이 10 MiB를 초과했습니다.')
    return new File([result], file.name.replace(/\.[^.]+$/, '') + (outputType === 'image/png' ? '.png' : '.jpg'), { type: outputType })
  } finally {
    bitmap.close()
  }
}
