(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const merkle = global.RP.merkle;
  const pngCodec = global.RP.pngCodec;
  const cryptoApi = global.RP.crypto;
  const samples = global.RP.samples;

  const state = {
    mode: 'sign',
    showGrid: true,
    keyPair: null,
    currentDocId: 'holerite',
    source: { width: 640, height: 480, rgb: null, tileSize: 32, suggested: [] },
    signRedacted: new Set(),
    signedPngBytes: null,
    signedMeta: null,
    retarget: {
      loaded: null,
      newRedacted: new Set(),
      outputBytes: null,
      outputMeta: null
    },
    verify: {
      loaded: null,
      backupRgb: null,
      result: null,
      sigCheck: null,
      chainChecks: [],
      selectedTile: null
    },
    drag: { active: false, x0: 0, y0: 0, x1: 0, y1: 0 }
  };

  const el = {};

  function byId(id) {
    return document.getElementById(id);
  }

  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(2) + ' MB';
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.classList.add('hidden');
    }, 3200);
  }

  function buildBrandMark() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '22');
    svg.setAttribute('height', '22');
    svg.setAttribute('fill', 'none');

    const outer = document.createElementNS(SVG_NS, 'rect');
    outer.setAttribute('x', '2');
    outer.setAttribute('y', '2');
    outer.setAttribute('width', '20');
    outer.setAttribute('height', '20');
    outer.setAttribute('rx', '4');
    outer.setAttribute('stroke', '#10b981');
    outer.setAttribute('stroke-width', '2');
    svg.appendChild(outer);

    const b1 = document.createElementNS(SVG_NS, 'rect');
    b1.setAttribute('x', '5');
    b1.setAttribute('y', '6');
    b1.setAttribute('width', '6');
    b1.setAttribute('height', '4');
    b1.setAttribute('fill', '#10b981');
    svg.appendChild(b1);

    const b2 = document.createElementNS(SVG_NS, 'rect');
    b2.setAttribute('x', '5');
    b2.setAttribute('y', '13');
    b2.setAttribute('width', '14');
    b2.setAttribute('height', '5');
    b2.setAttribute('fill', '#f59e0b');
    svg.appendChild(b2);

    const b3 = document.createElementNS(SVG_NS, 'rect');
    b3.setAttribute('x', '13');
    b3.setAttribute('y', '6');
    b3.setAttribute('width', '6');
    b3.setAttribute('height', '4');
    b3.setAttribute('fill', '#38bdf8');
    svg.appendChild(b3);

    el.brandMark.replaceChildren(svg);
  }

  function downloadBytes(bytes, filename, mime) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function updateKeyUi() {
    if (!state.keyPair) return;
    const fp = state.keyPair.fingerprint;
    el.headerKeyFp.textContent = fp.slice(0, 12) + '...';
    el.panelKeyFp.textContent = fp;
    el.headerIdenticon.replaceChildren(cryptoApi.buildIdenticonSvg(fp, 32));
    el.panelIdenticon.replaceChildren(cryptoApi.buildIdenticonSvg(fp, 44));
  }

  function updateCommitmentCard(proof, proofChunkBytes) {
    if (!proof || !proof.commitment) {
      el.kvRoot.textContent = '-';
      el.kvProofSize.textContent = '-';
      el.kvTimestamp.textContent = '-';
      el.kvDims.textContent = '-';
      return;
    }
    const c = proof.commitment;
    el.kvRoot.textContent = c.merkleRoot;
    el.kvProofSize.textContent = proofChunkBytes ? formatBytes(proofChunkBytes) + ' (deflate)' : 'embutido';
    el.kvTimestamp.textContent = c.timestamp;
    el.kvDims.textContent = c.width + ' x ' + c.height + ' | tile ' + c.tileSize + 'px';
  }

  function setStatus(text, kind) {
    el.viewportStatus.textContent = text;
    el.viewportStatus.className = 'status-pill' + (kind ? ' ' + kind : '');
  }

  function activeCanvasData() {
    if (state.mode === 'sign') {
      return {
        width: state.source.width,
        height: state.source.height,
        rgb: state.source.rgb,
        tileSize: state.source.tileSize
      };
    }
    if (state.mode === 'retarget' && state.retarget.loaded) {
      return {
        width: state.retarget.loaded.width,
        height: state.retarget.loaded.height,
        rgb: state.retarget.loaded.rgb,
        tileSize: state.retarget.loaded.proof.commitment.tileSize
      };
    }
    if (state.mode === 'verify' && state.verify.loaded) {
      const ts = state.verify.loaded.proof && state.verify.loaded.proof.commitment
        ? state.verify.loaded.proof.commitment.tileSize
        : merkle.chooseTileSize(state.verify.loaded.width, state.verify.loaded.height);
      return {
        width: state.verify.loaded.width,
        height: state.verify.loaded.height,
        rgb: state.verify.loaded.rgb,
        tileSize: ts
      };
    }
    return null;
  }

  function renderCanvas() {
    const canvas = el.mainCanvas;
    const ctx = canvas.getContext('2d');
    const data = activeCanvasData();

    if (!data || !data.rgb) {
      canvas.width = 640;
      canvas.height = 480;
      ctx.fillStyle = '#0d131b';
      ctx.fillRect(0, 0, 640, 480);
      ctx.fillStyle = '#64748b';
      ctx.font = '14px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Carregue um PNG assinado ou gere um no modo 1.', 320, 240);
      ctx.textAlign = 'left';
      el.imageMeta.textContent = 'sem imagem';
      return;
    }

    canvas.width = data.width;
    canvas.height = data.height;
    ctx.putImageData(pngCodec.rgbToImageData(data.width, data.height, data.rgb), 0, 0);

    const grid = merkle.computeGrid(data.width, data.height, data.tileSize);
    el.imageMeta.textContent = data.width + ' x ' + data.height + ' | RGB-8 | tile ' + data.tileSize + 'px (' + grid.cols + 'x' + grid.rows + ')';

    if (state.showGrid) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      for (let x = data.tileSize; x < data.width; x += data.tileSize) {
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, data.height);
        ctx.stroke();
      }
      for (let y = data.tileSize; y < data.height; y += data.tileSize) {
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(data.width, y + 0.5);
        ctx.stroke();
      }
    }

    if (state.mode === 'sign') {
      drawTileSet(ctx, state.signRedacted, data, 'rgba(245, 158, 11, 0.36)', '#f59e0b');
    } else if (state.mode === 'retarget' && state.retarget.loaded) {
      const prevSet = new Set(state.retarget.loaded.proof.redactedTiles || []);
      drawTileSet(ctx, prevSet, data, 'rgba(148, 163, 184, 0.35)', '#94a3b8');
      drawTileSet(ctx, state.retarget.newRedacted, data, 'rgba(245, 158, 11, 0.42)', '#f59e0b');
    } else if (state.mode === 'verify' && state.verify.result) {
      const r = state.verify.result;
      if (state.showGrid) {
        drawTileSet(ctx, new Set(r.verifiedTiles), data, 'rgba(16, 185, 129, 0.09)', 'rgba(16, 185, 129, 0.35)');
      }
      drawTileSet(ctx, new Set(r.redactedTiles), data, 'rgba(245, 158, 11, 0.22)', 'rgba(245, 158, 11, 0.85)');
      drawTileSet(ctx, new Set(r.tamperedTiles), data, 'rgba(239, 68, 68, 0.42)', '#ef4444', 2);

      if (state.verify.selectedTile) {
        const parts = state.verify.selectedTile.split(',');
        const b = merkle.tileBounds(Number(parts[0]), Number(parts[1]), data.width, data.height, data.tileSize);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(b.x + 1, b.y + 1, b.tw - 2, b.th - 2);
      }
    }

    if (state.drag.active && (state.mode === 'sign' || state.mode === 'retarget')) {
      const rx = Math.min(state.drag.x0, state.drag.x1);
      const ry = Math.min(state.drag.y0, state.drag.y1);
      const rw = Math.abs(state.drag.x1 - state.drag.x0);
      const rh = Math.abs(state.drag.y1 - state.drag.y0);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
      ctx.setLineDash([]);
    }
  }

  function drawTileSet(ctx, tileSet, data, fill, stroke, lineWidth) {
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth || 1;
    tileSet.forEach(function (k) {
      const parts = k.split(',');
      const b = merkle.tileBounds(Number(parts[0]), Number(parts[1]), data.width, data.height, data.tileSize);
      ctx.fillRect(b.x, b.y, b.tw, b.th);
      ctx.strokeRect(b.x + 0.5, b.y + 0.5, b.tw - 1, b.th - 1);
    });
  }

  function updateSignStats() {
    const grid = merkle.computeGrid(state.source.width, state.source.height, state.source.tileSize);
    el.statTotalSign.textContent = String(grid.cols * grid.rows);
    el.statRedactSign.textContent = String(state.signRedacted.size);
  }

  function updateRetargetStats() {
    if (!state.retarget.loaded) {
      el.statPrevRedactB.textContent = '0';
      el.statNewRedactB.textContent = '0';
      el.btnApplyRetarget.disabled = true;
      return;
    }
    const prevCount = (state.retarget.loaded.proof.redactedTiles || []).length;
    el.statPrevRedactB.textContent = String(prevCount);
    el.statNewRedactB.textContent = String(state.retarget.newRedacted.size);
    el.btnApplyRetarget.disabled = false;
  }

  function loadSampleDoc(docId) {
    state.currentDocId = docId;
    const sample = samples.generateSampleRgb(docId);
    state.source = {
      width: sample.width,
      height: sample.height,
      rgb: sample.rgb,
      tileSize: merkle.chooseTileSize(sample.width, sample.height),
      suggested: sample.suggestedRedactions
    };
    state.signRedacted.clear();
    document.querySelectorAll('.doc-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.doc === docId);
    });
    updateSignStats();
    setStatus('Documento pronto', '');
    renderCanvas();
  }

  function applySuggestedRedactions() {
    state.signRedacted.clear();
    state.source.suggested.forEach(function (rect) {
      const tiles = merkle.rectToTiles(rect, state.source.width, state.source.height, state.source.tileSize);
      tiles.forEach(function (k) { state.signRedacted.add(k); });
    });
    updateSignStats();
    renderCanvas();
    showToast('Tarjas sugeridas alinhadas aos tiles.');
  }

  async function signAndExport() {
    if (!state.keyPair || !state.source.rgb) return;
    try {
      setStatus('Assinando Quadtree...', 'warn');
      const { width, height, rgb, tileSize } = state.source;
      const tree = await merkle.buildTree({ width, height, rgb, tileSize });
      const commitment = {
        v: 1,
        width,
        height,
        tileSize,
        merkleRoot: tree.rootHex,
        timestamp: new Date().toISOString(),
        keyFingerprint: state.keyPair.fingerprint
      };
      const signature = await cryptoApi.signCommitment(state.keyPair.privateKey, commitment);
      const pruned = merkle.pruneTreeData(
        tree.grid,
        tree.nodeHashes,
        tree.leafHashes,
        tree.salts,
        state.signRedacted,
        null
      );
      const redactedRgb = merkle.applyRedactionMask(rgb, width, height, tileSize, state.signRedacted);
      const proof = {
        version: 1,
        commitment,
        signature,
        publicKeyJwk: state.keyPair.publicJwk,
        actor: (el.actorNameA.value || 'Emissor A').trim(),
        tileSalts: pruned.tileSalts,
        revealedLeafHashes: pruned.revealedLeafHashes,
        prunedNodes: pruned.prunedNodes,
        redactedTiles: pruned.redactedTiles,
        chain: []
      };

      const pngBytes = await pngCodec.encodePngRgb({
        width,
        height,
        rgb: redactedRgb,
        proofPayload: proof
      });
      const decoded = await pngCodec.decodePngRgb(pngBytes);
      const mkChunk = decoded.chunks.find(function (c) { return c.type === pngCodec.PROOF_CHUNK; });

      state.signedPngBytes = pngBytes;
      state.signedMeta = { proof, chunkSize: mkChunk ? mkChunk.length : 0 };
      el.btnDownloadSigned.disabled = false;
      el.btnSendToB.disabled = false;
      el.btnSendToVerifyFromA.disabled = false;
      updateCommitmentCard(proof, mkChunk ? mkChunk.length : 0);
      setStatus('PNG assinado (' + formatBytes(pngBytes.length) + ')', 'ok');
      showToast('PNG gerado com ' + pruned.prunedNodes.length + ' subarvore(s) podada(s).');
    } catch (err) {
      setStatus('Erro ao assinar', 'bad');
      showToast(err.message);
    }
  }

  async function loadPngIntoRetarget(bytes) {
    try {
      const decoded = await pngCodec.decodePngRgb(bytes);
      if (!decoded.proof || !decoded.proof.commitment) {
        throw new Error('Este PNG nao contem chunk mkPr.');
      }
      const sigCheck = await cryptoApi.verifyCommitment(
        decoded.proof.publicKeyJwk,
        decoded.proof.commitment,
        decoded.proof.signature
      );
      const merkleCheck = await merkle.verifyProofBundle({
        width: decoded.width,
        height: decoded.height,
        rgb: decoded.rgb,
        proof: decoded.proof
      });
      if (!sigCheck.valid || !merkleCheck.valid) {
        el.chainStatusB.className = 'callout bad';
        el.chainStatusB.textContent = 'Rejeitado: ' + (sigCheck.reason || merkleCheck.reason);
        state.retarget.loaded = null;
        updateRetargetStats();
        renderCanvas();
        return;
      }

      state.retarget.loaded = decoded;
      state.retarget.newRedacted.clear();
      state.retarget.outputBytes = null;
      el.btnDownloadC.disabled = true;
      el.btnSendCToVerify.disabled = true;
      el.chainStatusB.className = 'callout ok';
      el.chainStatusB.textContent = 'Assinatura de ' + (decoded.proof.actor || 'Emissor A') + ' valida. Marque novas tarjas para B.';
      const mkChunk = decoded.chunks.find(function (c) { return c.type === pngCodec.PROOF_CHUNK; });
      updateCommitmentCard(decoded.proof, mkChunk ? mkChunk.length : 0);
      updateRetargetStats();
      setStatus('Pronto para re-tarjar (B)', 'ok');
      renderCanvas();
    } catch (err) {
      el.chainStatusB.className = 'callout bad';
      el.chainStatusB.textContent = err.message;
      showToast(err.message);
    }
  }

  async function applyRetargetAndExport() {
    if (!state.retarget.loaded) return;
    try {
      const loaded = state.retarget.loaded;
      const result = await merkle.reRedactProof({
        width: loaded.width,
        height: loaded.height,
        rgb: loaded.rgb,
        proof: loaded.proof,
        additionalRedactedKeys: state.retarget.newRedacted
      });

      if (el.chkAppendB.checked && state.keyPair) {
        const sortedNew = Array.from(state.retarget.newRedacted).sort().join('|');
        const redHashBytes = await merkle.sha256(new TextEncoder().encode(sortedNew));
        const entry = {
          actor: (el.actorNameB.value || 'Intermediario B').trim(),
          timestamp: new Date().toISOString(),
          prevRoot: result.proof.commitment.merkleRoot,
          newRedactionCount: result.addedCount,
          redactedHash: merkle.toHex(redHashBytes),
          keyFingerprint: state.keyPair.fingerprint,
          publicKeyJwk: state.keyPair.publicJwk,
          signature: ''
        };
        entry.signature = await cryptoApi.signChainEntry(state.keyPair.privateKey, entry);
        result.proof.chain.push(entry);
      }

      const outBytes = await pngCodec.encodePngRgb({
        width: loaded.width,
        height: loaded.height,
        rgb: result.rgb,
        proofPayload: result.proof
      });

      state.retarget.outputBytes = outBytes;
      state.retarget.loaded = await pngCodec.decodePngRgb(outBytes);
      state.retarget.newRedacted.clear();
      el.btnDownloadC.disabled = false;
      el.btnSendCToVerify.disabled = false;
      updateRetargetStats();
      const mkChunk = state.retarget.loaded.chunks.find(function (c) { return c.type === pngCodec.PROOF_CHUNK; });
      updateCommitmentCard(result.proof, mkChunk ? mkChunk.length : 0);
      el.chainStatusB.className = 'callout ok';
      el.chainStatusB.textContent = 'PNG (C) gerado com +' + result.addedCount + ' tile(s) tarjado(s). Assinatura de A preservada intacta.';
      setStatus('Re-tarja concluida (C)', 'ok');
      renderCanvas();
      showToast('Re-tarjamento concluido mantendo assinatura original valida.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function inspectPngBytes(bytes) {
    try {
      const decoded = await pngCodec.decodePngRgb(bytes);
      state.verify.loaded = decoded;
      state.verify.backupRgb = new Uint8Array(decoded.rgb);
      state.verify.selectedTile = null;
      await runForensicCheck();
    } catch (err) {
      el.verifyBanner.className = 'verify-banner bad';
      el.verifyTitle.textContent = 'Falha ao ler PNG';
      el.verifyDetail.textContent = err.message;
      setStatus('PNG invalido', 'bad');
    }
  }

  async function runForensicCheck() {
    const loaded = state.verify.loaded;
    if (!loaded) return;

    renderChunkList(loaded.chunks);

    if (!loaded.proof || !loaded.proof.commitment) {
      state.verify.result = null;
      el.verifyBanner.className = 'verify-banner bad';
      el.verifyTitle.textContent = 'Sem prova criptografica (mkPr ausente)';
      el.verifyDetail.textContent = 'Este PNG nao contem compromisso Merkle nem assinatura ECDSA.';
      el.btnSimulateTamper.disabled = true;
      el.btnRestoreOriginal.disabled = true;
      el.chainList.replaceChildren();
      setStatus('Sem chunk mkPr', 'bad');
      renderCanvas();
      return;
    }

    const sigCheck = await cryptoApi.verifyCommitment(
      loaded.proof.publicKeyJwk,
      loaded.proof.commitment,
      loaded.proof.signature
    );
    const merkleRes = await merkle.verifyProofBundle({
      width: loaded.width,
      height: loaded.height,
      rgb: loaded.rgb,
      proof: loaded.proof
    });

    const chainEntries = Array.isArray(loaded.proof.chain) ? loaded.proof.chain : [];
    const chainChecks = [];
    for (let i = 0; i < chainEntries.length; i += 1) {
      const ok = await cryptoApi.verifyChainEntry(chainEntries[i]);
      chainChecks.push({ entry: chainEntries[i], valid: ok });
    }

    state.verify.result = merkleRes;
    state.verify.sigCheck = sigCheck;
    state.verify.chainChecks = chainChecks;

    el.statOkVerify.textContent = String(merkleRes.verifiedTiles.length);
    el.statPrunedVerify.textContent = String(merkleRes.redactedTiles.length);
    el.statTamperedVerify.textContent = String(merkleRes.tamperedTiles.length);
    el.statSubtreeVerify.textContent = String(merkleRes.prunedSubtrees);

    const allChainValid = chainChecks.every(function (item) { return item.valid; });
    const allOk = sigCheck.valid && merkleRes.valid && allChainValid;
    if (allOk) {
      el.verifyBanner.className = 'verify-banner ok';
      el.verifyTitle.textContent = 'Integridade e assinatura verificadas';
      el.verifyDetail.textContent = 'Raiz Merkle coincide e ECDSA P-256 valida' + (chainChecks.length ? ' (+' + chainChecks.length + ' co-assinatura(s)).' : '.');
      setStatus('Verificacao valida', 'ok');
    } else {
      el.verifyBanner.className = 'verify-banner bad';
      el.verifyTitle.textContent = 'Adulteracao ou falha criptografica detectada';
      el.verifyDetail.textContent = merkleRes.reason || sigCheck.reason || 'Co-assinatura invalida na cadeia.';
      setStatus('Adulteracao detectada', 'bad');
    }

    el.btnSimulateTamper.disabled = merkleRes.verifiedTiles.length === 0;
    el.btnRestoreOriginal.disabled = false;

    const mkChunk = loaded.chunks.find(function (c) { return c.type === pngCodec.PROOF_CHUNK; });
    updateCommitmentCard(loaded.proof, mkChunk ? mkChunk.length : 0);
    renderChainList(loaded.proof, sigCheck, chainChecks);
    updateTileInspector();
    renderCanvas();
  }

  function renderChunkList(chunks) {
    el.chunkList.replaceChildren();
    chunks.forEach(function (c) {
      const row = document.createElement('div');
      row.className = 'chunk-row';

      const left = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = c.type;
      left.appendChild(strong);
      left.appendChild(document.createTextNode('  ' + formatBytes(c.length)));

      const right = document.createElement('span');
      right.className = 'pill-tag ' + (c.type === pngCodec.PROOF_CHUNK ? 'mk' : (c.crcValid ? 'ok' : 'bad'));
      right.textContent = 'CRC ' + c.crcHex;

      row.appendChild(left);
      row.appendChild(right);
      el.chunkList.appendChild(row);
    });
  }

  function renderChainList(proof, rootSigCheck, chainChecks) {
    el.chainList.replaceChildren();

    function appendItem(actor, fp, subtitle, valid) {
      const item = document.createElement('div');
      item.className = 'chain-item';

      const left = document.createElement('div');
      left.className = 'chain-item-left';
      left.appendChild(cryptoApi.buildIdenticonSvg(fp, 24));

      const meta = document.createElement('div');
      meta.className = 'chain-item-meta';
      const title = document.createElement('strong');
      title.textContent = actor;
      const sub = document.createElement('span');
      sub.className = 'mono muted';
      sub.textContent = fp.slice(0, 14) + '... ' + subtitle;
      meta.appendChild(title);
      meta.appendChild(sub);
      left.appendChild(meta);

      const tag = document.createElement('span');
      tag.className = 'pill-tag ' + (valid ? 'ok' : 'bad');
      tag.textContent = valid ? 'VALIDA' : 'INVALIDA';

      item.appendChild(left);
      item.appendChild(tag);
      el.chainList.appendChild(item);
    }

    appendItem(proof.actor || 'Emissor A', proof.commitment.keyFingerprint, '(raiz)', rootSigCheck.valid);
    chainChecks.forEach(function (c) {
      appendItem(c.entry.actor || 'Intermediario', c.entry.keyFingerprint, '(+' + c.entry.newRedactionCount + ' tarjas)', c.valid);
    });
  }

  function updateTileInspector() {
    const k = state.verify.selectedTile;
    const res = state.verify.result;
    if (!k || !res) {
      el.tileInspectorText.textContent = 'Clique em qualquer tile do canvas para inspecionar estado, coordenadas e hash.';
      return;
    }
    const parts = k.split(',');
    const tx = Number(parts[0]);
    const ty = Number(parts[1]);
    const b = merkle.tileBounds(tx, ty, state.verify.loaded.width, state.verify.loaded.height, res.tileSize);
    let status = 'desconhecido';
    if (res.tamperedTiles.indexOf(k) !== -1) status = 'ADULTERADO';
    else if (res.redactedTiles.indexOf(k) !== -1) status = 'PODADO (sal descartado)';
    else if (res.verifiedTiles.indexOf(k) !== -1) status = 'VERIFICADO';
    const leaf = res.leafHashes[k] ? merkle.toHex(res.leafHashes[k]).slice(0, 20) + '...' : 'oculto na subarvore';
    el.tileInspectorText.textContent = 'tile=(' + tx + ',' + ty + ') px=(' + b.x + ',' + b.y + ') ' + b.tw + 'x' + b.th + ' | estado=' + status + ' | hash=' + leaf;
  }

  async function simulateTamper() {
    const loaded = state.verify.loaded;
    const res = state.verify.result;
    if (!loaded || !res || res.verifiedTiles.length === 0) return;

    const targetKey = res.verifiedTiles[Math.floor(res.verifiedTiles.length / 2)];
    const parts = targetKey.split(',');
    const b = merkle.tileBounds(Number(parts[0]), Number(parts[1]), loaded.width, loaded.height, res.tileSize);
    const px = b.x + Math.floor(b.tw / 2);
    const py = b.y + Math.floor(b.th / 2);
    const idx = (py * loaded.width + px) * 3;
    loaded.rgb[idx] = (loaded.rgb[idx] + 1) & 0xff;
    state.verify.selectedTile = targetKey;
    await runForensicCheck();
    showToast('1 byte alterado no tile (' + targetKey + '). Verificador isolou a fraude.');
  }

  async function restoreOriginal() {
    if (!state.verify.loaded || !state.verify.backupRgb) return;
    state.verify.loaded.rgb = new Uint8Array(state.verify.backupRgb);
    await runForensicCheck();
    showToast('Bytes originais restaurados.');
  }

  function switchMode(mode) {
    state.mode = mode;
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    el.panelSign.classList.toggle('hidden', mode !== 'sign');
    el.panelRetarget.classList.toggle('hidden', mode !== 'retarget');
    el.panelVerify.classList.toggle('hidden', mode !== 'verify');

    if (mode === 'sign') {
      el.canvasHint.textContent = 'Arraste sobre o documento para marcar retangulos de tarja (snap automatico para tiles).';
      setStatus('Modo assinatura', '');
    } else if (mode === 'retarget') {
      el.canvasHint.textContent = 'Arraste para adicionar novas tarjas irreversiveis como Intermediario B.';
      setStatus(state.retarget.loaded ? 'Pronto para re-tarjar (B)' : 'Aguardando PNG de A', '');
    } else {
      el.canvasHint.textContent = 'Clique em qualquer tile para inspecionar seu estado Merkle ou simule adulteracao.';
      setStatus(state.verify.result ? (state.verify.result.valid ? 'Verificacao valida' : 'Adulteracao detectada') : 'Aguardando PNG', '');
    }
    renderCanvas();
  }

  function canvasCoords(evt) {
    const rect = el.mainCanvas.getBoundingClientRect();
    const scaleX = el.mainCanvas.width / rect.width;
    const scaleY = el.mainCanvas.height / rect.height;
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY
    };
  }

  async function handleFileDropOrPick(file) {
    if (!file) return;
    if (state.mode === 'verify') {
      const buf = await file.arrayBuffer();
      await inspectPngBytes(new Uint8Array(buf));
    } else if (state.mode === 'retarget') {
      const buf = await file.arrayBuffer();
      await loadPngIntoRetarget(new Uint8Array(buf));
    } else {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        const flat = pngCodec.flattenSourceToRgb(img, 1024);
        state.source = {
          width: flat.width,
          height: flat.height,
          rgb: flat.rgb,
          tileSize: merkle.chooseTileSize(flat.width, flat.height),
          suggested: []
        };
        state.signRedacted.clear();
        updateSignStats();
        renderCanvas();
        showToast('Imagem achatada para RGB-8 (' + flat.width + 'x' + flat.height + '), metadados removidos.');
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        showToast('Falha ao carregar imagem.');
      };
      img.src = url;
    }
  }

  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchMode(btn.dataset.mode);
      });
    });

    document.querySelectorAll('.doc-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        loadSampleDoc(btn.dataset.doc);
      });
    });

    el.toggleGrid.addEventListener('change', function () {
      state.showGrid = el.toggleGrid.checked;
      renderCanvas();
    });

    el.btnClearBoxes.addEventListener('click', function () {
      if (state.mode === 'sign') {
        state.signRedacted.clear();
        updateSignStats();
      } else if (state.mode === 'retarget') {
        state.retarget.newRedacted.clear();
        updateRetargetStats();
      }
      renderCanvas();
    });

    el.btnApplySuggested.addEventListener('click', applySuggestedRedactions);
    el.btnSignExport.addEventListener('click', signAndExport);
    el.btnDownloadSigned.addEventListener('click', function () {
      if (state.signedPngBytes) downloadBytes(state.signedPngBytes, 'documento-assinado-A.png', 'image/png');
    });
    el.btnSendToB.addEventListener('click', async function () {
      if (!state.signedPngBytes) return;
      switchMode('retarget');
      await loadPngIntoRetarget(state.signedPngBytes);
    });
    el.btnSendToVerifyFromA.addEventListener('click', async function () {
      if (!state.signedPngBytes) return;
      switchMode('verify');
      await inspectPngBytes(state.signedPngBytes);
    });

    el.btnApplyRetarget.addEventListener('click', applyRetargetAndExport);
    el.btnDownloadC.addEventListener('click', function () {
      if (state.retarget.outputBytes) downloadBytes(state.retarget.outputBytes, 'documento-retarjado-C.png', 'image/png');
    });
    el.btnSendCToVerify.addEventListener('click', async function () {
      if (!state.retarget.outputBytes) return;
      switchMode('verify');
      await inspectPngBytes(state.retarget.outputBytes);
    });

    el.btnSimulateTamper.addEventListener('click', simulateTamper);
    el.btnRestoreOriginal.addEventListener('click', restoreOriginal);

    el.inputSourceImage.addEventListener('change', function (e) {
      handleFileDropOrPick(e.target.files[0]);
      e.target.value = '';
    });
    el.inputSignedForB.addEventListener('change', function (e) {
      handleFileDropOrPick(e.target.files[0]);
      e.target.value = '';
    });
    el.inputVerifyPng.addEventListener('change', function (e) {
      handleFileDropOrPick(e.target.files[0]);
      e.target.value = '';
    });

    el.btnNewKey.addEventListener('click', async function () {
      state.keyPair = await cryptoApi.generateKeyPair();
      updateKeyUi();
      showToast('Novo par ECDSA P-256 gerado.');
    });

    el.btnExportPub.addEventListener('click', function () {
      if (!state.keyPair) return;
      const bytes = new TextEncoder().encode(JSON.stringify(state.keyPair.publicJwk, null, 2));
      downloadBytes(bytes, 'chave-publica-p256.jwk', 'application/json');
    });

    el.btnExportPriv.addEventListener('click', function () {
      if (!state.keyPair) return;
      const bytes = new TextEncoder().encode(JSON.stringify(state.keyPair.privateJwk, null, 2));
      downloadBytes(bytes, 'chave-privada-p256.jwk', 'application/json');
    });

    el.inputImportJwk.addEventListener('change', async function (e) {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const jwk = JSON.parse(await file.text());
        if (jwk.d) {
          state.keyPair = await cryptoApi.importPrivateJwk(jwk);
          updateKeyUi();
          showToast('Chave privada ECDSA P-256 importada.');
        } else {
          const fp = await cryptoApi.publicKeyFingerprint(jwk);
          showToast('Chave publica valida (fp ' + fp.slice(0, 12) + '...).');
        }
      } catch (err) {
        showToast('JWK invalido: ' + err.message);
      }
    });

    el.mainCanvas.addEventListener('pointerdown', function (e) {
      const pt = canvasCoords(e);
      if (state.mode === 'verify' && state.verify.result) {
        const ts = state.verify.result.tileSize;
        const tx = Math.floor(pt.x / ts);
        const ty = Math.floor(pt.y / ts);
        state.verify.selectedTile = merkle.tileKey(tx, ty);
        updateTileInspector();
        renderCanvas();
        return;
      }
      if (state.mode === 'retarget' && !state.retarget.loaded) return;
      state.drag.active = true;
      state.drag.x0 = pt.x;
      state.drag.y0 = pt.y;
      state.drag.x1 = pt.x;
      state.drag.y1 = pt.y;
      el.mainCanvas.setPointerCapture(e.pointerId);
    });

    el.mainCanvas.addEventListener('pointermove', function (e) {
      if (!state.drag.active) return;
      const pt = canvasCoords(e);
      state.drag.x1 = pt.x;
      state.drag.y1 = pt.y;
      renderCanvas();
    });

    el.mainCanvas.addEventListener('pointerup', function (e) {
      if (!state.drag.active) return;
      state.drag.active = false;
      try { el.mainCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
      const data = activeCanvasData();
      if (!data) return;
      const rect = {
        x: Math.min(state.drag.x0, state.drag.x1),
        y: Math.min(state.drag.y0, state.drag.y1),
        w: Math.abs(state.drag.x1 - state.drag.x0),
        h: Math.abs(state.drag.y1 - state.drag.y0)
      };
      if (rect.w < 4 && rect.h < 4) {
        const tx = Math.floor(state.drag.x0 / data.tileSize);
        const ty = Math.floor(state.drag.y0 / data.tileSize);
        const k = merkle.tileKey(tx, ty);
        if (state.mode === 'sign') {
          if (state.signRedacted.has(k)) state.signRedacted.delete(k);
          else state.signRedacted.add(k);
          updateSignStats();
        } else if (state.mode === 'retarget' && state.retarget.loaded) {
          const prev = state.retarget.loaded.proof.redactedTiles || [];
          if (prev.indexOf(k) === -1) {
            if (state.retarget.newRedacted.has(k)) state.retarget.newRedacted.delete(k);
            else state.retarget.newRedacted.add(k);
            updateRetargetStats();
          }
        }
      } else {
        const tiles = merkle.rectToTiles(rect, data.width, data.height, data.tileSize);
        if (state.mode === 'sign') {
          tiles.forEach(function (k) { state.signRedacted.add(k); });
          updateSignStats();
        } else if (state.mode === 'retarget' && state.retarget.loaded) {
          const prev = new Set(state.retarget.loaded.proof.redactedTiles || []);
          tiles.forEach(function (k) {
            if (!prev.has(k)) state.retarget.newRedacted.add(k);
          });
          updateRetargetStats();
        }
      }
      renderCanvas();
    });

    el.canvasStage.addEventListener('dragover', function (e) {
      e.preventDefault();
      el.dropOverlay.classList.remove('hidden');
    });
    el.canvasStage.addEventListener('dragleave', function () {
      el.dropOverlay.classList.add('hidden');
    });
    el.canvasStage.addEventListener('drop', function (e) {
      e.preventDefault();
      el.dropOverlay.classList.add('hidden');
      const file = e.dataTransfer && e.dataTransfer.files ? e.dataTransfer.files[0] : null;
      if (file) handleFileDropOrPick(file);
    });
  }

  async function init() {
    [
      'brandMark', 'headerIdenticon', 'headerKeyFp', 'viewportStatus', 'imageMeta',
      'toggleGrid', 'btnClearBoxes', 'canvasStage', 'mainCanvas', 'dropOverlay',
      'canvasHint', 'panelSign', 'panelRetarget', 'panelVerify', 'inputSourceImage',
      'btnApplySuggested', 'actorNameA', 'statTotalSign', 'statRedactSign',
      'btnSignExport', 'btnDownloadSigned', 'btnSendToB', 'btnSendToVerifyFromA',
      'inputSignedForB', 'actorNameB', 'chkAppendB', 'statPrevRedactB',
      'statNewRedactB', 'chainStatusB', 'btnApplyRetarget', 'btnDownloadC',
      'btnSendCToVerify', 'inputVerifyPng', 'verifyBanner', 'verifyTitle',
      'verifyDetail', 'statOkVerify', 'statPrunedVerify', 'statTamperedVerify',
      'statSubtreeVerify', 'btnSimulateTamper', 'btnRestoreOriginal',
      'tileInspectorText', 'chainList', 'chunkList', 'panelIdenticon',
      'panelKeyFp', 'btnNewKey', 'btnExportPub', 'btnExportPriv', 'inputImportJwk',
      'kvRoot', 'kvProofSize', 'kvTimestamp', 'kvDims', 'toast'
    ].forEach(function (id) { el[id] = byId(id); });

    buildBrandMark();
    bindEvents();
    loadSampleDoc('holerite');

    try {
      state.keyPair = await cryptoApi.generateKeyPair();
      updateKeyUi();
    } catch (err) {
      showToast('Web Crypto indisponivel: ' + err.message);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
