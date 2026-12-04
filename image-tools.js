'use strict';

(() => {
  const limits = { bytes: 24 * 1024 * 1024, pixels: 32_000_000, side: 8192 };
  const formats = [['image/webp','WebP'],['image/png','PNG'],['image/jpeg','JPEG'],['image/avif','AVIF si encodage disponible']];
  const extensions = { 'image/webp':'webp', 'image/png':'png', 'image/jpeg':'jpg', 'image/avif':'avif' };
  const accept = 'image/*,.heic,.heif,.tiff,.tif,.avif';
  const base = name => name.replace(/\.[^.]+$/, '') || 'image';
  const number = (name,label,value,min,max,step=1) => ({name,label,type:'number',value,min,max,step});
  const select = (name,label,value,options) => ({name,label,type:'select',value,options});
  const dimensions = [number('width','Largeur maximale (px)','',1,8192), number('height','Hauteur maximale (px)','',1,8192)];
  const output = [select('format','Format de sortie','image/webp',formats.slice(0,3)), number('quality','Qualité JPEG ou WebP (%)',85,1,100)];
  const imageTool = (fields,run,note) => ({accept,multiple:true,fields,run,note});

  async function decode(file) {
    if (file.size > limits.bytes) throw new Error('Image de plus de 24 Mio.');
    let image;
    if (typeof createImageBitmap === 'function') {
      try { image = await createImageBitmap(file); } catch { /* Try the platform decoder. */ }
    }
    if (!image) {
      const url = URL.createObjectURL(file);
      try {
        image = await new Promise((resolve,reject) => {
          const element = new Image();
          element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('Le navigateur ne peut pas ouvrir cette image.'));
          element.src = url;
        });
      } finally { URL.revokeObjectURL(url); }
    }
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width * height > limits.pixels || !width || !height) {
      image.close?.();
      throw new Error('Image invalide ou supérieure à 32 mégapixels.');
    }
    return {image,width,height};
  }

  function canvas(width,height) {
    if (width * height > limits.pixels || width > limits.side || height > limits.side) {
      throw new Error('La taille de sortie dépasse les limites de l’outil.');
    }
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    return surface;
  }

  async function encode(surface,type,quality) {
    try {
      const blob = await new Promise(resolve => surface.toBlob(resolve,type,Number(quality || 85)/100));
      if (!blob || blob.type !== type) throw new Error('Format d’export indisponible dans ce navigateur.');
      return blob;
    } finally { surface.width = surface.height = 1; }
  }

  function region(width,height,opts) {
    const x = Math.round(width * Number(opts.x || 0) / 100);
    const y = Math.round(height * Number(opts.y || 0) / 100);
    let w = Math.min(width - x, Math.round(width * Number(opts.cropW || 100) / 100));
    let h = Math.min(height - y, Math.round(height * Number(opts.cropH || 100) / 100));
    if (Math.min(w,h) < 1) throw new Error('Zone de recadrage vide.');
    const ratio = Number(opts.ratio || 0);
    if (ratio) {
      if (w / h > ratio) w = Math.round(h * ratio);
      else h = Math.round(w / ratio);
    }
    return [x,y,w,h];
  }

  async function transform(file,opts) {
    const source = await decode(file);
    try {
      const [x,y,w,h] = region(source.width, source.height, opts);
      const degrees = Number(opts.rotation || 0);
      const swapped = degrees === 90 || degrees === 270;
      const ratio = Math.min(1, Number(opts.width || limits.side)/(swapped?h:w), Number(opts.height || limits.side)/(swapped?w:h));
      const width = Math.max(1,Math.round(w*ratio));
      const height = Math.max(1,Math.round(h*ratio));
      const surface = canvas(swapped ? height : width, swapped ? width : height);
      const g = surface.getContext('2d');
      const type = opts.format || 'image/png';
      if (type === 'image/jpeg') {
        g.fillStyle = '#fff';
        g.fillRect(0,0,surface.width,surface.height);
      }
      g.translate(surface.width/2,surface.height/2);
      g.rotate(degrees*Math.PI/180);
      g.scale(opts.flipX ? -1 : 1,opts.flipY ? -1 : 1);
      g.drawImage(source.image,x,y,w,h,-width/2,-height/2,width,height);
      return {name:base(file.name)+'.'+extensions[type],blob:await encode(surface,type,opts.quality)};
    } finally { source.image.close?.(); }
  }

  async function batch(files,opts,ctx) {
    const results = [];
    const errors = [];
    for (const [index,file] of files.entries()) {
      ctx.signal.throwIfAborted();
      ctx.progress('Image ' + (index + 1) + ' sur ' + files.length, 100*index/files.length);
      try { results.push(await transform(file,opts)); }
      catch (error) { errors.push(file.name + ' · ' + error.message); }
      if (results.reduce((sum,item) => sum + item.blob.size,0) > 160*1024*1024) {
        throw new Error('Le résultat cumulé dépasse 160 Mio. Traite le lot en plusieurs fois.');
      }
    }
    return {files:results,text:errors.join('\n')};
  }

  async function icons([file],opts,ctx) {
    const source = await decode(file);
    try {
      const results = [];
      const sizes = [16,32,48,128,180,192,512];
      for (const [index,size] of sizes.entries()) {
        ctx.signal.throwIfAborted();
        ctx.progress(size + ' px',100*index/sizes.length);
        const surface = canvas(size,size);
        const ratio = Math.min(size/source.width,size/source.height);
        const w = source.width * ratio, h = source.height * ratio;
        surface.getContext('2d').drawImage(source.image,(size-w)/2,(size-h)/2,w,h);
        results.push({name:'icone-'+size+'.png',blob:await encode(surface,'image/png',100)});
      }
      return {files:results};
    } finally { source.image.close?.(); }
  }

  async function collage(files,opts,ctx) {
    const columns = Math.min(files.length,Number(opts.columns || 3));
    const cell = Number(opts.cell || 320);
    const surface = canvas(cell*columns,cell*Math.ceil(files.length/columns));
    const g = surface.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0,0,surface.width,surface.height);
    for (const [index,file] of files.entries()) {
      ctx.signal.throwIfAborted();
      ctx.progress('Image ' + (index+1),100*index/files.length);
      const source = await decode(file);
      try {
        const ratio = Math.min(cell/source.width,cell/source.height);
        const w = source.width*ratio, h = source.height*ratio;
        g.drawImage(source.image,cell*(index%columns)+(cell-w)/2,cell*Math.floor(index/columns)+(cell-h)/2,w,h);
      } finally { source.image.close?.(); }
    }
    return {files:[{name:'planche.png',blob:await encode(surface,'image/png',100)}]};
  }

  Object.assign(globalThis.FileFlowModules ||= {}, {
    'image-convert': imageTool(output,batch),
    'workflow-batch': imageTool([...dimensions,...output],batch,'Applique les mêmes réglages à toutes les images du lot.'),
    'image-resize': imageTool([...dimensions,...output],batch),
    'image-compress': imageTool([select('format','Format de sortie','image/webp',formats.filter(([id]) => id === 'image/webp'|| id === 'image/jpeg')),number('quality','Qualité (%)',70,1,100)],batch,'Teste plusieurs qualités pour comparer le poids et le rendu.'),
    'image-crop': imageTool([select('ratio','Ratio','0',[['0','Libre'],['1','Carré 1:1'],['1.7777778','Paysage 16:9'],['0.75','Portrait 3:4']]),number('x','Départ horizontal (%)',0,0,99),number('y','Départ vertical (%)',0,0,99),number('cropW','Largeur conservée (%)',100,1,100),number('cropH','Hauteur conservée (%)',100,1,100),...output],batch),
    'image-transform': imageTool([select('rotation','Rotation','0',[['0','Aucune'],['90','90°'],['180','180°'],['270','270°']]),{name:'flipX',label:'Miroir horizontal',type:'checkbox'},{name:'flipY',label:'Miroir vertical',type:'checkbox'},...output],batch),
    'image-advanced': imageTool([select('format','Format de sortie','image/png',formats)],batch,'AVIF, TIFF et HEIC en entrée dépendent des formats lisibles par le navigateur. AVIF en sortie exige également un encodeur AVIF.'),
    'image-icon': {accept,run:icons,note:'Sept icônes PNG de 16 à 512 px, avec marges transparentes si nécessaire.'},
    'image-collage': imageTool([number('columns','Colonnes',3,1,8),number('cell','Taille d’une case (px)',320,64,900)],collage),
    'privacy-meta': imageTool(output,batch,'Le réencodage ne reporte pas les métadonnées intégrées à l’original, notamment les champs EXIF GPS. Le navigateur peut écrire ses propres informations d’encodage.')
  });
})();
