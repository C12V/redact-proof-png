(function (global) {
  'use strict';

  const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const PROOF_CHUNK = 'mkPr';
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function u32be(n) {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, n >>> 0, false);
    return out;
  }

  function readU32be(bytes, offset) {
    return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false);
  }

  function concatBytes(parts) {
    let total = 0;
    for (let i = 0; i < parts.length; i += 1) {
      total += parts[i].length;
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (let i = 0; i < parts.length; i += 1) {
      out.set(parts[i], pos);
      pos += parts[i].length;
    }
    return out;
  }

  function typeBytes(name) {
    const out = new Uint8Array(4);
    for (let i = 0; i < 4; i += 1) {
      out[i] = name.charCodeAt(i) & 0xff;
    }
    return out;
  }

  function bytesToType(bytes, offset) {
    return String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
  }

  async function deflateBytes(input) {
    if (typeof CompressionStream === 'undefined') {
      throw new Error('CompressionStream deflate indisponivel neste navegador.');
    }
    const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('deflate'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function inflateBytes(input) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('DecompressionStream deflate indisponivel neste navegador.');
    }
    const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  function makeChunk(type, data) {
    const t = typeBytes(type);
    const body = concatBytes([t, data]);
    const crc = global.RP.crc32.crc32(body);
    return concatBytes([u32be(data.length), t, data, u32be(crc)]);
  }

  function buildIhdr(width, height) {
    const data = new Uint8Array(13);
    const dv = new DataView(data.buffer);
    dv.setUint32(0, width >>> 0, false);
    dv.setUint32(4, height >>> 0, false);
    data[8] = 8;
    data[9] = 2;
    data[10] = 0;
    data[11] = 0;
    data[12] = 0;
    return data;
  }

  function paethPredictor(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  }

  function unfilterScanlines(raw, width, height, bpp) {
    const stride = width * bpp;
    const expected = height * (stride + 1);
    if (raw.length < expected) {
      throw new Error('Dados IDAT truncados para as dimensoes informadas.');
    }
    const out = new Uint8Array(height * stride);
    for (let y = 0; y < height; y += 1) {
      const f = raw[y * (stride + 1)];
      const rowStart = y * (stride + 1) + 1;
      const outStart = y * stride;
      const prevStart = (y - 1) * stride;
      for (let x = 0; x < stride; x += 1) {
        const val = raw[rowStart + x];
        const a = x >= bpp ? out[outStart + x - bpp] : 0;
        const b = y > 0 ? out[prevStart + x] : 0;
        const c = (y > 0 && x >= bpp) ? out[prevStart + x - bpp] : 0;
        let recon;
        if (f === 0) recon = val;
        else if (f === 1) recon = (val + a) & 0xff;
        else if (f === 2) recon = (val + b) & 0xff;
        else if (f === 3) recon = (val + ((a + b) >>> 1)) & 0xff;
        else if (f === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
        else throw new Error('Filtro de scanline PNG invalido: ' + f);
        out[outStart + x] = recon;
      }
    }
    return out;
  }

  async function encodePngRgb({ width, height, rgb, proofPayload }) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new Error('Dimensoes PNG invalidas.');
    }
    if (rgb.length !== width * height * 3) {
      throw new Error('Buffer RGB-8 incompatível com largura x altura.');
    }

    const stride = width * 3;
    const scanlines = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y += 1) {
      const dst = y * (stride + 1);
      scanlines[dst] = 0;
      scanlines.set(rgb.subarray(y * stride, (y + 1) * stride), dst + 1);
    }

    const idatCompressed = await deflateBytes(scanlines);
    const chunks = [
      PNG_SIG,
      makeChunk('IHDR', buildIhdr(width, height))
    ];

    if (proofPayload !== undefined && proofPayload !== null) {
      const jsonBytes = enc.encode(JSON.stringify(proofPayload));
      const proofCompressed = await deflateBytes(jsonBytes);
      chunks.push(makeChunk(PROOF_CHUNK, proofCompressed));
    }

    chunks.push(makeChunk('IDAT', idatCompressed));
    chunks.push(makeChunk('IEND', new Uint8Array(0)));
    return concatBytes(chunks);
  }

  async function decodePngRgb(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length < 33) {
      throw new Error('Arquivo PNG pequeno demais.');
    }
    for (let i = 0; i < PNG_SIG.length; i += 1) {
      if (bytes[i] !== PNG_SIG[i]) {
        throw new Error('Assinatura PNG invalida.');
      }
    }

    let pos = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = -1;
    let interlace = 0;
    const idatParts = [];
    let proofRaw = null;
    const chunkList = [];

    while (pos < bytes.length) {
      if (pos + 12 > bytes.length) {
        throw new Error('Chunk PNG truncado.');
      }
      const len = readU32be(bytes, pos);
      const type = bytesToType(bytes, pos + 4);
      const dataStart = pos + 8;
      const dataEnd = dataStart + len;
      if (dataEnd + 4 > bytes.length) {
        throw new Error('Dados do chunk PNG fora dos limites: ' + type);
      }
      const crcStored = readU32be(bytes, dataEnd);
      const body = bytes.subarray(pos + 4, dataEnd);
      const crcCalc = global.RP.crc32.crc32(body);
      const crcValid = crcStored === crcCalc;
      if (!crcValid) {
        throw new Error('CRC-32 invalido no chunk ' + type + '.');
      }

      const data = bytes.subarray(dataStart, dataEnd);
      chunkList.push({
        type,
        length: len,
        crcHex: crcStored.toString(16).padStart(8, '0').toUpperCase(),
        crcValid
      });

      if (type === 'IHDR') {
        if (len !== 13) throw new Error('IHDR com tamanho invalido.');
        width = readU32be(data, 0);
        height = readU32be(data, 4);
        bitDepth = data[8];
        colorType = data[9];
        interlace = data[12];
      } else if (type === 'IDAT') {
        idatParts.push(data);
      } else if (type === PROOF_CHUNK) {
        proofRaw = data;
      } else if (type === 'IEND') {
        pos = dataEnd + 4;
        break;
      }
      pos = dataEnd + 4;
    }

    if (width <= 0 || height <= 0) {
      throw new Error('Chunk IHDR ausente.');
    }
    if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
      throw new Error('Apenas PNG RGB-8 ou RGBA-8 nao entrelacado e suportado.');
    }

    const inflated = await inflateBytes(concatBytes(idatParts));
    const bpp = colorType === 2 ? 3 : 4;
    const rawPixels = unfilterScanlines(inflated, width, height, bpp);

    let rgb;
    if (colorType === 2) {
      rgb = rawPixels;
    } else {
      rgb = new Uint8Array(width * height * 3);
      for (let i = 0, j = 0; i < rawPixels.length; i += 4, j += 3) {
        const a = rawPixels[i + 3] / 255;
        rgb[j] = Math.round(rawPixels[i] * a + 255 * (1 - a));
        rgb[j + 1] = Math.round(rawPixels[i + 1] * a + 255 * (1 - a));
        rgb[j + 2] = Math.round(rawPixels[i + 2] * a + 255 * (1 - a));
      }
    }

    let proof = null;
    if (proofRaw) {
      const jsonBytes = await inflateBytes(proofRaw);
      proof = JSON.parse(dec.decode(jsonBytes));
    }

    return { width, height, rgb, colorType, proof, chunks: chunkList };
  }

  function flattenSourceToRgb(source, maxDim) {
    const srcW = source.naturalWidth || source.width;
    const srcH = source.naturalHeight || source.height;
    let w = srcW;
    let h = srcH;
    const limit = maxDim || 1280;
    if (Math.max(w, h) > limit) {
      const scale = limit / Math.max(w, h);
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      const a = data[i + 3] / 255;
      rgb[j] = Math.round(data[i] * a + 255 * (1 - a));
      rgb[j + 1] = Math.round(data[i + 1] * a + 255 * (1 - a));
      rgb[j + 2] = Math.round(data[i + 2] * a + 255 * (1 - a));
    }
    return { width: w, height: h, rgb };
  }

  function rgbToImageData(width, height, rgb) {
    const out = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) {
      out[i] = rgb[j];
      out[i + 1] = rgb[j + 1];
      out[i + 2] = rgb[j + 2];
      out[i + 3] = 255;
    }
    return new ImageData(out, width, height);
  }

  global.RP = global.RP || {};
  global.RP.pngCodec = {
    PNG_SIG,
    PROOF_CHUNK,
    encodePngRgb,
    decodePngRgb,
    flattenSourceToRgb,
    rgbToImageData
  };
})(window);
