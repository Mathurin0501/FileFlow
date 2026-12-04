'use strict';

(() => {
  const index = globalThis.FileFlowModules ||= {};
  const bytesEncoder = new TextEncoder();
  const utf8 = new TextDecoder();
  const maxBytes = 100 * 1024 * 1024;
  const maxEntries = 300;
  const textLimit = 12 * 1024 * 1024;
  const maxCells = 1000000;
  const csvOptions = [['auto', 'Automatique'], [',', 'Virgule'], [';', 'Point-virgule'], ['tab', 'Tabulation']];
  const csvField = { name: 'separator', label: 'Séparateur CSV', type: 'select', options: csvOptions, value: 'auto' };
  const pathField = {
    name: 'paths', type: 'textarea', label: 'Fichiers à extraire (facultatif)',
    placeholder: 'Un chemin exact par ligne. Vide : tous les fichiers.'
  };
  const previewField = { name: 'listOnly', type: 'checkbox', label: 'Lister les fichiers sans les télécharger', value: true };
  const zipNameField = { name: 'name', type: 'text', label: 'Nom du ZIP', value: 'fileflow.zip' };
  const mimeText = 'text/plain;charset=utf-8';
  const mimeCSV = 'text/csv;charset=utf-8';

  function abort(ctx) {
    ctx.signal?.throwIfAborted();
  }

  function progress(ctx, message, done, all) {
    abort(ctx);
    ctx.progress?.(message, all ? Math.round(done / all * 100) : undefined);
  }

  function requireSize(file, limit = maxBytes) {
    if (file.size > limit) throw new Error('Ce fichier dépasse la limite de ' + Math.floor(limit / 1048576) + ' Mio.');
  }

  function cleanText(data) {
    if (data[0] === 255 && data[1] === 254) return new TextDecoder('utf-16le').decode(data);
    if (data[0] === 254 && data[1] === 255) return new TextDecoder('utf-16be').decode(data);
    return utf8.decode(data);
  }

  async function fileText(file) {
    requireSize(file, textLimit);
    return cleanText(new Uint8Array(await file.arrayBuffer()));
  }

  function leafSafe(value, fallback = 'fichier') {
    const leaf = String(value ?? '').normalize('NFC').replaceAll('\\', '/').split('/').pop();
    const clean = [...leaf.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>:"|?*]/gu, '_').trim()].slice(0, 175).join('').replace(/[\s.]+$/u, '');
    const nonReserved = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/iu.test(clean.split('.')[0].trim()) ? '_' + clean : clean;
    return nonReserved || fallback;
  }

  function filePath(value) {
    const segments = String(value).replaceAll('\\', '/').split('/');
    if (segments.length > 40 || segments.some(segment => !segment || segment === '.' || segment === '..')) {
      throw new Error('Chemin d’archive invalide ou trop profond.');
    }
    return segments.map(part => leafSafe(part)).join('/');
  }

  function splitName(value) {
    const dot = value.lastIndexOf('.');
    return dot > 0 ? [value.slice(0, dot), value.slice(dot)] : [value, ''];
  }

  function baseName(value) {
    return splitName(leafSafe(value))[0];
  }

  function unique(value, used) {
    const [stem, suffix] = splitName(value);
    let next = value;
    let n = 2;
    while (used.has(next.toLowerCase())) next = stem + ' (' + n++ + ')' + suffix;
    used.add(next.toLowerCase());
    return next;
  }

  function named(name, content, mime) {
    return { name, blob: content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' }) };
  }

  function sourceName(file, extension) {
    return baseName(file.name) + extension;
  }

  function csvRows(source, separator) {
    if (!source) return [];
    const result = [];
    let row = [];
    let value = '';
    let quoted = false;
    let closed = false;
    let cells = 0;
    for (let i = 0; i < source.length; i++) {
      const current = source[i];
      if (quoted) {
        if (current === '"') {
          if (source[i + 1] === '"') { value += '"'; i++; }
          else { quoted = false; closed = true; }
        } else value += current;
      } else if (current === separator || current === '\r' || current === '\n') {
        if (++cells > maxCells || row.length >= 1024) throw new Error('Le tableau dépasse 1 024 colonnes ou un million de valeurs.');
        row.push(value);
        value = '';
        closed = false;
        if (current !== separator) {
          result.push(row);
          row = [];
          if (current === '\r' && source[i + 1] === '\n') i++;
        }
      } else if (current === '"' && !value && !closed) {
        quoted = true;
      } else if (!(closed && current === ' ')) {
        if (closed) throw new Error('Le CSV contient un champ entre guillemets mal fermé.');
        value += current;
      }
    }
    if (quoted) throw new Error('Le CSV contient un champ sans guillemet de fermeture.');
    if (row.length || value.length || closed || !/[\r\n]$/u.test(source)) result.push([...row, value]);
    return result;
  }

  function separatorFrom(source, value, fallback = ',') {
    if (value === 'tab') return '\t';
    if (value && value !== 'auto') return value;
    const count = new Map([[',', 0], [';', 0], ['\t', 0]]);
    let quoted = false;
    for (let i = 0; i < Math.min(source.length, 100000); i++) {
      const char = source[i];
      if (char === '"') quoted = !quoted;
      if (quoted) continue;
      if (char === '\r' || char === '\n') break;
      if (count.has(char)) count.set(char, count.get(char) + 1);
    }
    const [name, first] = [...count].sort((a, b) => b[1] - a[1])[0];
    return first ? name : fallback;
  }

  function csvString(rows, separator) {
    return rows.map(row => row.map(value => {
      const cell = value === undefined || value === null ? '' :
        typeof value === 'object' ? JSON.stringify(value) : String(value);
      return /["\r\n]/u.test(cell) || cell.includes(separator)
        ? '"' + cell.replaceAll('"', '""') + '"' : cell;
    }).join(separator)).join('\r\n');
  }

  function parseJSON(source) {
    try { return JSON.parse(source); }
    catch (error) { throw new Error('JSON non valide. ' + error.message); }
  }

  function uniqueHeaders(headers) {
    const used = new Set();
    return headers.map((header, i) => {
      const name = header || 'Colonne ' + (i + 1);
      let candidate = name;
      let number = 2;
      while (used.has(candidate)) candidate = name + ' (' + number++ + ')';
      used.add(candidate);
      return candidate;
    });
  }

  async function convertData(files, opts) {
    const file = files[0];
    const raw = await fileText(file);
    const jsonInput = opts.direction === 'json' || (opts.direction !== 'csv' && /\.json$/iu.test(file.name));
    if (jsonInput) {
      const parsed = parseJSON(raw);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      let rows;
      if (list.length && list.every(value => value && typeof value === 'object' && !Array.isArray(value))) {
        const headers = [...new Set(list.flatMap(Object.keys))];
        if (headers.length > 1024 || list.length * headers.length > maxCells) throw new Error('Le tableau dépasse 1 024 colonnes ou un million de valeurs.');
        rows = [headers, ...list.map(value => headers.map(key => own(value, key) ? value[key] : ''))];
      } else {
        rows = list.map(value => Array.isArray(value) ? value : [value]);
      }
      return { files: [named(sourceName(file, '.csv'), '\ufeff' + csvString(rows, separatorFrom('', opts.separator)), mimeCSV)] };
    }
    const rows = csvRows(raw, separatorFrom(raw, opts.separator));
    if (!opts.headers || !rows.length) {
      return { files: [named(sourceName(file, '.json'), JSON.stringify(rows, null, 2), 'application/json')] };
    }
    const first = rows.shift();
    const width = rows.reduce((max, row) => Math.max(max, row.length), first.length);
    if (rows.length * width > maxCells) throw new Error('Le tableau inséré en JSON dépasse un million de valeurs.');
    const headers = uniqueHeaders(Array.from({ length: width }, (_, i) => first[i]));
    if (rows.length * headers.reduce((sum, header) => sum + header.length, 0) > maxBytes) {
      throw new Error('Les en-têtes répétés rendraient le JSON trop volumineux.');
    }
    const out = rows.map(row => Object.fromEntries(headers.map((key, i) => [key, row[i] ?? ''])));
    return { files: [named(sourceName(file, '.json'), JSON.stringify(out, null, 2), 'application/json')] };
  }

  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  async function cleanData(files, opts) {
    const file = files[0];
    const source = await fileText(file);
    const separator = separatorFrom(source, opts.separator);
    let rows = csvRows(source, separator);
    if (opts.trim) rows = rows.map(row => row.map(cell => cell.trim()));
    const header = opts.headers ? rows.shift() : undefined;
    const excluded = new Set((opts.columns || '').split(/[,;\n]/u).map(key => key.trim()).filter(Boolean));
    const drop = row => row.filter((_, i) => !excluded.has(String(i + 1)) && !excluded.has(header?.[i]));
    const transformed = rows.map(drop);
    let output = opts.blanks ? transformed.filter(row => row.some(cell => cell.trim().length)) : transformed;
    if (opts.duplicates) {
      const seen = new Set();
      output = output.filter(row => {
        const key = JSON.stringify(row);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    const data = header ? [drop(header), ...output] : output;
    return {
      text: output.length + ' lignes conservées sur ' + rows.length + '.',
      files: [named(baseName(file.name) + '-nettoye.csv', '\ufeff' + csvString(data, separator), mimeCSV)]
    };
  }

  function textDiff(a, b) {
    const before = a.split(/\r\n|\r|\n/u, 10001);
    const after = b.split(/\r\n|\r|\n/u, 10001);
    if (before.length > 10000 || after.length > 10000) throw new Error('Les textes sont limités à 10 000 lignes chacun.');
    const width = after.length + 1;
    if ((before.length + 1) * width > 4_000_000) throw new Error('Ces textes comportent trop de lignes pour la comparaison locale.');
    const table = new Uint32Array((before.length + 1) * width);
    for (let i = before.length - 1; i >= 0; --i) {
      for (let j = after.length - 1; j >= 0; --j) {
        const item = i * width + j;
        table[item] = before[i] === after[j]
          ? table[item + width + 1] + 1
          : Math.max(table[item + width], table[item + 1]);
      }
    }
    let i = 0;
    let j = 0;
    let added = 0;
    let removed = 0;
    const lines = [];
    while (i < before.length || j < after.length) {
      if (i < before.length && j < after.length && before[i] === after[j]) { lines.push('  ' + before[i++]); j++; }
      else if (j === after.length || (i < before.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) {
        lines.push('- ' + before[i++]); removed++;
      } else { lines.push('+ ' + after[j++]); added++; }
    }
    return { lines, added, removed };
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value & 1 ? 0xedb88320 : 0) ^ (value >>> 1);
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function archiveEntries(files, folder = false) {
    if (!files.length || files.length > maxEntries) throw new Error('Choisis de 1 à ' + maxEntries + ' fichiers.');
    if (files.reduce((total, item) => total + item.size, 0) > maxBytes) throw new Error('Les fichiers dépassent 100 Mio au total.');
    const paths = new Set();
    return files.map((file, i) => {
      const proposed = folder ? file.webkitRelativePath || file.name : file.name;
      const path = unique(folder ? filePath(proposed) : leafSafe(proposed, 'fichier-' + (i + 1)), paths);
      return { file, path };
    });
  }

  async function transformed(blob, compression, decompress, limit, ctx) {
    const Stream = decompress ? globalThis.DecompressionStream : globalThis.CompressionStream;
    if (typeof Stream !== 'function') throw new Error('Ce navigateur ne gère pas cette compression.');
    let stream;
    try { stream = new Stream(compression); }
    catch { throw new Error('Ce navigateur ne prend pas en charge le format ' + compression + '.'); }
    const reader = blob.stream().pipeThrough(stream).getReader();
    const parts = [];
    let total = 0;
    try {
      while (true) {
        abort(ctx);
        const { value, done } = await reader.read();
        if (done) return new Blob(parts);
        total += value.byteLength;
        if (total > limit) throw new Error('La taille de sortie dépasse la limite autorisée.');
        parts.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  function zipHeader(name, crc, bytes, originalBytes, method, offset) {
    const central = offset !== undefined;
    const length = central ? 46 : 30;
    const out = new Uint8Array(length + name.length);
    const v = new DataView(out.buffer);
    const shift = central ? 2 : 0;
    v.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
    if (central) v.setUint16(4, 20, true);
    v.setUint16(4 + shift, 20, true);
    v.setUint16(6 + shift, 0x800, true);
    v.setUint16(8 + shift, method, true);
    v.setUint16(12 + shift, 33, true);
    v.setUint32(14 + shift, crc, true);
    v.setUint32(18 + shift, bytes, true);
    v.setUint32(22 + shift, originalBytes, true);
    v.setUint16(26 + shift, name.length, true);
    if (central) v.setUint32(42, offset, true);
    out.set(name, length);
    return out;
  }

  async function buildZip(entries, compress, ctx) {
    const output = [];
    const directory = [];
    let offset = 0;
    let length = 0;
    for (const [i, { file, path }] of entries.entries()) {
      progress(ctx, 'Préparation de ' + path + '…', i, entries.length);
      const data = new Uint8Array(await file.arrayBuffer());
      let payload = file;
      let method = 0;
      if (compress && file.size) {
        // A compressed result can be larger than its input. Use STORE in that case.
        const packed = await transformed(file, 'deflate-raw', false, file.size + 1024 * 1024, ctx);
        if (packed.size < file.size) { payload = packed; method = 8; }
      }
      const filename = bytesEncoder.encode(path);
      const crc = crc32(data);
      const record = zipHeader(filename, crc, payload.size, file.size, method);
      const central = zipHeader(filename, crc, payload.size, file.size, method, offset);
      output.push(record, payload);
      directory.push(central);
      offset += record.byteLength + payload.size;
      length += central.byteLength;
    }
    const tail = new Uint8Array(22);
    const v = new DataView(tail.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, entries.length, true);
    v.setUint16(10, entries.length, true);
    v.setUint32(12, length, true);
    v.setUint32(16, offset, true);
    return new Blob([...output, ...directory, tail], { type: 'application/zip' });
  }

  function zipEntries(blobData) {
    const view = new DataView(blobData);
    const fail = () => { throw new Error('Archive ZIP illisible ou format ZIP64 non pris en charge.'); };
    const u16 = at => view.getUint16(at, true);
    const u32 = at => view.getUint32(at, true);
    if (view.byteLength < 22) fail();
    let end = view.byteLength - 22;
    const first = Math.max(0, end - 65535);
    while (end >= first && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== view.byteLength)) end--;
    if (end < first || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) fail();
    const count = u16(end + 10);
    if (count > 3000) throw new Error('Le ZIP dépasse 3 000 entrées.');
    let offset = u32(end + 16);
    const directoryEnd = offset + u32(end + 12);
    if (directoryEnd > end) fail();
    const directoryStart = offset;
    const input = new Uint8Array(blobData);
    const entries = [];
    for (let i = 0; i < count; i++) {
      if (offset + 46 > directoryEnd || u32(offset) !== 0x02014b50 || u16(offset + 34)) fail();
      const nameSize = u16(offset + 28);
      const next = offset + 46 + nameSize + u16(offset + 30) + u16(offset + 32);
      if (next > directoryEnd) fail();
      const rawName = input.subarray(offset + 46, offset + 46 + nameSize);
      const name = utf8.decode(rawName).replaceAll('\\', '/');
      const flags = u16(offset + 8);
      const method = u16(offset + 10);
      const packed = u32(offset + 20);
      const size = u32(offset + 24);
      const local = u32(offset + 42);
      if ([packed, size, local].includes(0xffffffff) || local + 30 > directoryStart || u32(local) !== 0x04034b50) fail();
      const data = local + 30 + u16(local + 26) + u16(local + 28);
      if (data + packed > directoryStart || u16(local + 6) !== flags || u16(local + 8) !== method ||
          u16(local + 26) !== nameSize || rawName.some((byte, j) => input[local + 30 + j] !== byte)) fail();
      const unixMode = input[offset + 5] === 3 ? (u32(offset + 38) >>> 28) : 0;
      entries.push({ name, flags, method, data, packed, size, crc: u32(offset + 16), directory: name.endsWith('/'), link: unixMode === 10 });
      offset = next;
    }
    if (offset !== directoryEnd) fail();
    return entries;
  }

  async function unzip(file, ctx) {
    requireSize(file);
    const entries = zipEntries(await file.arrayBuffer());
    const listed = entries.filter(entry => !entry.directory);
    let consumed = 0;
    return {
      entries: listed,
      async read(entry) {
        abort(ctx);
        if (entry.link) throw new Error('Les liens symboliques ne sont pas extraits.');
        if (entry.flags & 1) throw new Error('Entrée protégée par mot de passe.');
        if (entry.size > maxBytes || (consumed += entry.size) > maxBytes) throw new Error('L’extraction dépasse 100 Mio.');
        const part = file.slice(entry.data, entry.data + entry.packed);
        let decoded;
        if (entry.method === 0 && entry.packed === entry.size) decoded = part;
        else if (entry.method === 8) decoded = await transformed(part, 'deflate-raw', true, entry.size, ctx);
        else throw new Error('Méthode ZIP non prise en charge.');
        if (decoded.size !== entry.size || crc32(new Uint8Array(await decoded.arrayBuffer())) !== entry.crc) {
          throw new Error('Le contrôle d’intégrité de l’entrée a échoué.');
        }
        return decoded;
      }
    };
  }

  function tarString(buffer) {
    const zero = buffer.indexOf(0);
    return utf8.decode(buffer.subarray(0, zero < 0 ? undefined : zero)).trimEnd();
  }

  function tarInteger(buffer) {
    const text = tarString(buffer).trim();
    if (!text) return 0;
    return /^[0-7]+$/u.test(text) ? parseInt(text, 8) : NaN;
  }

  async function untar(file, ctx) {
    requireSize(file);
    const array = new Uint8Array(await file.arrayBuffer());
    let offset = 0;
    const entries = [];
    let pending = '';
    while (offset + 512 <= array.byteLength) {
      abort(ctx);
      const header = array.subarray(offset, offset + 512);
      if (header.every(value => !value)) break;
      const checksum = header.reduce((sum, value, i) => sum + (i >= 148 && i < 156 ? 32 : value), 0);
      if (checksum !== tarInteger(header.subarray(148, 156))) throw new Error('Le contrôle de l’en-tête TAR a échoué.');
      const size = tarInteger(header.subarray(124, 136));
      const data = offset + 512;
      if (!Number.isSafeInteger(size) || size < 0 || data + size > array.byteLength) throw new Error('Entrée TAR invalide ou trop grande.');
      const type = header[156];
      const name = tarString(header.subarray(0, 100));
      const prefix = tarString(header.subarray(345, 500));
      if (type === 76) pending = tarString(array.subarray(data, data + size));
      else if (type === 120) {
        const path = utf8.decode(array.subarray(data, data + size)).match(/(?:^|\n)\d+ path=([^\r\n]+)/u);
        if (path) pending = path[1];
      } else {
        const path = (pending || [prefix, name].filter(Boolean).join('/')).replace(/^(\.\/)+/u, '');
        pending = '';
        if (path && type !== 53) entries.push({ name: path, size, data, link: type !== 0 && type !== 48 });
        if (entries.length > maxEntries) throw new Error('Le TAR dépasse ' + maxEntries + ' entrées.');
      }
      offset = data + Math.ceil(size / 512) * 512;
    }
    if (!offset && array.byteLength < 512) throw new Error('Archive TAR invalide.');
    return { entries, async read(entry) {
      abort(ctx);
      if (entry.link) throw new Error('Ce type d’entrée TAR n’est pas extrait.');
      return file.slice(entry.data, entry.data + entry.size);
    } };
  }

  async function extracted(archive, opts, ctx) {
    const lines = archive.entries.map(entry => entry.name + ' (' + entry.size + ' o)' + (entry.flags & 1 ? ' · chiffré' : entry.link ? ' · lien' : ''));
    if (opts.listOnly) return { text: lines.join('\n') || 'Cette archive ne contient aucun fichier.' };
    const selection = new Set((opts.paths || '').split(/\r?\n/u).map(path => path.trim()).filter(Boolean));
    const entries = archive.entries.filter(entry => !selection.size || selection.has(entry.name));
    if (entries.length > maxEntries) throw new Error('Indique jusqu’à ' + maxEntries + ' chemins d’entrée à extraire.');
    const used = new Set();
    const files = [];
    const skipped = [];
    for (const [i, entry] of entries.entries()) {
      progress(ctx, 'Lecture de ' + entry.name + '…', i, entries.length);
      try {
        const path = filePath(entry.name);
        files.push(named(unique(leafSafe(path), used), await archive.read(entry)));
      } catch (error) {
        abort(ctx);
        skipped.push(entry.name + ' · ' + error.message);
      }
    }
    const absent = [...selection].filter(path => !entries.some(entry => entry.name === path));
    const text = [
      files.length + ' fichier(s) prêt(s).',
      absent.length ? 'Chemins introuvables :\n' + absent.join('\n') : '',
      skipped.length ? 'Entrées ignorées :\n' + skipped.join('\n') : ''
    ].filter(Boolean).join('\n\n');
    return { files, text };
  }

  function nodeList(node, tag) {
    return [...node.getElementsByTagNameNS('*', tag)];
  }

  function cellText(node, name) {
    return nodeList(node, name)[0]?.textContent || '';
  }

  async function readXML(archive, path, required = true) {
    const entry = archive.entries.find(item => item.name === path);
    if (!entry) {
      if (!required) return undefined;
      throw new Error('Partie Office introuvable : ' + path + '.');
    }
    if (entry.size > textLimit) throw new Error('Une partie XML dépasse 12 Mio.');
    const text = cleanText(new Uint8Array(await (await archive.read(entry)).arrayBuffer()));
    if (/<!DOCTYPE|<!ENTITY/iu.test(text)) throw new Error('Ce type de déclaration XML n’est pas pris en charge.');
    const parsed = new DOMParser().parseFromString(text, 'application/xml');
    if (nodeList(parsed, 'parsererror').length) throw new Error('Document Office illisible.');
    return parsed;
  }

  function officeTarget(origin, relative) {
    const parts = relative.startsWith('/') ? [] : origin.split('/').slice(0, -1);
    for (const part of relative.replaceAll('\\', '/').split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!parts.length) throw new Error('Chemin Office invalide.');
        parts.pop();
      } else parts.push(part);
    }
    return parts.join('/');
  }

  function excelIndex(ref) {
    const letters = ref.match(/^[A-Z]+/u)?.[0];
    if (!letters) return null;
    return [...letters].reduce((number, c) => number * 26 + c.charCodeAt(0) - 64, 0) - 1;
  }

  async function excel(archive, sheetValue, ctx) {
    const workbook = await readXML(archive, 'xl/workbook.xml');
    const sheets = nodeList(workbook, 'sheet');
    const sheetNames = sheets.map(sheet => sheet.getAttribute('name'));
    if (!sheets.length) throw new Error('Le classeur ne contient aucune feuille.');
    const value = (sheetValue || '').trim();
    const sheet = !value ? sheets[0] : /^\d+$/u.test(value) ? sheets[Number(value) - 1] :
      sheets.find(item => item.getAttribute('name') === value);
    if (!sheet) throw new Error('Feuille introuvable. Feuilles disponibles : ' + sheetNames.join(', ') + '.');
    const name = sheet.getAttribute('name');
    const relId = [...sheet.attributes].find(attribute => attribute.localName === 'id')?.value;
    const relations = await readXML(archive, 'xl/_rels/workbook.xml.rels');
    const relation = nodeList(relations, 'Relationship').find(link => link.getAttribute('Id') === relId);
    if (!relation || relation.getAttribute('TargetMode') === 'External') throw new Error('Le document ne contient pas la feuille demandée.');
    const worksheet = await readXML(archive, officeTarget('xl/workbook.xml', relation.getAttribute('Target')));
    const shared = await readXML(archive, 'xl/sharedStrings.xml', false);
    const strings = shared ? nodeList(shared, 'si').map(item => nodeList(item, 't').map(node => node.textContent).join('')) : [];
    const rows = [];
    let cellCount = 0;
    let slots = 0;
    for (const source of nodeList(worksheet, 'row')) {
      abort(ctx);
      const row = [];
      const position = Number(source.getAttribute('r')) || rows.length + 1;
      if (!Number.isInteger(position) || position < 1 || position > 100000) throw new Error('La feuille dépasse 100 000 lignes.');
      while (rows.length + 1 < position) rows.push([]);
      for (const cell of nodeList(source, 'c')) {
        const index = excelIndex(cell.getAttribute('r') || '') ?? row.length;
        if (index >= 1024 || ++cellCount > 100000) throw new Error('La feuille dépasse 1 024 colonnes ou 100 000 cellules.');
        const type = cell.getAttribute('t');
        const value = cellText(cell, 'v');
        row[index] = type === 's' ? strings[Number(value)] ?? '' : type === 'inlineStr' ?
          nodeList(cell, 't').map(el => el.textContent).join('') : type === 'b' ? value === '1' ? 'TRUE' : 'FALSE' : value;
      }
      slots += row.length;
      if (slots > maxCells) throw new Error('La feuille dépasse un million de positions de cellules.');
      rows.push(Array.from(row, value => value ?? ''));
    }
    return { name, rows, sheetNames };
  }

  async function office(file, sheet, ctx) {
    const archive = await unzip(file, ctx);
    if (archive.entries.some(item => item.name === 'xl/workbook.xml')) {
      const result = await excel(archive, sheet, ctx);
      return {
        label: 'Feuille « ' + result.name + ' » · ' + result.rows.length + ' lignes · Feuilles : ' + result.sheetNames.join(', '),
        lines: result.rows.map(row => row.join('\t')),
        rows: result.rows,
        name: result.name
      };
    }
    if (archive.entries.some(item => item.name === 'word/document.xml')) {
      const document = await readXML(archive, 'word/document.xml');
      const lines = nodeList(document, 'p').map(paragraph => nodeList(paragraph, 't').map(word => word.textContent).join(''));
      return { label: 'Aperçu textuel du document Word', lines };
    }
    let slides = archive.entries.filter(item => /^ppt\/slides\/slide\d+\.xml$/u.test(item.name)).map(item => item.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (slides.length) {
      const presentation = await readXML(archive, 'ppt/presentation.xml', false);
      const relations = await readXML(archive, 'ppt/_rels/presentation.xml.rels', false);
      if (presentation && relations) {
        const targets = new Map(nodeList(relations, 'Relationship').filter(link => link.getAttribute('TargetMode') !== 'External')
          .map(link => [link.getAttribute('Id'), officeTarget('ppt/presentation.xml', link.getAttribute('Target') || '')]));
        const inOrder = nodeList(presentation, 'sldId').map(slide => {
          const key = [...slide.attributes].find(attribute => attribute.localName === 'id' && targets.has(attribute.value));
          return key && targets.get(key.value);
        }).filter(path => slides.includes(path));
        if (inOrder.length) slides = inOrder;
      }
    }
    if (slides.length) {
      const lines = [];
      for (const [i, slide] of slides.entries()) {
        progress(ctx, 'Lecture des diapositives…', i, slides.length);
        const document = await readXML(archive, slide);
        lines.push('Diapositive ' + (i + 1), ...nodeList(document, 'p').map(paragraph => nodeList(paragraph, 't').map(word => word.textContent).join('')), '');
      }
      return { label: 'Aperçu textuel de la présentation PowerPoint', lines };
    }
    throw new Error('Ce document Office n’est pas pris en charge. Formats : DOCX, XLSX et PPTX.');
  }

  function formatZipName(value) {
    const name = leafSafe(value, 'fileflow');
    return /\.zip$/iu.test(name) ? name : name + '.zip';
  }

  const sheetField = { name: 'sheet', label: 'Feuille Excel (nom exact ou numéro)', type: 'text', placeholder: 'Vide : première feuille' };
  const headerField = { name: 'headers', label: 'La première ligne contient les noms de colonnes', type: 'checkbox', value: true };
  const docTypes = '.docx,.xlsx,.pptx';
  const textTypes = '.txt,.md,.csv,.tsv,.json,.log';
  const createZIP = (compress, folder) => async (files, opts, ctx) => {
    const entries = archiveEntries(files, folder);
    const result = await buildZip(entries, compress, ctx);
    return { files: [named(formatZipName(opts.name), result)] };
  };

  Object.assign(index, {
    'zip-store': { multiple: true, fields: [zipNameField], run: createZIP(false, false) },
    'zip-compress': { multiple: true, fields: [zipNameField], note: 'Compression Deflate. Les fichiers déjà compacts peuvent être stockés directement.', run: createZIP(true, false) },
    'archive-tree': { multiple: true, directory: true, fields: [zipNameField], note: 'Choisis un dossier pour conserver ses sous-dossiers dans le ZIP.', run: createZIP(true, true) },
    'zip-preview': {
      accept: '.zip', fields: [previewField, pathField], note: 'Liste les entrées, puis décoche la prévisualisation pour extraire les fichiers sélectionnés. Les fichiers sont téléchargés séparément.',
      async run(files, opts, ctx) { return extracted(await unzip(files[0], ctx), opts, ctx); }
    },
    'archive-open': {
      accept: '.7z,.tar,.gz,.tgz', fields: [previewField, pathField],
      note: 'TAR, TAR.GZ et GZ. Les entrées deviennent des fichiers téléchargeables séparément.',
      async run(files, opts, ctx) {
        const file = files[0];
        const name = file.name.toLowerCase();
        if (name.endsWith('.7z')) return open7zip(file, opts, ctx);
        if (name.endsWith('.tar')) return extracted(await untar(file, ctx), opts, ctx);
        requireSize(file);
        if (!/\.(?:gz|tgz)$/iu.test(name)) throw new Error('Choisis une archive TAR, TAR.GZ ou GZ.');
        progress(ctx, 'Décompression GZIP…');
        const blob = await transformed(file, 'gzip', true, maxBytes, ctx);
        if (name.endsWith('.tar.gz') || name.endsWith('.tgz')) return extracted(await untar(blob, ctx), opts, ctx);
        const item = leafSafe(file.name.slice(0, -3));
        return opts.listOnly ? { text: item + ' (' + blob.size + ' o)' } : { files: [named(item, blob)] };
      }
    },
    'file-rename': {
      multiple: true,
      fields: [
        { name: 'pattern', type: 'text', label: 'Modèle de nom', value: '{nom}' },
        { name: 'start', type: 'number', label: 'Numéro de départ', value: 1, min: 0, max: 999999 },
        { name: 'digits', type: 'number', label: 'Nombre de chiffres', value: 3, min: 1, max: 8 },
        { name: 'find', type: 'text', label: 'Texte à remplacer (facultatif)' },
        { name: 'replace', type: 'text', label: 'Nouveau texte' }
      ],
      note: 'Le modèle accepte {nom} et {n}. L’extension d’origine est conservée. Les copies renommées sont regroupées dans un ZIP.',
      async run(files, opts, ctx) {
        const entries = archiveEntries(files);
        const taken = new Set();
        const start = opts.start === '' || !Number.isInteger(Number(opts.start)) ? 1 : Math.max(0, Math.min(999999, Number(opts.start)));
        const digits = Math.max(1, Math.min(8, parseInt(opts.digits, 10) || 3));
        const values = entries.map(({ file }, i) => {
          const [stem, ext] = splitName(leafSafe(file.name));
          const name = opts.find ? stem.replaceAll(opts.find, opts.replace || '') : stem;
          const path = (opts.pattern || '{nom}').replace(/\{(?:nom|n)\}/gu, part => part === '{nom}' ? name : String(start + i).padStart(digits, '0'));
          return { file, path: unique(leafSafe(path, 'fichier') + ext, taken) };
        });
        return { files: [named('fileflow-renommes.zip', await buildZip(values, false, ctx))], text: values.map(item => item.path).join('\n') };
      }
    },
    'data-convert': {
      accept: '.csv,.tsv,.json',
      fields: [
        { name: 'direction', type: 'select', label: 'Conversion', value: 'auto', options: [['auto','Selon le fichier'],['csv','CSV → JSON'],['json','JSON → CSV']] },
        csvField, headerField
      ],
      run: convertData
    },
    'data-clean': {
      accept: '.csv,.tsv',
      fields: [csvField, headerField,
        { name: 'trim', type: 'checkbox', label: 'Retirer les espaces au bord des cellules', value: true },
        { name: 'blanks', type: 'checkbox', label: 'Retirer les lignes vides', value: true },
        { name: 'duplicates', type: 'checkbox', label: 'Retirer les lignes identiques', value: true },
        { name: 'columns', type: 'text', label: 'Colonnes à retirer (noms ou numéros)', placeholder: 'Ex. 2, Commentaire' }
      ],
      run: cleanData
    },
    'data-format': {
      accept: '.json,.txt', fields: [{ name: 'indent', type: 'select', label: 'Indentation', value: '2', options: [['2','2 espaces'],['4','4 espaces'],['0','Compact']] }],
      async run(files, opts) {
        const value = parseJSON(await fileText(files[0]));
        const out = JSON.stringify(value, null, [0, 2, 4].includes(Number(opts.indent)) ? Number(opts.indent) : 2);
        return { files: [named(sourceName(files[0], '.json'), out, 'application/json')], text: out.slice(0, 20000) };
      }
    },
    'data-columns': {
      accept: '.xlsx', fields: [sheetField, csvField], note: 'Les résultats enregistrés des formules sont repris. Les formules ne sont pas recalculées.',
      async run(files, opts, ctx) {
        const data = await excel(await unzip(files[0], ctx), opts.sheet, ctx);
        const name = baseName(files[0].name) + '-' + leafSafe(data.name) + '.csv';
        return { files: [named(name, '\ufeff' + csvString(data.rows, separatorFrom('', opts.separator)), mimeCSV)],
          text: data.rows.length + ' lignes · Feuilles : ' + data.sheetNames.join(', ') };
      }
    },
    'doc-preview': {
      accept: docTypes, fields: [sheetField], note: 'Aperçu textuel des DOCX, XLSX et PPTX. La mise en page et les médias ne sont pas affichés.',
      async run(files, opts, ctx) {
        const data = await office(files[0], opts.sheet, ctx);
        const lines = data.lines.join('\n');
        return { text: data.label + '\n\n' + lines.slice(0, 30000) + (lines.length > 30000 ? '\n\nAperçu raccourci.' : '') };
      }
    },
    'doc-plain': {
      accept: docTypes + ',' + textTypes, fields: [sheetField],
      async run(files, opts, ctx) {
        const file = files[0];
        const text = /\.(?:docx|xlsx|pptx)$/iu.test(file.name)
          ? (await office(file, opts.sheet, ctx)).lines.join('\n') : await fileText(file);
        return { files: [named(sourceName(file, '.txt'), text, mimeText)], text: text.slice(0, 20000) };
      }
    },
    'doc-compare': {
      accept: textTypes, multiple: true, minFiles: 2, note: 'Sélectionne les deux textes dans l’ordre ancien, nouveau.',
      async run(files) {
        if (files.length !== 2) throw new Error('Choisis exactement deux fichiers texte.');
        const diff = textDiff(await fileText(files[0]), await fileText(files[1]));
        const lines = ['--- ' + files[0].name, '+++ ' + files[1].name, ...diff.lines].join('\n');
        return { text: diff.added + ' lignes ajoutées · ' + diff.removed + ' lignes retirées\n\n' + lines.slice(0, 28000),
          files: [named('comparaison.txt', lines, mimeText)] };
      }
    }
  });


  const passwordField = { name: 'password', type: 'password', label: 'Mot de passe (si l’archive est protégée)' };
  index['archive-open'].fields.push(passwordField);
  index['archive-open'].note = '7z, TAR, TAR.GZ et GZ. Choisis les noms à extraire ou laisse la liste vide pour tout extraire.';
  index['zip-preview'].fields.push(passwordField);

  async function zipJS() {
    try {
      const library = await import('./vendor/zipjs/zip-native.min.js');
      return globalThis.zip || library.default || library;
    } catch {
      throw new Error('Cet outil charge un module local. Ouvre FileFlow depuis son adresse HTTPS ou localhost.');
    }
  }

  index['archive-encrypt'] = {
    multiple: true,
    fields: [zipNameField, { name: 'password', type: 'password', label: 'Mot de passe du ZIP' }],
    note: 'Chiffrement AES‑256. Le nom des fichiers apparaît dans l’archive. Ouvre le ZIP avec un logiciel compatible AES.',
    async run(files, opts, ctx) {
      if (!opts.password) throw new Error('Indique un mot de passe.');
      const entries = archiveEntries(files);
      const { BlobReader, BlobWriter, ZipWriter } = await zipJS();
      const zip = new ZipWriter(new BlobWriter('application/zip'), {
        password: opts.password, encryptionStrength: 3, useWebWorkers: false
      });
      for (const [i, entry] of entries.entries()) {
        progress(ctx, 'Chiffrement de ' + entry.path + '…', i, entries.length);
        await zip.add(entry.path, new BlobReader(entry.file), {
          signal: ctx.signal,
          level: 5,
          onprogress(done, total) {
            progress(ctx, 'Chiffrement de ' + entry.path + '…', i + (total ? done / total : 0), entries.length);
          }
        });
      }
      abort(ctx);
      return { files: [named(formatZipName(opts.name), await zip.close())] };
    }
  };

  const nativePreview = index['zip-preview'].run;
  index['zip-preview'].run = async (files, opts, ctx) => {
    if (!opts.password || opts.listOnly) return nativePreview(files, opts, ctx);
    const file = files[0];
    requireSize(file);
    const { BlobReader, ZipReader } = await zipJS();
    const zip = new ZipReader(new BlobReader(file), { password: opts.password, useWebWorkers: false });
    try {
      const files = await zip.getEntries();
      if (files.length > 3000) throw new Error('Le ZIP dépasse 3 000 entrées.');
      const entries = files.filter(entry => !entry.directory).map(entry => ({
        name: entry.filename, size: entry.uncompressedSize, flags: entry.encrypted ? 1 : 0, entry
      }));
      let consumed = 0;
      return await extracted({ entries, async read({ entry, size }) {
        abort(ctx);
        if (!Number.isSafeInteger(size) || size < 0 || (consumed += size) > maxBytes) {
          throw new Error('L’extraction dépasse 100 Mio.');
        }
        let total = 0;
        const parts = [];
        const output = new WritableStream({
          write(value) {
            abort(ctx);
            total += value.byteLength;
            if (total > size) throw new Error('La taille annoncée est dépassée.');
            parts.push(value);
          }
        });
        await entry.getData(output, { checkSignature: true, signal: ctx.signal });
        if (total !== size) throw new Error('La taille du fichier extrait ne correspond pas à celle annoncée.');
        return new Blob(parts);
      } }, opts, ctx);
    } finally { await zip.close(); }
  };

  async function open7zip(file, opts, ctx) {
    requireSize(file, 32 * 1024 * 1024);
    if (typeof Worker !== 'function') throw new Error('La lecture 7z nécessite les workers du navigateur.');
    let Archive;
    try { ({ Archive } = await import('./vendor/libarchive/libarchive.mjs')); }
    catch { throw new Error('Charge FileFlow depuis HTTPS ou localhost pour utiliser le module 7z.'); }
    abort(ctx);
    const script = new URL('./vendor/libarchive/worker-bundle.js', document.baseURI);
    let worker;
    let reject;
    const failure = new Promise((_, handle) => { reject = handle; });
    const abortWorker = () => reject(ctx.signal.reason || new DOMException('Annulé.', 'AbortError'));
    ctx.signal?.addEventListener('abort', abortWorker, { once: true });
    const timer = setTimeout(() => reject(new Error('Le module 7z a atteint la limite de 45 secondes.')), 45000);
    try {
      Archive.init({ getWorker() {
        worker = new Worker(script, { type: 'module' });
        worker.addEventListener('error', () => reject(new Error('Impossible de charger le module 7z sur cette page.')));
        return worker;
      } });
      const wait = task => Promise.race([task, failure]);
      progress(ctx, 'Ouverture de l’archive 7z…');
      const archive = await wait(Archive.open(file));
      if (opts.password) await wait(archive.usePassword(opts.password));
      // Use the flat worker listing: untrusted path components must never become object keys.
      const raw = await wait(archive.client.listFiles());
      if (raw.length > 3000) throw new Error('L’archive 7z dépasse 3 000 entrées.');
      const entries = raw.filter(entry => entry.type !== 'DIR').map(entry => ({
        name: entry.path, size: entry.size, link: entry.type !== 'FILE'
      }));
      let consumed = 0;
      return await wait(extracted({ entries, async read(entry) {
        abort(ctx);
        if (entry.link) throw new Error('Ce type d’entrée 7z n’est pas extrait.');
        if (!Number.isSafeInteger(entry.size) || entry.size < 0 || (consumed += entry.size) > maxBytes) {
          throw new Error('L’extraction dépasse 100 Mio.');
        }
        const blob = await wait(archive.extractSingleFile(entry.name));
        if (blob.size !== entry.size) throw new Error('Taille de sortie inattendue.');
        return blob;
      } }, opts, ctx));
    } finally {
      clearTimeout(timer);
      ctx.signal?.removeEventListener('abort', abortWorker);
      worker?.terminate();
    }
  }
})();

