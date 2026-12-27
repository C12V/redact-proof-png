(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const enc = new TextEncoder();

  async function generateKeyPair() {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const publicJwk = await exportPublicJwk(pair.publicKey);
    const privateJwk = await exportPrivateJwk(pair.privateKey);
    const fingerprint = await publicKeyFingerprint(publicJwk);
    return {
      publicKey: pair.publicKey,
      privateKey: pair.privateKey,
      publicJwk,
      privateJwk,
      fingerprint
    };
  }

  async function exportPublicJwk(publicKey) {
    const raw = await crypto.subtle.exportKey('jwk', publicKey);
    return { kty: raw.kty, crv: raw.crv, x: raw.x, y: raw.y };
  }

  async function exportPrivateJwk(privateKey) {
    return crypto.subtle.exportKey('jwk', privateKey);
  }

  async function importPublicJwk(jwk) {
    return crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['verify']
    );
  }

  async function importPrivateJwk(jwk) {
    const privateKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign']
    );
    const publicJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
    const publicKey = await importPublicJwk(publicJwk);
    const fingerprint = await publicKeyFingerprint(publicJwk);
    return { publicKey, privateKey, publicJwk, privateJwk: jwk, fingerprint };
  }

  async function publicKeyFingerprint(pubJwk) {
    const canonical = JSON.stringify({
      crv: pubJwk.crv,
      kty: pubJwk.kty,
      x: pubJwk.x,
      y: pubJwk.y
    });
    const digest = await global.RP.merkle.sha256(enc.encode(canonical));
    return global.RP.merkle.toHex(digest);
  }

  function canonicalCommitmentBytes(commitment) {
    const ordered = {
      v: 1,
      width: commitment.width,
      height: commitment.height,
      tileSize: commitment.tileSize,
      merkleRoot: commitment.merkleRoot,
      timestamp: commitment.timestamp,
      keyFingerprint: commitment.keyFingerprint
    };
    return enc.encode(JSON.stringify(ordered));
  }

  async function signCommitment(privateKey, commitment) {
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      canonicalCommitmentBytes(commitment)
    );
    return global.RP.merkle.toB64(new Uint8Array(sig));
  }

  async function verifyCommitment(publicJwk, commitment, signatureB64) {
    if (!publicJwk || !commitment || !signatureB64) {
      return { valid: false, reason: 'Assinatura ou chave publica ausente.' };
    }
    const fp = await publicKeyFingerprint(publicJwk);
    if (fp !== commitment.keyFingerprint) {
      return { valid: false, reason: 'Fingerprint da chave publica diverge do compromisso.' };
    }
    try {
      const key = await importPublicJwk(publicJwk);
      const sigBytes = global.RP.merkle.fromB64(signatureB64);
      const ok = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        key,
        sigBytes,
        canonicalCommitmentBytes(commitment)
      );
      return { valid: ok, reason: ok ? '' : 'Assinatura ECDSA P-256 invalida.', fingerprint: fp };
    } catch (err) {
      return { valid: false, reason: 'Falha ao validar assinatura: ' + err.message, fingerprint: fp };
    }
  }

  async function signChainEntry(privateKey, entry) {
    const canonical = JSON.stringify({
      actor: entry.actor,
      timestamp: entry.timestamp,
      prevRoot: entry.prevRoot,
      newRedactionCount: entry.newRedactionCount,
      redactedHash: entry.redactedHash,
      keyFingerprint: entry.keyFingerprint
    });
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      enc.encode(canonical)
    );
    return global.RP.merkle.toB64(new Uint8Array(sig));
  }

  async function verifyChainEntry(entry) {
    if (!entry || !entry.publicKeyJwk || !entry.signature) return false;
    const fp = await publicKeyFingerprint(entry.publicKeyJwk);
    if (fp !== entry.keyFingerprint) return false;
    const canonical = JSON.stringify({
      actor: entry.actor,
      timestamp: entry.timestamp,
      prevRoot: entry.prevRoot,
      newRedactionCount: entry.newRedactionCount,
      redactedHash: entry.redactedHash,
      keyFingerprint: entry.keyFingerprint
    });
    try {
      const key = await importPublicJwk(entry.publicKeyJwk);
      return crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        key,
        global.RP.merkle.fromB64(entry.signature),
        enc.encode(canonical)
      );
    } catch (e) {
      return false;
    }
  }

  function buildIdenticonSvg(hex, size) {
    const dim = size || 32;
    const safeHex = (hex || '00000000000000000000000000000000').padEnd(32, '0');
    const hue = parseInt(safeHex.slice(0, 3), 16) % 360;
    const fg = 'hsl(' + hue + ', 72%, 58%)';
    const bg = '#0f141c';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 7 7');
    svg.setAttribute('width', String(dim));
    svg.setAttribute('height', String(dim));
    svg.setAttribute('aria-hidden', 'true');

    const rectBg = document.createElementNS(SVG_NS, 'rect');
    rectBg.setAttribute('width', '7');
    rectBg.setAttribute('height', '7');
    rectBg.setAttribute('rx', '1');
    rectBg.setAttribute('fill', bg);
    svg.appendChild(rectBg);

    let nibble = 3;
    for (let y = 1; y <= 5; y += 1) {
      for (let x = 1; x <= 3; x += 1) {
        const val = parseInt(safeHex[nibble % safeHex.length], 16);
        nibble += 1;
        if (val % 2 === 0) {
          const r1 = document.createElementNS(SVG_NS, 'rect');
          r1.setAttribute('x', String(x));
          r1.setAttribute('y', String(y));
          r1.setAttribute('width', '1');
          r1.setAttribute('height', '1');
          r1.setAttribute('fill', fg);
          svg.appendChild(r1);
          if (x !== 3) {
            const r2 = document.createElementNS(SVG_NS, 'rect');
            r2.setAttribute('x', String(6 - x));
            r2.setAttribute('y', String(y));
            r2.setAttribute('width', '1');
            r2.setAttribute('height', '1');
            r2.setAttribute('fill', fg);
            svg.appendChild(r2);
          }
        }
      }
    }
    return svg;
  }

  global.RP = global.RP || {};
  global.RP.crypto = {
    generateKeyPair,
    exportPublicJwk,
    exportPrivateJwk,
    importPublicJwk,
    importPrivateJwk,
    publicKeyFingerprint,
    canonicalCommitmentBytes,
    signCommitment,
    verifyCommitment,
    signChainEntry,
    verifyChainEntry,
    buildIdenticonSvg
  };
})(window);
