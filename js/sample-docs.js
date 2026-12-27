(function (global) {
  'use strict';

  const W = 640;
  const H = 480;

  function drawLine(ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color || '#d6dce5';
    ctx.lineWidth = width || 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function renderHolerite(ctx) {
    ctx.fillStyle = '#fcfdff';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#142033';
    ctx.fillRect(0, 0, W, 68);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, 68, W, 4);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 18px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('DEMONSTRATIVO DE PAGAMENTO', 28, 34);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText('HORIZONTE ENGENHARIA LTDA  |  CNPJ 12.345.678/0001-90', 28, 54);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText('REF: 11/2026', 524, 34);

    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(28, 92, 584, 72);
    ctx.strokeStyle = '#cbd5e1';
    ctx.strokeRect(28, 92, 584, 72);

    ctx.fillStyle = '#475569';
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('COLABORADOR', 42, 114);
    ctx.fillText('CPF', 310, 114);
    ctx.fillText('MATRICULA', 485, 114);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 15px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('MARINA ALVES MONTEIRO', 42, 134);
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.fillText('384.912.047-62', 310, 134);
    ctx.fillText('004819-B', 485, 134);

    ctx.fillStyle = '#475569';
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Cargo: Engenheira de Sistemas Sr.', 42, 154);
    ctx.fillText('Banco 237  Ag 0412  CC 91823-4', 310, 154);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(28, 186, 584, 28);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText('COD', 40, 204);
    ctx.fillText('DESCRICAO', 96, 204);
    ctx.fillText('REF', 350, 204);
    ctx.fillText('PROVENTOS', 420, 204);
    ctx.fillText('DESCONTOS', 520, 204);

    const rows = [
      ['001', 'Salario Base Mensal', '30d', '14.200,00', ''],
      ['014', 'Adicional Tempo Servico', '5%', '710,00', ''],
      ['102', 'INSS Empregado', '14%', '', '908,85'],
      ['109', 'IRRF Retido na Fonte', '27.5%', '', '2.912,40'],
      ['215', 'Previdencia Privada', '4%', '', '568,00'],
      ['310', 'Auxilio Alimentacao', '22d', '1.120,00', '']
    ];

    let y = 236;
    rows.forEach(function (r, idx) {
      if (idx % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(28, y - 16, 584, 26);
      }
      ctx.fillStyle = '#0f172a';
      ctx.font = '12px ui-monospace, monospace';
      ctx.fillText(r[0], 40, y);
      ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(r[1], 96, y);
      ctx.font = '12px ui-monospace, monospace';
      ctx.fillText(r[2], 350, y);
      ctx.fillStyle = '#047857';
      ctx.fillText(r[3], 420, y);
      ctx.fillStyle = '#b91c1c';
      ctx.fillText(r[4], 520, y);
      y += 28;
    });

    drawLine(ctx, 28, 396, 612, 396, '#334155', 1.5);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText('TOTAL PROVENTOS: R$ 16.030,00', 40, 420);
    ctx.fillText('TOTAL DESCONTOS: R$ 4.389,25', 288, 420);

    ctx.fillStyle = '#ecfdf5';
    ctx.fillRect(390, 434, 222, 32);
    ctx.strokeStyle = '#10b981';
    ctx.strokeRect(390, 434, 222, 32);
    ctx.fillStyle = '#065f46';
    ctx.font = 'bold 13px ui-monospace, monospace';
    ctx.fillText('LIQUIDO: R$ 11.640,75', 406, 455);

    ctx.fillStyle = '#64748b';
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('DOCUMENTO SINTETICO PARA DEMONSTRACAO', 40, 455);
  }

  function renderPix(ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#064e3b';
    ctx.fillRect(0, 0, W, 82);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(28, 22, 36, 36);
    ctx.fillStyle = '#064e3b';
    ctx.font = 'bold 18px ui-monospace, monospace';
    ctx.fillText('PX', 35, 46);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Comprovante de Transferencia PIX', 80, 40);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText('27/12/2026 as 14:32:09 BRT   |   Liquidado', 80, 60);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(28, 106, 584, 72);
    ctx.strokeStyle = '#cbd5e1';
    ctx.strokeRect(28, 106, 584, 72);
    ctx.fillStyle = '#475569';
    ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('VALOR TRANSFERIDO', 44, 130);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 30px ui-monospace, monospace';
    ctx.fillText('R$ 3.850,00', 44, 164);
    ctx.fillStyle = '#059669';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText('TIPO: INSTANTANEA', 462, 146);

    const blocks = [
      {
        title: 'DESTINATARIO',
        y: 204,
        lines: [
          ['Nome', 'Lucas Ferreira Dias'],
          ['CPF', '***.741.892-**  (381.741.892-05)'],
          ['Instituicao', 'Banco Sul Digital S.A.'],
          ['Chave PIX', 'lucas.f.dias@exemplo.org']
        ]
      },
      {
        title: 'PAGADOR',
        y: 320,
        lines: [
          ['Nome', 'Clara Mendes Rocha'],
          ['CPF', '219.604.338-14'],
          ['Conta', 'Ag 0019  CC 440128-9'],
          ['ID E2E', 'E60701190202612271732ABCD9182734']
        ]
      }
    ];

    blocks.forEach(function (blk) {
      ctx.fillStyle = '#065f46';
      ctx.font = 'bold 11px ui-monospace, monospace';
      ctx.fillText(blk.title, 34, blk.y);
      drawLine(ctx, 28, blk.y + 8, 612, blk.y + 8, '#a7f3d0', 1.5);
      blk.lines.forEach(function (pair, i) {
        const ly = blk.y + 28 + i * 22;
        ctx.fillStyle = '#64748b';
        ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
        ctx.fillText(pair[0], 34, ly);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 12px ui-monospace, monospace';
        ctx.fillText(pair[1], 160, ly);
      });
    });

    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(28, 434, 584, 30);
    ctx.fillStyle = '#475569';
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('Autenticacao: 9B4C-71F0-22DE-8A13  |  Documento sintetico', 40, 453);
  }

  function renderContrato(ctx) {
    ctx.fillStyle = '#fffef9';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = '#1f2937';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, W - 40, H - 40);
    ctx.strokeStyle = '#9ca3af';
    ctx.lineWidth = 1;
    ctx.strokeRect(26, 26, W - 52, H - 52);

    ctx.fillStyle = '#111827';
    ctx.font = 'bold 17px ui-serif, Georgia, serif';
    ctx.fillText('CONTRATO DE PRESTACAO DE SERVICOS TECNICOS', 86, 62);
    ctx.fillStyle = '#4b5563';
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('INSTRUMENTO No. 2026-CT-0492   |   SAO PAULO / SP', 142, 82);
    drawLine(ctx, 44, 96, W - 44, 96, '#374151', 1);

    ctx.fillStyle = '#1f2937';
    ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('1. PARTES QUALIFICADAS', 44, 122);
    ctx.font = '12px ui-serif, Georgia, serif';
    ctx.fillText('CONTRATANTE: Atlas Logistica S.A., CNPJ 45.812.903/0001-11, representada por', 44, 144);
    ctx.fillText('Roberto Campos Neto, portador do RG 28.419.503-7 SSP/SP.', 44, 162);
    ctx.fillText('CONTRATADA: Norte Sistemas Ltda., CNPJ 71.209.344/0001-55, com sede na', 44, 188);
    ctx.fillText('Av. Paulista, 1900, conj. 82 - Bela Vista, Sao Paulo/SP.', 44, 206);

    ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('2. HONORARIOS E CONDICOES DE PAGAMENTO', 44, 240);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(42, 252, 556, 44);
    ctx.strokeStyle = '#f59e0b';
    ctx.strokeRect(42, 252, 556, 44);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 13px ui-monospace, monospace';
    ctx.fillText('VALOR MENSAL: R$ 28.500,00  (Vinte e oito mil e quinhentos reais)', 54, 272);
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('Vencimento: dia 05  |  Reajuste anual: IPCA  |  Multa rescisoria: 10%', 54, 289);

    ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('3. VIGENCIA E CONFIDENCIALIDADE', 44, 326);
    ctx.font = '12px ui-serif, Georgia, serif';
    ctx.fillText('O presente contrato vigora por 12 (doze) meses a contar de 01/01/2027.', 44, 348);
    ctx.fillText('As partes comprometem-se a manter sigilo sobre codigo-fonte, chaves e dados', 44, 366);
    ctx.fillText('financeiros trocados durante a execucao do escopo tecnico contratado.', 44, 384);

    drawLine(ctx, 56, 428, 260, 428, '#111827', 1);
    drawLine(ctx, 380, 428, 584, 428, '#111827', 1);
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#374151';
    ctx.fillText('CONTRATANTE', 118, 444);
    ctx.fillText('CONTRATADA', 446, 444);
  }

  const DOCS = {
    holerite: {
      id: 'holerite',
      title: 'Holerite Mensal',
      render: renderHolerite,
      suggestedRedactions: [
        { x: 304, y: 118, w: 146, h: 24 },
        { x: 304, y: 140, w: 220, h: 20 }
      ]
    },
    pix: {
      id: 'pix',
      title: 'Comprovante PIX',
      render: renderPix,
      suggestedRedactions: [
        { x: 152, y: 240, w: 290, h: 22 },
        { x: 152, y: 356, w: 160, h: 22 }
      ]
    },
    contrato: {
      id: 'contrato',
      title: 'Contrato de Servicos',
      render: renderContrato,
      suggestedRedactions: [
        { x: 42, y: 252, w: 556, h: 44 }
      ]
    }
  };

  function generateSampleRgb(docId) {
    const doc = DOCS[docId] || DOCS.holerite;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    doc.render(ctx);
    const data = ctx.getImageData(0, 0, W, H).data;
    const rgb = new Uint8Array(W * H * 3);
    for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
      rgb[j] = data[i];
      rgb[j + 1] = data[i + 1];
      rgb[j + 2] = data[i + 2];
    }
    return {
      width: W,
      height: H,
      rgb,
      title: doc.title,
      suggestedRedactions: doc.suggestedRedactions.slice()
    };
  }

  global.RP = global.RP || {};
  global.RP.samples = { DOCS, generateSampleRgb };
})(window);
