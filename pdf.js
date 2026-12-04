'use strict';

(() => {
  const maxBytes = 80 * 1024 * 1024;
  const maxRasterPages = 60;
  const base = document.currentScript?.src || location.href;
  const asset = path => new URL('./vendor/' + path, base).href;
  const libraries = new Map();

  function loadScript(name, path) {
    if (globalThis[name]) return Promise.resolve(globalThis[name]);
    if (libraries.has(name)) return libraries.get(name);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = asset(path);
      script.onload = () => globalThis[name] ? resolve(globalThis[name]) : reject(new Error('Bibliothèque indisponible.'));
      script.onerror = () => reject(new Error('Le moteur PDF local est indisponible.'));
      document.head.append(script);
    }).catch(error => {
      libraries.delete(name);
      throw error;
    });
    libraries.set(name, promise);
    return promise;
  }

  function pdfLib() {
    return loadScript('PDFLib', 'pdf-lib.min.js');
  }

  async function pdfRenderer() {
    if (location.protocol === 'file:') {
      throw new Error('Ouvre FileFlow depuis GitHub Pages ou un serveur local pour utiliser le moteur de rendu PDF.');
    }
    if (!libraries.has('PDF.js')) {
      libraries.set('PDF.js', import(asset('pdfjs/pdf.mjs')).then(module => {
        module.GlobalWorkerOptions.workerSrc = asset('pdfjs/pdf.worker.mjs');
        return module;
      }).catch(() => {
        libraries.delete('PDF.js');
        throw new Error('Le moteur de rendu PDF local est indisponible.');
      }));
    }
    return libraries.get('PDF.js');
  }

  function validate(files, limit = 30) {
    if (!files.length || files.length > limit || files.reduce((total, file) => total + file.size, 0) > maxBytes) {
      throw new Error('Sélectionne entre 1 et ' + limit + ' fichiers, jusqu’à 80 Mio au total.');
    }
  }

  function parsePages(value, count) {
    if (!value?.trim()) return Array.from({ length: count }, (_, index) => index);
    const out = [];
    for (const token of value.trim().split(/[,;\s]+/)) {
      const match = /^(\d+)(?:-(\d+))?$/.exec(token);
      const start = Number(match?.[1]);
      const end = Number(match?.[2] || match?.[1]);
      if (!Number.isInteger(start) || start < 1 || start > count || end < 1 || end > count) {
        throw new Error('Indique des pages entre 1 et ' + count + ', par exemple 1-3,5.');
      }
      for (let page = start; ; page += start < end ? 1 : -1) {
        out.push(page - 1);
        if (out.length > 1000) throw new Error('La sélection dépasse 1 000 pages.');
        if (page === end) break;
      }
    }
    return out;
  }

  const item = (name, blob) => ({ name, blob });
  const result = (name, blob, text) => ({ files: [item(name, blob)], text });
  const pdfBlob = bytes => new Blob([bytes], { type: 'application/pdf' });
  const stem = file => file.name.replace(/\.[^.]+$/, '') || 'document';
  const pageField = (label = 'Pages (ex. 1-3, 5)') => ({ name: 'pages', label, type: 'text', placeholder: 'Toutes les pages' });
  const languageField = { name: 'language', label: 'Langue du texte', type: 'select', value: 'fra',
    options: [['fra', 'Français'], ['eng', 'Anglais'], ['fra+eng', 'Français et anglais']] };

  async function loadDocument(file, lib) {
    try {
      return await lib.PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
    } catch {
      throw new Error('Ce PDF est illisible ou protégé par un mot de passe.');
    }
  }

  async function merge(files, opts, ctx) {
    validate(files);
    const lib = await pdfLib();
    const out = await lib.PDFDocument.create();
    const order = parsePages(opts.order, files.length);
    if (order.length !== files.length || new Set(order).size !== files.length) {
      throw new Error('Indique chaque numéro de fichier une seule fois, par exemple 3, 1, 2.');
    }
    for (const [index, sourceIndex] of order.entries()) {
      const file = files[sourceIndex];
      ctx.signal.throwIfAborted();
      ctx.progress('Lecture de ' + file.name, ((index + 1) / files.length) * 90);
      const document = await loadDocument(file, lib);
      for (const page of await out.copyPages(document, document.getPageIndices())) out.addPage(page);
    }
    return result('fileflow-fusion.pdf', pdfBlob(await out.save()), out.getPageCount() + ' pages dans le PDF fusionné.');
  }

  async function selectPages(files, opts, ctx, split) {
    validate(files, 1);
    const lib = await pdfLib();
    const source = await loadDocument(files[0], lib);
    const pages = parsePages(opts.pages, source.getPageCount());
    const rotatePages = opts.rotatePages?.trim() ? new Set(parsePages(opts.rotatePages, source.getPageCount())) : null;
    const groups = split && opts.mode === 'individual' ? pages.map(page => [page]) : [pages];
    if (groups.length > 100) throw new Error('L’export individuel est limité à 100 fichiers.');
    const outputs = [];
    for (const [index, group] of groups.entries()) {
      ctx.signal.throwIfAborted();
      ctx.progress('Écriture du PDF ' + (index + 1) + '/' + groups.length);
      const pdf = await lib.PDFDocument.create();
      for (const [pageIndex, page] of (await pdf.copyPages(source, group)).entries()) {
        const rotation = !rotatePages || rotatePages.has(group[pageIndex]) ? Number(opts.rotation || 0) : 0;
        if (rotation) page.setRotation(lib.degrees(page.getRotation().angle + rotation));
        pdf.addPage(page);
      }
      outputs.push(item(stem(files[0]) + (groups.length === 1 ? '-pages' : '-page-' + (group[0] + 1) + '-' + (index + 1)) + '.pdf', pdfBlob(await pdf.save())));
    }
    return { files: outputs, text: pages.length + ' pages exportées.' };
  }

  function compatibleText(value, font) {
    return [...value].map(character => {
      try { font.encodeText(character); return character; } catch { return '?'; }
    }).join('');
  }

  async function stamp(files, opts, ctx) {
    validate(files, 1);
    if (!opts.text?.trim() && !opts.numbers) throw new Error('Saisis un filigrane ou active la numérotation.');
    const lib = await pdfLib();
    const source = await loadDocument(files[0], lib);
    const font = await source.embedFont(lib.StandardFonts.Helvetica);
    const label = compatibleText(opts.text?.trim().slice(0, 100) || '', font);
    for (const [index, page] of source.getPages().entries()) {
      ctx.signal.throwIfAborted();
      ctx.progress('Annotation de la page ' + (index + 1));
      const { width, height } = page.getSize();
      if (label) {
        const size = Math.min(42, width * .8 / font.widthOfTextAtSize(label, 1));
        const y = opts.position === 'top' ? height - size - 24 : opts.position === 'bottom' ? 28 : height / 2;
        page.drawText(label, { x: (width - font.widthOfTextAtSize(label, size)) / 2, y, size, font, color: lib.rgb(.2, .24, .33), opacity: .46 });
      }
      if (opts.numbers) page.drawText(String(index + 1), { x: width / 2 - 4, y: 12, size: 10, font });
    }
    return result(stem(files[0]) + '-annote.pdf', pdfBlob(await source.save()));
  }

  async function openRendered(file, ctx) {
    const lib = await pdfRenderer();
    ctx.signal.throwIfAborted();
    const task = lib.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      enableXfa: false,
      useSystemFonts: true,
      standardFontDataUrl: asset('pdfjs/standard_fonts/'),
      cMapUrl: asset('pdfjs/cmaps/'),
      cMapPacked: true,
      wasmUrl: asset('pdfjs/wasm/'),
      iccUrl: asset('pdfjs/iccs/')
    });
    const abort = () => { task.destroy().catch(() => {}); };
    ctx.signal.addEventListener('abort', abort, { once: true });
    try {
      const pdf = await task.promise;
      return { pdf, close: async () => {
        ctx.signal.removeEventListener('abort', abort);
        if (!ctx.signal.aborted) await task.destroy();
      } };
    } catch (error) {
      ctx.signal.removeEventListener('abort', abort);
      if (ctx.signal.aborted) ctx.signal.throwIfAborted();
      await task.destroy().catch(() => {});
      if (error?.name === 'PasswordException') throw new Error('Le PDF est protégé par un mot de passe.');
      throw new Error('Impossible de lire ce PDF dans le moteur local.');
    }
  }

  async function renderPage(pdf, index, resolution, signal) {
    signal.throwIfAborted();
    const page = await pdf.getPage(index + 1);
    const original = page.getViewport({ scale: 1 });
    const { width, height } = original;
    const viewport = page.getViewport({ scale: Math.min(resolution / 72, 3000 / Math.max(width, height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const canvasContext = canvas.getContext('2d', { alpha: false });
    const job = page.render({ canvas, canvasContext, viewport, background: '#ffffff' });
    const abort = () => job.cancel();
    signal.addEventListener('abort', abort, { once: true });
    try {
      await job.promise;
      return { canvas, width, height };
    } finally {
      signal.removeEventListener('abort', abort);
      page.cleanup();
    }
  }

  function toImage(canvas, mime, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob?.type === mime) resolve(blob);
      else reject(new Error('Ce navigateur ne peut pas encoder l’image.'));
    }, mime, quality));
  }

  function jpegPdf(pages) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let length = 0;
    function write(value) {
      const bytes = typeof value === 'string' ? encoder.encode(value) : value;
      parts.push(bytes);
      length += bytes.length;
    }
    function object(id, value, bytes) {
      offsets[id] = length;
      write(id + ' 0 obj\n' + value);
      if (bytes) {
        write('\nstream\n');
        write(bytes);
        write('\nendstream');
      }
      write('\nendobj\n');
    }
    write('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' +
      pages.map((_, index) => (3 + index * 3) + ' 0 R').join(' ') + '] >>');
    for (const [index, page] of pages.entries()) {
      const id = 3 + index * 3;
      const width = Math.max(1, page.width).toFixed(2);
      const height = Math.max(1, page.height).toFixed(2);
      const draw = encoder.encode('q\n' + width + ' 0 0 ' + height + ' 0 0 cm\n/Im0 Do\nQ');
      object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + width + ' ' + height +
        '] /Resources << /XObject << /Im0 ' + (id + 1) + ' 0 R >> >> /Contents ' + (id + 2) + ' 0 R >>');
      object(id + 1, '<< /Type /XObject /Subtype /Image /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Width ' +
        page.pixelWidth + ' /Height ' + page.pixelHeight + ' /Length ' + page.jpeg.length + ' >>', page.jpeg);
      object(id + 2, '<< /Length ' + draw.length + ' >>', draw);
    }
    const start = length;
    write('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) write(String(offset).padStart(10, '0') + ' 00000 n \n');
    write('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function imagePage(canvas, width, height, quality) {
    const blob = await toImage(canvas, 'image/jpeg', quality);
    return { width, height, pixelWidth: canvas.width, pixelHeight: canvas.height, jpeg: new Uint8Array(await blob.arrayBuffer()) };
  }

  async function imagesToPdf(files, opts, ctx) {
    validate(files, 30);
    const pages = [];
    for (const [index, file] of files.entries()) {
      ctx.signal.throwIfAborted();
      ctx.progress('Composition de la page ' + (index + 1) + '/' + files.length);
      let image;
      try { image = await createImageBitmap(file); }
      catch { throw new Error('Impossible de lire l’image « ' + file.name + ' ».'); }
      const canvas = document.createElement('canvas');
      try {
        const scale = Math.min(1, 2600 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const c = canvas.getContext('2d', { alpha: false });
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pointScale = Math.min(1, 792 / Math.max(canvas.width, canvas.height));
        pages.push(await imagePage(canvas, canvas.width * pointScale, canvas.height * pointScale, .88));
      } finally {
        image.close();
        canvas.width = 0;
      }
    }
    return result('fileflow-images.pdf', jpegPdf(pages), pages.length + ' images réunies dans un PDF.');
  }

  async function renderedTransform(files, opts, ctx, action) {
    validate(files, 1);
    const { pdf, close } = await openRendered(files[0], ctx);
    try {
      const selection = parsePages(opts.pages, pdf.numPages);
      const mask = action === 'redact' ? [opts.left, opts.top, opts.width, opts.height].map(Number) : [];
      if (action === 'redact' && (mask.some(value => !Number.isFinite(value) || value < 0 || value > 100) ||
          mask[2] <= 0 || mask[3] <= 0 || mask[0] + mask[2] > 100 || mask[1] + mask[3] > 100)) {
        throw new Error('Le rectangle doit être compris dans la page, avec une largeur et une hauteur positives.');
      }
      const pages = action === 'redact' ? parsePages('', pdf.numPages) : selection;
      if (pages.length > maxRasterPages) throw new Error('Ce traitement est limité à ' + maxRasterPages + ' pages.');
      const outputs = [];
      const raster = [];
      const dpi = opts.resolution ? Number(opts.resolution) : 144;
      const quality = opts.quality ? Number(opts.quality) / 100 : .75;
      const mime = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png';
      for (const [offset, index] of pages.entries()) {
        ctx.progress('Rendu de la page ' + (index + 1) + ' (' + (offset + 1) + '/' + pages.length + ')', (offset / pages.length) * 100);
        const { canvas, width, height } = await renderPage(pdf, index, dpi, ctx.signal);
        try {
          if (action === 'convert') {
            outputs.push(item(stem(files[0]) + '-page-' + (index + 1) + '.' + (mime === 'image/png' ? 'png' : 'jpg'), await toImage(canvas, mime, quality)));
          } else {
            if (action === 'redact' && selection.includes(index)) {
              const x = Math.floor(canvas.width * mask[0] / 100);
              const y = Math.floor(canvas.height * mask[1] / 100);
              const x2 = Math.ceil(canvas.width * (mask[0] + mask[2]) / 100);
              const y2 = Math.ceil(canvas.height * (mask[1] + mask[3]) / 100);
              const c = canvas.getContext('2d');
              c.fillStyle = '#000000';
              c.fillRect(x, y, x2 - x, y2 - y);
            }
            raster.push(await imagePage(canvas, width, height, action === 'redact' ? .92 : quality));
          }
        } finally { canvas.width = 0; }
      }
      if (action === 'convert') return { files: outputs, text: outputs.length + ' pages converties.' };
      const blob = jpegPdf(raster);
      if (action === 'redact') {
        return result(stem(files[0]) + '-masque.pdf', blob, 'Le PDF reconstruit contient uniquement les pixels exportés. Vérifie visuellement toutes les zones masquées avant de partager.');
      }
      const savings = Math.round((1 - blob.size / files[0].size) * 100);
      return result(stem(files[0]) + '-allege.pdf', blob, savings > 0
        ? 'Taille réduite de ' + savings + ' %.'
        : 'La taille a augmenté avec ces réglages. Essaie une résolution et une qualité plus faibles.');
    } finally { await close(); }
  }

  async function extractText(file, ctx) {
    validate([file], 1);
    const { pdf, close } = await openRendered(file, ctx);
    try {
      const pages = [];
      for (let index = 1; index <= pdf.numPages; index++) {
        ctx.signal.throwIfAborted();
        ctx.progress('Lecture du texte, page ' + index + '/' + pdf.numPages);
        const page = await pdf.getPage(index);
        const text = await page.getTextContent();
        pages.push(text.items.map(part => part.str ? part.str + (part.hasEOL ? '\n' : ' ') : '').join('').trimEnd());
        page.cleanup();
      }
      return pages.join('\n\n');
    } finally { await close(); }
  }

  async function ocr(files, opts, ctx) {
    validate(files, 1);
    if (location.protocol === 'file:') throw new Error('Ouvre FileFlow depuis son adresse HTTPS pour utiliser l’OCR.');
    const lib = await pdfLib();
    const ocrLib = await loadScript('Tesseract', 'ocr/tesseract.min.js');
    const { pdf, close } = await openRendered(files[0], ctx);
    let worker;
    const abort = () => { worker?.terminate().catch(() => {}); };
    ctx.signal.addEventListener('abort', abort, { once: true });
    try {
      const selected = parsePages(opts.pages, pdf.numPages);
      if (selected.length > 20) throw new Error('L’OCR est limité à 20 pages par traitement.');
      const output = await lib.PDFDocument.create();
      const font = await output.embedFont(lib.StandardFonts.Helvetica);
      const languages = opts.language === 'fra+eng' ? ['fra', 'eng'] : [opts.language || 'fra'];
      const plain = [];
      const cancelled = new Promise((resolve, reject) => {
        ctx.signal.addEventListener('abort', () => reject(new DOMException('Analyse interrompue.', 'AbortError')), { once: true });
      });
      const starting = ocrLib.createWorker(languages, 1, {
        workerPath: asset('ocr/worker.min.js'),
        corePath: asset('ocr/core/'),
        langPath: asset('ocr/lang'),
        workerBlobURL: false,
        legacyCore: false,
        cacheMethod: 'none',
        logger: info => {
          if (info.status !== 'recognizing text') ctx.progress('Initialisation du moteur OCR local…');
        }
      });
      starting.then(instance => { if (ctx.signal.aborted) instance.terminate().catch(() => {}); }, () => {});
      worker = await Promise.race([starting, cancelled]);
      for (const [offset, index] of selected.entries()) {
        ctx.signal.throwIfAborted();
        ctx.progress('Reconnaissance du texte, page ' + (offset + 1) + '/' + selected.length, (offset / selected.length) * 100);
        const { canvas, width, height } = await renderPage(pdf, index, 200, ctx.signal);
        try {
          const image = await toImage(canvas, 'image/jpeg', .91);
          const { data } = await Promise.race([worker.recognize(image, {}, { text: true, blocks: true }), cancelled]);
          const jpeg = await output.embedJpg(await image.arrayBuffer());
          const page = output.addPage([width, height]);
          page.drawImage(jpeg, { x: 0, y: 0, width, height });
          const sx = width / canvas.width;
          const sy = height / canvas.height;
          for (const block of data.blocks || []) {
            for (const paragraph of block.paragraphs || []) {
              for (const line of paragraph.lines || []) {
                for (const word of line.words || []) {
                  const value = compatibleText(word.text, font);
                  if (!value.trim()) continue;
                  const box = word.bbox;
                  const size = Math.min((box.y1 - box.y0) * sy, (box.x1 - box.x0) * sx / font.widthOfTextAtSize(value, 1));
                  if (size > 0) page.drawText(value, { x: box.x0 * sx, y: height - box.y1 * sy, size, font, opacity: 0 });
                }
              }
            }
          }
          plain.push(data.text.trim());
        } finally { canvas.width = 0; }
      }
      return {
        files: [
          item(stem(files[0]) + '-ocr.pdf', pdfBlob(await output.save())),
          item(stem(files[0]) + '-ocr.txt', new Blob([plain.join('\n\n')], { type: 'text/plain;charset=utf-8' }))
        ],
        text: plain.some(Boolean) ? 'PDF avec couche de texte et transcription exportés. Vérifie la reconnaissance avant réutilisation.' : 'Aucun texte reconnu dans les pages choisies.'
      };
    } finally {
      ctx.signal.removeEventListener('abort', abort);
      if (worker && !ctx.signal.aborted) await worker.terminate();
      await close();
    }
  }

  const pdf = { accept: '.pdf,application/pdf' };
  const resolution = { name: 'resolution', label: 'Résolution (ppp)', type: 'select', value: '144',
    options: [['72', '72 — petit'], ['100', '100 — léger'], ['144', '144 — standard'], ['200', '200 — détaillé']] };
  const quality = { name: 'quality', label: 'Qualité JPEG (%)', type: 'number', min: 20, max: 95, value: '75' };
  const rotations = { name: 'rotation', label: 'Rotation de la sélection', type: 'select', value: '0',
    options: [['0', 'Sans rotation'], ['90', '90° à droite'], ['180', '180°'], ['270', '90° à gauche']] };

  Object.assign(globalThis.FileFlowModules ||= {}, {
    'pdf-merge': { ...pdf, multiple: true, minFiles: 2,
      fields: [{ name: 'order', type: 'text', label: 'Ordre des fichiers (ex. 3, 1, 2)', placeholder: 'Ordre de sélection' }],
      note: 'Les numéros correspondent à la liste des fichiers sélectionnés.', run: merge },
    'pdf-split': { ...pdf, fields: [pageField(), { name: 'mode', label: 'Type d’export', type: 'select', value: 'individual',
      options: [['individual', 'Un PDF par page'], ['together', 'Un seul PDF pour les pages sélectionnées']] }],
      run: (files, opts, ctx) => selectPages(files, opts, ctx, true) },
    'pdf-order': { ...pdf, fields: [pageField('Nouvel ordre des pages (ex. 3, 1, 5-4)'), rotations,
      { name: 'rotatePages', type: 'text', label: 'Pages d’origine à faire pivoter', placeholder: 'Toutes les pages exportées' }],
      note: 'N’indique pas les pages à supprimer dans le nouvel ordre.',
      run: (files, opts, ctx) => selectPages(files, opts, ctx, false) },
    'pdf-watermark': { ...pdf, fields: [
      { name: 'text', label: 'Texte du filigrane', type: 'text', placeholder: 'Ex. Brouillon' },
      { name: 'position', label: 'Position', type: 'select', value: 'middle', options: [['middle', 'Au milieu'], ['top', 'En haut'], ['bottom', 'En bas']] },
      { name: 'numbers', label: 'Numéroter chaque page', type: 'checkbox', value: false }
    ], run: stamp },
    'images-to-pdf': { accept: 'image/*', multiple: true, note: 'Chaque image devient une page. Les zones transparentes sont sur fond blanc.', run: imagesToPdf },
    'pdf-to-images': { ...pdf, fields: [pageField(), resolution,
      { name: 'format', label: 'Image de sortie', type: 'select', value: 'png', options: [['png', 'PNG'], ['jpeg', 'JPEG']] }],
      run: (files, opts, ctx) => renderedTransform(files, opts, ctx, 'convert') },
    'pdf-compress': { ...pdf, fields: [resolution, quality],
      note: 'Le PDF exporté utilise des images. Texte sélectionnable, formulaires et liens seront perdus. La taille dépend du contenu.',
      run: (files, opts, ctx) => renderedTransform(files, opts, ctx, 'compress') },
    'privacy-redact': { ...pdf, fields: [pageField('Pages à masquer (ex. 2,4-5)'),
      { name: 'left', label: 'Marge gauche (%)', type: 'number', min: 0, max: 100, value: '10' },
      { name: 'top', label: 'Marge du haut (%)', type: 'number', min: 0, max: 100, value: '10' },
      { name: 'width', label: 'Largeur de la zone (%)', type: 'number', min: 1, max: 100, value: '30' },
      { name: 'height', label: 'Hauteur de la zone (%)', type: 'number', min: 1, max: 100, value: '10' }
    ],
      note: 'Le rectangle part du coin supérieur gauche. Tu peux examiner les pages avec « Convertir un PDF en images » avant de choisir la zone. La sortie ne garde que les pixels réécrits, sans texte initial ni pièces jointes.',
      run: (files, opts, ctx) => renderedTransform(files, opts, ctx, 'redact') },
    'pdf-ocr': { ...pdf, fields: [pageField(), languageField], note: 'OCR en local. Extraire jusqu’à 20 pages en français ou en anglais.', run: ocr }
  });

  globalThis.FileFlowPdf = { extractText };
})();

