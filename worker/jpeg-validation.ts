interface HuffmanTable {
  prefix: Int32Array
  counts: Uint8Array
  firstCode: Int32Array
  firstSymbol: Int32Array
  symbols: Uint8Array
}

function huffmanTable(counts: Uint8Array, symbols: Uint8Array): HuffmanTable {
  const prefix = new Int32Array(256)
  const firstCode = new Int32Array(16)
  const firstSymbol = new Int32Array(16)
  let code = 0
  let symbol = 0
  for (let index = 0; index < 16; index++) {
    const length = index + 1
    const count = counts[index]
    firstCode[index] = code
    firstSymbol[index] = symbol
    if (code + count >= 1 << length) throw new Error('Invalid JPEG Huffman codes')
    for (let offset = 0; offset < count; offset++) {
      if (length <= 8) {
        const start = (code + offset) << (8 - length)
        prefix.fill((length << 8) | symbols[symbol + offset], start, start + (1 << (8 - length)))
      }
    }
    symbol += count
    code = (code + count) << 1
  }
  return { prefix, counts, firstCode, firstSymbol, symbols }
}

interface Component {
  horizontal: number
  vertical: number
  quantization: number
}

function scan(bytes: Uint8Array, start: number, units: number,
  components: { blocks: number; dc: HuffmanTable; ac: HuffmanTable }[]) {
  let offset = start
  let reservoir = 0
  let available = 0
  const end = bytes.length - 2 // The enclosing JPEG check requires EOI at this offset.
  function fill(bits: number) {
    while (available < bits && offset < end) {
      const byte = bytes[offset++]
      if (byte === 255 && (offset >= end || bytes[offset++] !== 0)) throw new Error('Invalid JPEG scan marker')
      reservoir = (reservoir << 8) | byte
      available += 8
    }
  }
  function skip(bits: number) {
    fill(bits)
    if (available < bits) throw new Error('Truncated JPEG scan')
    available -= bits
  }
  function symbol(table: HuffmanTable) {
    fill(8)
    if (available >= 8) {
      const hit = table.prefix[(reservoir >>> (available - 8)) & 255]
      if (hit) {
        available -= hit >>> 8
        return hit & 255
      }
    }
    let code = 0
    for (let index = 0; index < 16; index++) {
      skip(1)
      code = (code << 1) | ((reservoir >>> available) & 1)
      const relative = code - table.firstCode[index]
      if (relative >= 0 && relative < table.counts[index]) return table.symbols[table.firstSymbol[index] + relative]
    }
    throw new Error('Invalid JPEG Huffman sequence')
  }
  for (let unit = 0; unit < units; unit++) {
    for (const {blocks,dc,ac} of components) {
      for (let block = 0; block < blocks; block++) {
        const dcBits = symbol(dc)
        if (dcBits > 11) return false
        skip(dcBits)
        let coefficient = 1
        while (coefficient < 64) {
          const value = symbol(ac)
          if (value === 0) break
          const length = value & 15
          if (!length) {
            if (value !== 240) return false
            coefficient += 16
            if (coefficient > 64) return false
          } else {
            coefficient += (value >>> 4) + 1
            if (length > 10 || coefficient > 64) return false
            skip(length)
          }
        }
      }
    }
  }
  const padding = (1 << available) - 1
  if (offset === end && available < 8 && (reservoir & padding) === padding) return true
  // Some supported encoders (including jpeg-js) emit an extra stuffed pad byte.
  // Keep those streams on the existing strict decoder path.
  if (bytes[end-2] === 255 && bytes[end-1] === 0) return undefined
  return false
}

// Canvas JPEGs use one baseline scan. Validate every entropy-coded coefficient without
// inverse DCT, pixel buffers or color conversion. Other JPEG profiles use the full decoder.
export function validateBaselineJpeg(bytes: Uint8Array, maxPixels: number): boolean | undefined {
  let offset = 2
  let width = 0
  let height = 0
  const components = new Map<number, Component>()
  const quantization = new Set<number>()
  const tables = new Map<number, HuffmanTable>()
  for (let segments = 0; offset + 4 <= bytes.length; segments++) {
    if (segments >= 256) return undefined
    if (bytes[offset++] !== 255) return false
    while (bytes[offset] === 255) offset++
    const marker = bytes[offset++]
    if (offset + 2 > bytes.length) return false
    const length = (bytes[offset] << 8) | bytes[offset + 1]
    const end = offset + length
    if (length < 2 || end > bytes.length - 2) return false
    offset += 2
    if (marker >= 224 && marker <= 239 || marker === 254) {
      offset = end
      continue
    }
    if (marker === 192) {
      if (width || length < 11 || bytes[offset] !== 8) return false
      height = (bytes[offset + 1] << 8) | bytes[offset + 2]
      width = (bytes[offset + 3] << 8) | bytes[offset + 4]
      const count = bytes[offset + 5]
      if (!width || !height || width * height > maxPixels || length !== 8 + count * 3) return false
      if (count !== 1 && count !== 3) return undefined
      for (let position = offset + 6; position < end; position += 3) {
        const id = bytes[position]
        const horizontal = bytes[position + 1] >>> 4
        const vertical = bytes[position + 1] & 15
        const table = bytes[position + 2]
        if (components.has(id) || horizontal < 1 || horizontal > 4 || vertical < 1 || vertical > 4 || table > 3) return false
        components.set(id, { horizontal, vertical, quantization: table })
      }
    } else if (marker === 219) {
      while (offset < end) {
        const table = bytes[offset++]
        if (table > 3) return undefined
        if (offset + 64 > end) return false
        for (let index = 0; index < 64; index++) if (!bytes[offset + index]) return false
        quantization.add(table)
        offset += 64
      }
    } else if (marker === 196) {
      while (offset < end) {
        const table = bytes[offset++]
        if ((table >>> 4) > 1 || (table & 15) > 3 || offset + 16 > end) return false
        const counts = bytes.subarray(offset, offset + 16)
        const total = counts.reduce((sum, count) => sum + count, 0)
        offset += 16
        if (!total || total > 256 || offset + total > end) return false
        tables.set(table, huffmanTable(counts, bytes.subarray(offset, offset + total)))
        offset += total
      }
    } else if (marker === 218) {
      if (!components.size || length < 6) return false
      const count = bytes[offset++]
      if (count !== components.size) return undefined
      if (length !== 6 + 2 * count || bytes[end - 3] !== 0 || bytes[end - 2] !== 63 || bytes[end - 1] !== 0) return false
      const scanComponents = []
      const seen = new Set<number>()
      for (let index = 0; index < count; index++) {
        const id = bytes[offset++]
        const component = components.get(id)
        const pair = bytes[offset++]
        const dc = tables.get(pair >>> 4)
        const ac = tables.get(16 | (pair & 15))
        if (!component || !dc || !ac || !quantization.has(component.quantization) || seen.has(id)) return false
        seen.add(id)
        scanComponents.push({ blocks: count === 1 ? 1 : component.horizontal * component.vertical, dc, ac })
      }
      const dimensions = [...components.values()]
      const h = count === 1 ? 1 : Math.max(...dimensions.map(component => component.horizontal))
      const v = count === 1 ? 1 : Math.max(...dimensions.map(component => component.vertical))
      const units = Math.ceil(width / (8 * h)) * Math.ceil(height / (8 * v))
      return scan(bytes, end, units, scanComponents)
    } else {
      return undefined
    }
    offset = end
  }
  return false
}
