const profiles = {
  cover: { side:1600, quality:.84, bytes:320 * 1024 },
  inline_image: { side:1280, quality:.82, bytes:220 * 1024 },
} as const
const maxPixels = 50_000_000
const maxInput = 25 * 1024 ** 2
const maxOutput = 10 * 1024 ** 2
const previewLength = 512 * 1024

function jpegDimensions(bytes: Uint8Array, view: DataView): [number, number] | undefined {
  for (let index = 2; index + 8 < bytes.length;) {
    if (bytes[index++] !== 255) return
    while (bytes[index] === 255) index++
    const marker = bytes[index++]
    if (marker === 0xda || marker === 0xd9 || index + 2 > bytes.length) return
    const length = view.getUint16(index)
    if (length < 2) return
    if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker) && length >= 8)
      return [view.getUint16(index+5),view.getUint16(index+3)]
    index += length
  }
}

function inspect(bytes: Uint8Array): {mime:string; dimensions?:[number,number]; transparent?:boolean} {
  const signature = new TextDecoder('latin1').decode(bytes.subarray(0,32))
  const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if (bytes.length >= 24 && [137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))
    return {mime:'image/png',dimensions:[v.getUint32(16),v.getUint32(20)],transparent:true}
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255)
    return {mime:'image/jpeg',dimensions:jpegDimensions(bytes,v)}
  if (bytes.length >= 30 && signature.startsWith('RIFF') && signature.slice(8,12)==='WEBP') {
    const chunk = signature.slice(12,16)
    if (chunk==='VP8X') return {mime:'image/webp',transparent:Boolean(bytes[20]&16),
      dimensions:[1+(v.getUint32(24,true)&0xffffff),1+((v.getUint32(26,true)>>>8)&0xffffff)]}
    if (chunk==='VP8L' && bytes[20]===47) {
      const flags=v.getUint32(21,true)
      return {mime:'image/webp',transparent:Boolean(flags&0x10000000),dimensions:[1+(flags&0x3fff),1+((flags>>>14)&0x3fff)]}
    }
    if (chunk==='VP8 ' && bytes[23]===0x9d && bytes[24]===1 && bytes[25]===0x2a)
      return {mime:'image/webp',dimensions:[v.getUint16(26,true)&0x3fff,v.getUint16(28,true)&0x3fff]}
  }
  if (bytes.length >= 10 && /^GIF8[79]a/.test(signature))
    return {mime:'image/gif',dimensions:[v.getUint16(6,true),v.getUint16(8,true)],transparent:true}
  if (bytes.length >= 26 && signature.startsWith('BM')) {
    const header=v.getUint32(14,true)
    if (header===12) return {mime:'image/bmp',dimensions:[v.getUint16(18,true),v.getUint16(20,true)]}
    if (header>=40) return {mime:'image/bmp',dimensions:[v.getInt32(18,true),Math.abs(v.getInt32(22,true))]}
  }
  const brands = new Set(['heic','heix','hevc','hevx','heim','heis','hevm','hevs','mif1','msf1'])
  if (bytes.length >= 16 && signature.slice(4,8)==='ftyp') {
    const brand = (index:number)=>String.fromCharCode(...bytes.subarray(index,index+4))
    const end = Math.min(v.getUint32(0),bytes.length,256)
    const compatible = Array.from({length:Math.max(0,Math.floor((end-16)/4))},(_,i)=>brand(16+i*4))
    if (brands.has(brand(8)) || compatible.some(value=>brands.has(value))) {
      // HEIF may contain thumbnails and tiles. Use the largest spatial extent found before native decoding.
      let dimensions:[number,number]|undefined
      for (let i=4;i+16<=bytes.length;i++) {
        if (bytes[i]!==105 || bytes[i+1]!==115 || bytes[i+2]!==112 || bytes[i+3]!==101 || v.getUint32(i-4)!==20) continue
        const width=v.getUint32(i+8),height=v.getUint32(i+12)
        if (!dimensions || width*height>dimensions[0]*dimensions[1]) dimensions=[width,height]
      }
      return {mime:'image/heic',dimensions}
    }
  }
  throw new Error('JPG, PNG, WebP, HEIC·HEIF, GIF 또는 BMP 사진을 선택하세요.')
}

function confirmDimensions(width:number,height:number) {
  if (width<1 || height<1 || width*height>maxPixels)
    throw new Error('사진 해상도를 읽을 수 없거나 5,000만 픽셀을 초과했습니다.')
}

async function decode(blob:Blob, maxSide:number, dimensions?:[number,number]) {
  if (typeof createImageBitmap === 'function') {
    const scale = dimensions ? Math.min(1,maxSide/Math.max(...dimensions)) : 1
    try {
      const bitmap = await createImageBitmap(blob,dimensions && scale<1
        ? {resizeWidth:Math.max(1,Math.round(dimensions[0]*scale)),resizeQuality:'high'} : {})
      return {image:bitmap,width:bitmap.width,height:bitmap.height,release:()=>bitmap.close()}
    } catch { /* Use the browser image decoder when ImageBitmap lacks support for this native format. */ }
  }
  const url=URL.createObjectURL(blob)
  const image=new Image()
  try {
    image.src=url
    await image.decode()
    return {image,width:image.naturalWidth,height:image.naturalHeight,release:()=>URL.revokeObjectURL(url)}
  } catch (error) {URL.revokeObjectURL(url);throw error}
}

let converting = false

export async function preparePhoto(file:File, kind: keyof typeof profiles = 'cover') {
  const {side:maxSide,quality,bytes:targetBytes} = profiles[kind]
  if (converting) throw new Error('다른 사진을 변환 중입니다. 완료된 뒤 다시 시도하세요.')
  if (file.size>maxInput) throw new Error('사진 원본은 25 MiB까지 변환할 수 있습니다.')
  converting=true
  try {
    const {mime,dimensions,transparent}=inspect(new Uint8Array(await file.slice(0,previewLength).arrayBuffer()))
    if (dimensions) confirmDimensions(...dimensions)
    if (!dimensions && mime!=='image/heic') throw new Error('사진 헤더에서 해상도를 확인할 수 없습니다.')
    const decoded = await decode(file.slice(0,file.size,mime),maxSide,dimensions).catch(()=>{
      throw new Error(mime==='image/heic' ? '이 브라우저에서 HEIC·HEIF를 읽을 수 없습니다. JPG 또는 PNG로 변환한 뒤 다시 선택하세요.'
        : '사진 파일이 손상되었거나 이 브라우저에서 읽을 수 없습니다.')
    })
    const canvas=document.createElement('canvas')
    let released=false
    try {
      confirmDimensions(decoded.width,decoded.height)
      const scale=Math.min(1,maxSide/Math.max(decoded.width,decoded.height))
      canvas.width=Math.max(1,Math.round(decoded.width*scale))
      canvas.height=Math.max(1,Math.round(decoded.height*scale))
      const context=canvas.getContext('2d',{alpha:Boolean(transparent)})
      if (!context) throw new Error('사진을 변환할 수 없습니다.')
      context.drawImage(decoded.image,0,0,canvas.width,canvas.height)
      decoded.release()
      released=true
      const outputType=transparent ? 'image/png' : 'image/jpeg'
      const encode = (quality:number) => new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,outputType,quality))
      let result=await encode(quality)
      if (result && !transparent && result.size>targetBytes) result=await encode(.70)
      if (!result || result.type!==outputType) throw new Error('사진을 변환할 수 없습니다.')
      if (result.size>maxOutput) throw new Error('변환한 사진이 10 MiB를 초과했습니다.')
      return new File([result],file.name.replace(/\.[^.]+$/,'')+(transparent ? '.png' : '.jpg'),{type:outputType})
    } finally {
      if (!released) decoded.release()
      canvas.width=canvas.height=0
    }
  } finally {converting=false}
}
