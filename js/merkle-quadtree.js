(function (global) {
  'use strict';

  const TAG_LEAF = 0x00;
  const TAG_NODE = 0x01;
  const TAG_EMPTY = 0x02;

  function toHex(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 1) {
      s += bytes[i].toString(16).padStart(2, '0');
    }
    return s;
  }

  function fromHex(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1) {
      out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function toB64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  function fromB64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }

  function writeU32(view, offset, value) {
    view.setUint32(offset, value >>> 0, false);
  }

  async function sha256(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return new Uint8Array(digest);
  }

  function chooseTileSize(width, height) {
    return Math.max(width, height) > 1024 ? 64 : 32;
  }

  function computeGrid(width, height, tileSize) {
    const cols = Math.ceil(width / tileSize);
    const rows = Math.ceil(height / tileSize);
    let dim = 1;
    let maxDepth = 0;
    const target = Math.max(cols, rows);
    while (dim < target) {
      dim <<= 1;
      maxDepth += 1;
    }
    return { cols, rows, dim, maxDepth, tileSize };
  }

  function tileBounds(tx, ty, width, height, tileSize) {
    const x = tx * tileSize;
    const y = ty * tileSize;
    const tw = Math.min(tileSize, width - x);
    const th = Math.min(tileSize, height - y);
    return { x, y, tw, th };
  }

  function extractTileRgb(rgb, width, x, y, tw, th) {
    const out = new Uint8Array(tw * th * 3);
    const srcStride = width * 3;
    const dstStride = tw * 3;
    for (let r = 0; r < th; r += 1) {
      const sOff = (y + r) * srcStride + x * 3;
      out.set(rgb.subarray(sOff, sOff + dstStride), r * dstStride);
    }
    return out;
  }

  function tileKey(tx, ty) {
    return tx + ',' + ty;
  }

  function nodeKey(depth, qx, qy) {
    return depth + ':' + qx + ':' + qy;
  }

  function generateSalts(cols, rows) {
    const salts = {};
    for (let ty = 0; ty < rows; ty += 1) {
      for (let tx = 0; tx < cols; tx += 1) {
        const s = new Uint8Array(16);
        crypto.getRandomValues(s);
        salts[tileKey(tx, ty)] = s;
      }
    }
    return salts;
  }

  async function hashLeaf(x, y, tw, th, salt, tileRgb) {
    const headerLen = 1 + 4 * 4 + 16;
    const buf = new Uint8Array(headerLen + tileRgb.length);
    const dv = new DataView(buf.buffer);
    buf[0] = TAG_LEAF;
    writeU32(dv, 1, x);
    writeU32(dv, 5, y);
    writeU32(dv, 9, tw);
    writeU32(dv, 13, th);
    buf.set(salt, 17);
    buf.set(tileRgb, headerLen);
    return sha256(buf);
  }

  async function hashEmpty(depth, qx, qy) {
    const buf = new Uint8Array(1 + 1 + 8);
    const dv = new DataView(buf.buffer);
    buf[0] = TAG_EMPTY;
    buf[1] = depth & 0xff;
    writeU32(dv, 2, qx);
    writeU32(dv, 6, qy);
    return sha256(buf);
  }

  async function hashInternal(depth, qx, qy, children) {
    const buf = new Uint8Array(1 + 1 + 8 + 32 * 4);
    const dv = new DataView(buf.buffer);
    buf[0] = TAG_NODE;
    buf[1] = depth & 0xff;
    writeU32(dv, 2, qx);
    writeU32(dv, 6, qy);
    for (let i = 0; i < 4; i += 1) {
      buf.set(children[i], 10 + i * 32);
    }
    return sha256(buf);
  }

  function applyRedactionMask(rgb, width, height, tileSize, redactedSet) {
    const out = new Uint8Array(rgb);
    redactedSet.forEach(function (key) {
      const parts = key.split(',');
      const tx = Number(parts[0]);
      const ty = Number(parts[1]);
      const b = tileBounds(tx, ty, width, height, tileSize);
      for (let r = 0; r < b.th; r += 1) {
        const rowStart = ((b.y + r) * width + b.x) * 3;
        for (let c = 0; c < b.tw; c += 1) {
          const stripe = ((b.x + c + b.y + r) & 15) < 3 ? 28 : 16;
          const idx = rowStart + c * 3;
          out[idx] = stripe;
          out[idx + 1] = stripe + 4;
          out[idx + 2] = stripe + 11;
        }
      }
    });
    return out;
  }

  function rectToTiles(rect, width, height, tileSize) {
    const cols = Math.ceil(width / tileSize);
    const rows = Math.ceil(height / tileSize);
    const x0 = Math.max(0, Math.min(width - 1, Math.floor(Math.min(rect.x, rect.x + rect.w))));
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(Math.min(rect.y, rect.y + rect.h))));
    const x1 = Math.max(0, Math.min(width - 1, Math.ceil(Math.max(rect.x, rect.x + rect.w)) - 1));
    const y1 = Math.max(0, Math.min(height - 1, Math.ceil(Math.max(rect.y, rect.y + rect.h)) - 1));
    if (x1 < x0 || y1 < y0) return [];
    const tx0 = Math.max(0, Math.floor(x0 / tileSize));
    const ty0 = Math.max(0, Math.floor(y0 / tileSize));
    const tx1 = Math.min(cols - 1, Math.floor(x1 / tileSize));
    const ty1 = Math.min(rows - 1, Math.floor(y1 / tileSize));
    const list = [];
    for (let ty = ty0; ty <= ty1; ty += 1) {
      for (let tx = tx0; tx <= tx1; tx += 1) {
        list.push(tileKey(tx, ty));
      }
    }
    return list;
  }

  async function buildTree({ width, height, rgb, tileSize, salts }) {
    const size = tileSize || chooseTileSize(width, height);
    const grid = computeGrid(width, height, size);
    const tileSalts = salts || generateSalts(grid.cols, grid.rows);
    const leafHashes = {};
    const nodeHashes = {};

    async function walk(depth, qx, qy) {
      const span = 1 << (grid.maxDepth - depth);
      const x0 = qx * span;
      const y0 = qy * span;
      if (x0 >= grid.cols || y0 >= grid.rows) {
        const h = await hashEmpty(depth, qx, qy);
        nodeHashes[nodeKey(depth, qx, qy)] = h;
        return h;
      }
      if (depth === grid.maxDepth) {
        const k = tileKey(qx, qy);
        const b = tileBounds(qx, qy, width, height, size);
        const pixels = extractTileRgb(rgb, width, b.x, b.y, b.tw, b.th);
        const h = await hashLeaf(b.x, b.y, b.tw, b.th, tileSalts[k], pixels);
        leafHashes[k] = h;
        nodeHashes[nodeKey(depth, qx, qy)] = h;
        return h;
      }
      const c0 = await walk(depth + 1, qx * 2, qy * 2);
      const c1 = await walk(depth + 1, qx * 2 + 1, qy * 2);
      const c2 = await walk(depth + 1, qx * 2, qy * 2 + 1);
      const c3 = await walk(depth + 1, qx * 2 + 1, qy * 2 + 1);
      const h = await hashInternal(depth, qx, qy, [c0, c1, c2, c3]);
      nodeHashes[nodeKey(depth, qx, qy)] = h;
      return h;
    }

    const root = await walk(0, 0, 0);
    return {
      grid,
      rootHex: toHex(root),
      salts: tileSalts,
      leafHashes,
      nodeHashes
    };
  }

  function pruneTreeData(grid, nodeHashes, leafHashes, salts, redactedSet, existingPrunedMap) {
    const prunedNodes = [];
    const tileSaltsOut = {};
    const revealedLeafHashes = {};

    function allInBoundsRedacted(depth, qx, qy) {
      const span = 1 << (grid.maxDepth - depth);
      const x0 = qx * span;
      const y0 = qy * span;
      let hasAny = false;
      for (let ty = y0; ty < Math.min(y0 + span, grid.rows); ty += 1) {
        for (let tx = x0; tx < Math.min(x0 + span, grid.cols); tx += 1) {
          hasAny = true;
          if (!redactedSet.has(tileKey(tx, ty))) {
            return false;
          }
        }
      }
      return hasAny;
    }

    function walk(depth, qx, qy) {
      const span = 1 << (grid.maxDepth - depth);
      const x0 = qx * span;
      const y0 = qy * span;
      if (x0 >= grid.cols || y0 >= grid.rows) {
        return;
      }
      const nk = nodeKey(depth, qx, qy);
      if (existingPrunedMap && existingPrunedMap.has(nk)) {
        prunedNodes.push({ depth, qx, qy, hash: toHex(existingPrunedMap.get(nk)) });
        return;
      }
      if (allInBoundsRedacted(depth, qx, qy)) {
        const h = nodeHashes[nk];
        prunedNodes.push({ depth, qx, qy, hash: toHex(h) });
        return;
      }
      if (depth === grid.maxDepth) {
        const k = tileKey(qx, qy);
        tileSaltsOut[k] = toB64(salts[k]);
        revealedLeafHashes[k] = toHex(leafHashes[k]);
        return;
      }
      walk(depth + 1, qx * 2, qy * 2);
      walk(depth + 1, qx * 2 + 1, qy * 2);
      walk(depth + 1, qx * 2, qy * 2 + 1);
      walk(depth + 1, qx * 2 + 1, qy * 2 + 1);
    }

    walk(0, 0, 0);
    return {
      prunedNodes,
      tileSalts: tileSaltsOut,
      revealedLeafHashes,
      redactedTiles: Array.from(redactedSet).sort()
    };
  }

  async function verifyProofBundle({ width, height, rgb, proof }) {
    if (!proof || !proof.commitment) {
      return {
        valid: false,
        reason: 'Chunk mkPr ausente ou incompleto.',
        tamperedTiles: [],
        redactedTiles: [],
        verifiedTiles: [],
        prunedSubtrees: 0,
        tileSize: 32,
        cols: 0,
        rows: 0
      };
    }

    const c = proof.commitment;
    if (c.width !== width || c.height !== height) {
      return {
        valid: false,
        reason: 'Dimensoes da imagem divergem do compromisso assinado.',
        tamperedTiles: [],
        redactedTiles: [],
        verifiedTiles: [],
        prunedSubtrees: (proof.prunedNodes || []).length,
        tileSize: c.tileSize,
        cols: Math.ceil(width / c.tileSize),
        rows: Math.ceil(height / c.tileSize)
      };
    }

    const grid = computeGrid(width, height, c.tileSize);
    const prunedMap = new Map();
    const prunedArr = proof.prunedNodes || [];
    for (let i = 0; i < prunedArr.length; i += 1) {
      const n = prunedArr[i];
      prunedMap.set(nodeKey(n.depth, n.qx, n.qy), fromHex(n.hash));
    }

    const revealedExpected = proof.revealedLeafHashes || {};
    const tileSalts = proof.tileSalts || {};
    const nodeHashes = {};
    const leafHashes = {};
    const decodedSalts = {};
    const tamperedTiles = [];
    const verifiedTiles = [];
    const redactedSet = new Set(proof.redactedTiles || []);

    function markSubtreeRedacted(depth, qx, qy) {
      const span = 1 << (grid.maxDepth - depth);
      const x0 = qx * span;
      const y0 = qy * span;
      for (let ty = y0; ty < Math.min(y0 + span, grid.rows); ty += 1) {
        for (let tx = x0; tx < Math.min(x0 + span, grid.cols); tx += 1) {
          redactedSet.add(tileKey(tx, ty));
        }
      }
    }

    async function walk(depth, qx, qy) {
      const span = 1 << (grid.maxDepth - depth);
      const x0 = qx * span;
      const y0 = qy * span;
      if (x0 >= grid.cols || y0 >= grid.rows) {
        const h = await hashEmpty(depth, qx, qy);
        nodeHashes[nodeKey(depth, qx, qy)] = h;
        return h;
      }
      const nk = nodeKey(depth, qx, qy);
      if (prunedMap.has(nk)) {
        const h = prunedMap.get(nk);
        nodeHashes[nk] = h;
        markSubtreeRedacted(depth, qx, qy);
        return h;
      }
      if (depth === grid.maxDepth) {
        const k = tileKey(qx, qy);
        if (!tileSalts[k]) {
          tamperedTiles.push(k);
          const zeros = new Uint8Array(32);
          nodeHashes[nk] = zeros;
          return zeros;
        }
        const salt = fromB64(tileSalts[k]);
        decodedSalts[k] = salt;
        const b = tileBounds(qx, qy, width, height, c.tileSize);
        const pixels = extractTileRgb(rgb, width, b.x, b.y, b.tw, b.th);
        const h = await hashLeaf(b.x, b.y, b.tw, b.th, salt, pixels);
        const hex = toHex(h);
        leafHashes[k] = h;
        nodeHashes[nk] = h;
        if (revealedExpected[k] && revealedExpected[k] !== hex) {
          tamperedTiles.push(k);
        } else {
          verifiedTiles.push(k);
        }
        return h;
      }
      const c0 = await walk(depth + 1, qx * 2, qy * 2);
      const c1 = await walk(depth + 1, qx * 2 + 1, qy * 2);
      const c2 = await walk(depth + 1, qx * 2, qy * 2 + 1);
      const c3 = await walk(depth + 1, qx * 2 + 1, qy * 2 + 1);
      const h = await hashInternal(depth, qx, qy, [c0, c1, c2, c3]);
      nodeHashes[nk] = h;
      return h;
    }

    const root = await walk(0, 0, 0);
    const rootHex = toHex(root);
    const valid = rootHex === c.merkleRoot;

    return {
      valid,
      reason: valid ? '' : 'Raiz Merkle recalculada diverge da raiz assinada.',
      rootHex,
      expectedRootHex: c.merkleRoot,
      grid,
      tileSize: c.tileSize,
      cols: grid.cols,
      rows: grid.rows,
      tamperedTiles,
      verifiedTiles: valid ? verifiedTiles : verifiedTiles.filter(function (k) { return tamperedTiles.indexOf(k) === -1; }),
      redactedTiles: Array.from(redactedSet).sort(),
      prunedSubtrees: prunedArr.length,
      prunedMap,
      nodeHashes,
      leafHashes,
      salts: decodedSalts
    };
  }

  async function reRedactProof({ width, height, rgb, proof, additionalRedactedKeys }) {
    const verification = await verifyProofBundle({ width, height, rgb, proof });
    if (!verification.valid) {
      throw new Error('Nao e possivel re-tarjar: a prova original esta invalida (' + verification.reason + ').');
    }
    const merged = new Set(verification.redactedTiles);
    additionalRedactedKeys.forEach(function (k) {
      merged.add(k);
    });
    const pruned = pruneTreeData(
      verification.grid,
      verification.nodeHashes,
      verification.leafHashes,
      verification.salts,
      merged,
      verification.prunedMap
    );
    const newRgb = applyRedactionMask(rgb, width, height, verification.tileSize, merged);
    const updatedProof = {
      version: proof.version,
      commitment: proof.commitment,
      signature: proof.signature,
      publicKeyJwk: proof.publicKeyJwk,
      actor: proof.actor,
      tileSalts: pruned.tileSalts,
      revealedLeafHashes: pruned.revealedLeafHashes,
      prunedNodes: pruned.prunedNodes,
      redactedTiles: pruned.redactedTiles,
      chain: Array.isArray(proof.chain) ? proof.chain.slice() : []
    };
    return { rgb: newRgb, proof: updatedProof, addedCount: merged.size - verification.redactedTiles.length };
  }

  global.RP = global.RP || {};
  global.RP.merkle = {
    TAG_LEAF,
    TAG_NODE,
    TAG_EMPTY,
    toHex,
    fromHex,
    toB64,
    fromB64,
    sha256,
    chooseTileSize,
    computeGrid,
    tileBounds,
    tileKey,
    rectToTiles,
    applyRedactionMask,
    buildTree,
    pruneTreeData,
    verifyProofBundle,
    reRedactProof
  };
})(window);
