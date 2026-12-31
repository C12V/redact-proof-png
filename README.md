# redact-proof-png

[![CI](https://github.com/C12V/redact-proof-png/actions/workflows/ci.yml/badge.svg)](https://github.com/C12V/redact-proof-png/actions/workflows/ci.yml)

Ferramenta web offline para aplicar tarjas irreversiveis em documentos PNG mantendo prova criptográfica de autenticidade dos trechos não tarjados em um único arquivo `.png`.

Todo o processamento roda no navegador via Web Crypto API e `CompressionStream`/`DecompressionStream`, sem servidor, sem CDNs externas e sem dependências npm.

## Como funciona

1. **Normalizacao RGB-8 canônica (`js/png-codec.js`, `js/crc32.js`)**
   A imagem de entrada e achatada sobre fundo branco (`alpha=255`), eliminando metadados EXIF, XMP e ICC. A saída e gravada por um codificador PNG RGB-8 próprio (`colorType=2`, `bitDepth=8`, filtro `0`), com chunk ancilar `mkPr` (comprimido em `deflate`, protegido por CRC-32 ISO 3309).

2. **Quadtree Merkle com sal e separacao de dominio (`js/merkle-quadtree.js`)**
   A imagem e dividida em tiles `32x32` (ou `64x64` quando `max(largura, altura) > 1024`), cada um com sal criptográfico de 16 bytes gerado por `crypto.getRandomValues`:
   - Folha: `SHA-256(0x00 || x || y || tw || th || salt16 || rgb)`
   - No interno: `SHA-256(0x01 || depth || qx || qy || h0 || h1 || h2 || h3)`
   - Quadrante ausente: `SHA-256(0x02 || depth || qx || qy)`

   Subarvores inteiramente tarjadas são podadas: seus pixels são substituidos por mascara opaca e seus sais são descartados, preservando apenas o hash agregado da subarvore.

3. **Assinatura ECDSA P-256 (`js/crypto-sign.js`)**
   Assina um compromisso canônico contendo versão, dimensões, tamanho de tile, `merkleRoot`, carimbo UTC e fingerprint SHA-256 da chave publica. Inclui exportação/importação em JWK e identicon SVG deterministico.

4. **Re-tarjamento transitivo (A -> B -> C)**
   Quem recebe um PNG assinado por A pode aplicar novas tarjas como B e emitir um novo PNG para C sem precisar da chave privada de A. Os sais dos novos tiles tarjados são descartados e substituidos pelos hashes podados correspondentes, mantendo intactos a raiz Merkle e a assinatura original de A (com co-assinatura opcional de B na cadeia).

5. **Verificador forense**
   Inspeciona chunks (`IHDR`, `mkPr`, `IDAT`, `IEND`) e seus CRCs, válida a cadeia ECDSA e recalcula a Quadtree Merkle. O botao **Simular Adulteracao** altera 1 byte fora da tarja e destaca em vermelho exatamente o tile comprometido.

## Estrutura do projeto

```text
redact-proof-png/
  index.html
  vercel.json
  css/styles.css
  js/crc32.js
  js/png-codec.js
  js/merkle-quadtree.js
  js/crypto-sign.js
  js/sample-docs.js
  js/app.js
  tests/verify.py
```

## Execução local

Sirva a pasta por um servidor HTTP estático (necessario para `crypto.subtle` em alguns navegadores caso não use `https://`):

```bash
python3 -m http.server 8080
```

Abra `http://localhost:8080` no navegador. Os tres documentos de exemplo (`Holerite`, `Comprovante PIX` e `Contrato`) são renderizados localmente em canvas.

## Deploy e seguranca

O arquivo `vercel.json` define cabeçalhos restritivos:
- `Content-Security-Policy` com `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`
- `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` bloqueando camera, microfone, geolocalizacao, pagamento e USB
- `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Resource-Policy: same-origin`

Não ha scripts inline, manipuladores `on*=`, URLs externas nem chamadas a `innerHTML`/`outerHTML`/`insertAdjacentHTML`.

## Verificação

```bash
python3 tests/verify.py
```

## Licença

Apache License 2.0 — Copyright (c) 2026 Carlos (C12V). Consulte [LICENSE](LICENSE) e [NOTICE](NOTICE).
