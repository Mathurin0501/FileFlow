'use strict';
(() => {
  const sniff = async file => {
    const b = new Uint8Array(await file.slice(0,64).arrayBuffer());
    const ascii = new TextDecoder('latin1').decode(b);
    const lead = (...bytes) => bytes.every((byte,index) => byte === b[index]);
    if (lead(0x89,0x50,0x4e,0x47)) return ['PNG','png'];
    if (lead(0xff,0xd8,0xff)) return ['JPEG','jpeg,jpg'];
    if (ascii.startsWith('GIF8')) return ['GIF','gif'];
    if (ascii.startsWith('%PDF-')) return ['PDF','pdf'];
    if (ascii.startsWith('PK\x03\x04') || ascii.startsWith('PK\x05\x06')) return ['Conteneur ZIP','zip,docx,pptx,xlsx,odt,odp,ods,epub'];
    if (ascii.startsWith('OggS')) return ['Ogg','ogg,opus,ogv'];
    if (ascii.startsWith('fLaC')) return ['FLAC','flac'];
    if (ascii.startsWith('RIFF')) {
      if (ascii.includes('WEBP')) return ['WebP','webp'];
      if (ascii.includes('WAVE')) return ['WAVE','wav'];
    }
    if (ascii.slice(4,8) === 'ftyp') return ['Conteneur ISO BMFF','mp4,m4a,mov,avif,heic,heif'];
    if (lead(0x1f,0x8b)) return ['GZIP','gz,tgz'];
    if (lead(0x37,0x7a,0xbc,0xaf,0x27,0x1c)) return ['7-Zip','7z'];
    if (lead(0x4d,0x5a)) return ['Programme Windows','exe,dll'];
    if (lead(0x7f,0x45,0x4c,0x46)) return ['Programme ELF','elf,so'];
    return ['Signature non reconnue',''];
  };
  Object.assign(globalThis.FileFlowModules ||= {}, {
    'privacy-view': {multiple:true, async run(files) {
      const lines = [];
      for (const file of files) {
        const [signature] = await sniff(file);
        lines.push([file.name, file.size.toLocaleString('fr-FR')+' octets', file.type || 'Type déclaré indisponible', signature, file.lastModified ? new Date(file.lastModified).toLocaleString('fr-FR') : 'Date indisponible'].join(' · '));
      }
      return {text:lines.join('\n')};
    }},
    'privacy-format': {multiple:true, async run(files) {
      const lines = [];
      for (const file of files) {
        const [signature,compatible] = await sniff(file);
        const ext = file.name.toLowerCase().split('.').pop();
        const note = !compatible ? 'comparaison non concluante' : compatible.split(',').includes(ext) ? 'extension compatible' : 'extension différente du format détecté';
        lines.push(file.name + ' · ' + signature + ' · ' + note);
      }
      return {text:lines.join('\n')};
    }},
    'privacy-fingerprint': {multiple:true, async run(files,opts,ctx) {
      if (!globalThis.crypto?.subtle) throw new Error('Cette fonction nécessite HTTPS ou un navigateur qui autorise Web Crypto en local.');
      const hashes = [];
      for (const [index,file] of files.entries()) {
        ctx.signal.throwIfAborted();
        ctx.progress('Empreinte de ' + file.name,100*index/files.length);
        const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
        hashes.push([...bytes].map(byte => byte.toString(16).padStart(2,'0')).join(''));
      }
      const lines = files.map((file,index) => file.name+' · '+hashes[index]);
      if (files.length > 1) lines.push(new Set(hashes).size === 1 ? 'Empreintes identiques.' : 'Au moins deux empreintes différentes.');
      return {text:lines.join('\n')};
    }}
  });
})();
