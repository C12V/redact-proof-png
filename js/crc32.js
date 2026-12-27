(function (global) {
  'use strict';

  const TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    TABLE[i] = c >>> 0;
  }

  function crc32(bytes, seed) {
    let crc = seed === undefined ? 0xffffffff : (seed ^ 0xffffffff) >>> 0;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function crc32Hex(bytes) {
    return crc32(bytes).toString(16).padStart(8, '0').toUpperCase();
  }

  global.RP = global.RP || {};
  global.RP.crc32 = { crc32, crc32Hex };
})(window);
