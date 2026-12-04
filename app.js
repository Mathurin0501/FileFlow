'use strict';

(() => {
  const $ = id => document.getElementById(id);
  const el = (tag,text,className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const registry = globalThis.FileFlowModules;
  const catalog = globalThis.FileFlowCatalog;
  const selections = new Map();
  const presetsKey = 'fileflow-v2:preset';
  const jobs = [];
  let favorites = new Set(read('fileflow-v2:favorites',[]));
  let contrast = read('fileflow-v2:contrast',false);
  let category = 'all';
  let active;
  let files = [];
  let previous = [];
  let urls = [];
  let working;
  let previewUrl;
  let previewFile;
  let previewTool;
  const toolDialog = $('tool-dialog');
  const queueDialog = $('queue-dialog');
  const form = $('tool-form');
  const picker = $('pick');
  const drop = $('drop');
  const progress = $('progress');
  const workflow = {
    'privacy-clear': clearFiles,
    'workflow-offline': () => $('cache-app').click(),
    'workflow-install': () => $('install-app').click(),
    'workflow-accessible': toggleContrast,
    'workflow-queue': showQueue,
    'workflow-presets': showPresets,
    'workflow-chain': showChain
  };

  function read(key,fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  }
  function save(key,value) {
    try { localStorage.setItem(key,JSON.stringify(value)); return true; }
    catch { return false; }
  }
  function normalize(value) {
    return value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
  }
  function toggleContrast() {
    contrast = !contrast;
    save('fileflow-v2:contrast',contrast);
    renderTheme();
  }
  function renderTheme() {
    document.documentElement.toggleAttribute('data-contrast',contrast);
    $('theme').setAttribute('aria-pressed',String(contrast));
  }

  function render() {
    const query = normalize($('search').value).trim().split(/\s+/).filter(Boolean);
    const container = $('tools');
    container.replaceChildren();
    let count = 0;
    for (const group of catalog) {
      if (!['all','favorites',group.id].includes(category)) continue;
      const options = group.options.filter(([id,name,detail]) =>
        (category !== 'favorites' || favorites.has(id)) &&
        query.every(word => normalize([name,detail,group.title].join(' ')).includes(word)));
      if (!options.length) continue;
      count += options.length;
      const section = el('section',undefined,'tool-group');
      if (['all','favorites'].includes(category)) section.append(el('h3',group.title));
      const grid = el('div',undefined,'grid');
      for (const [id,name,detail] of options) {
        const card = el('article',undefined,'tile');
        const open = el('button',name,'open');
        open.type = 'button';
        open.addEventListener('click',() => openTool(id,name,detail));
        const star = el('button',favorites.has(id) ? '★' : '☆','fav');
        star.type = 'button';
        star.setAttribute('aria-label','Favori · ' + name);
        star.setAttribute('aria-pressed',String(favorites.has(id)));
        star.addEventListener('click',() => {
          if (favorites.has(id)) favorites.delete(id);
          else favorites.add(id);
          save('fileflow-v2:favorites',[...favorites]);
          if (category === 'favorites' && !favorites.has(id)) {
            render();
            $('categories').querySelector('[aria-pressed=true]')?.focus();
          } else {
            star.textContent = favorites.has(id) ? '★' : '☆';
            star.setAttribute('aria-pressed',String(favorites.has(id)));
          }
        });
        card.append(open,el('p',detail),star);
        if (!registry[id] && !workflow[id]) card.append(el('span','Indisponible dans cette version','pending'));
        grid.append(card);
      }
      section.append(grid);
      container.append(section);
    }
    $('count').textContent = count + (count === 1 ? ' outil' : ' outils');
    if (!count) container.append(el('p',category === 'favorites' && !query ? 'Ajoute un outil à tes favoris avec son étoile.' : 'Aucun outil pour cette recherche.'));
  }

  const nav = $('categories');
  for (const [id,title] of [['all','Tous les outils'],['favorites','Favoris'],...catalog.map(group => [group.id,group.title])]) {
    const button = el('button',title,'category');
    button.type = 'button';
    button.setAttribute('aria-pressed',String(id === category));
    button.addEventListener('click',() => {
      category = id;
      for (const item of nav.children) item.setAttribute('aria-pressed',String(item === button));
      $('catalog-title').textContent = title;
      render();
    });
    nav.append(button);
  }

  function clearResults() {
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    $('results').replaceChildren();
  }

  function addFields(fields,id) {
    const settings = $('settings');
    settings.replaceChildren();
    const defaults = read(presetsKey,{})[id] || {};
    for (const schema of fields) {
      const field = el('label',schema.label,schema.type === 'textarea' ? 'wide' : undefined);
      const input = el(schema.type === 'select' || schema.type === 'textarea' ? schema.type : 'input');
      input.name = schema.name;
      if (input.tagName === 'INPUT') input.type = schema.type || 'text';
      if (schema.type === 'select') {
        for (const option of schema.options) {
          const [value,label] = Array.isArray(option) ? option : [option,option];
          const row = el('option',label);
          row.value = value;
          input.append(row);
        }
      }
      const value = defaults[schema.name] ?? schema.value ?? '';
      if (schema.type === 'checkbox') input.checked = Boolean(value);
      else if (schema.type === 'select' && !value) input.selectedIndex = 0;
      else input.value = value;
      for (const key of ['min','max','step','placeholder','required','maxLength']) {
        if (schema[key] !== undefined) input[key] = schema[key];
      }
      if (schema.type === 'textarea') input.rows = 3;
      if (schema.type === 'checkbox') field.prepend(input,' ');
      else field.append(input);
      settings.append(field);
    }
  }

  function openTool(id,name,detail) {
    if (working) { showQueue(); return; }
    if (workflow[id]) { workflow[id](); return; }
    const tool = registry[id];
    active = tool && {id,name,tool};
    clearResults();
    $('tool-title').textContent = name;
    $('tool-note').textContent = tool?.note || detail;
    $('task-status').textContent = tool ? '' : 'Cette fonction n’est pas disponible.';
    form.hidden = !tool;
    progress.hidden = true;
    if (tool) {
      const hasFiles = tool.files !== false;
      $('file-area').hidden = !hasFiles;
      picker.value = '';
      picker.accept = tool.accept || '';
      picker.multiple = Boolean(tool.multiple || tool.directory);
      picker.toggleAttribute('webkitdirectory',Boolean(tool.directory));
      picker.nextElementSibling.textContent = tool.directory ? 'Sélectionner un dossier' : picker.multiple ? 'Sélectionner vos fichiers' : 'Sélectionner un fichier';
      $('select-note').textContent = tool.directory ? 'Le navigateur te demande de sélectionner le dossier et de confirmer la lecture locale.' : 'Glisser-déposer disponible.';
      addFields(tool.fields || [],id);
      $('save-preset').hidden = !(tool.fields || []).some(field => field.type !== 'password');
      files = selections.get(id) || [];
      renderFiles();
    }
    toolDialog.showModal();
  }

  function selectFiles(list) {
    if (!active || working || !list.length) return;
    const tool = active.tool;
    const maximum = tool.directory ? 1000 : tool.multiple ? 100 : 1;
    files = [...list].slice(0,maximum);
    selections.set(active.id,files);
    clearResults();
    $('task-status').textContent = list.length > maximum ? 'Seuls les ' + maximum + ' premiers éléments sont retenus.' : '';
    renderFiles();
  }

  function renderFiles() {
    const list = $('selection');
    list.replaceChildren();
    for (const [index,file] of files.slice(0,100).entries()) {
      const item = el('li',file.webkitRelativePath || file.name);
      if (files.length > 1 && files.length <= 30) {
        const up = el('button','↑','secondary');
        const down = el('button','↓','secondary');
        for (const [control,offset,label] of [[up,-1,'Monter'],[down,1,'Descendre']]) {
          control.type = 'button';
          control.disabled = !files[index+offset];
          control.setAttribute('aria-label',label + ' ' + file.name);
          control.addEventListener('click',() => {
            if (working) return;
            [files[index],files[index+offset]] = [files[index+offset],files[index]];
            renderFiles();
            list.children[index+offset]?.querySelector('button:not(:disabled)')?.focus();
          });
          item.append(control);
        }
      }
      list.append(item);
    }
    if (files.length > 100) list.append(el('li',(files.length-100)+' autres fichiers.'));
    $('run').disabled = Boolean(working) || (active.tool.files !== false && files.length < (active.tool.minFiles ?? 1));
    $('reuse').hidden = !previous.length || Boolean(active.tool.directory);
    renderMediaPreview();
  }

  function clearMediaPreview() {
    const target = $('media-preview');
    target.replaceChildren();
    target.hidden = true;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = previewFile = previewTool = undefined;
  }

  function renderMediaPreview() {
    const id = active.id;
    if (!files.length || !/^(?:video|audio)-/.test(id)) { clearMediaPreview(); return; }
    if (previewFile === files[0] && previewTool === id) return;
    clearMediaPreview();
    previewFile = files[0];
    previewTool = id;
    previewUrl = URL.createObjectURL(previewFile);
    const target = $('media-preview');
    target.hidden = false;
    const player = el(id.startsWith('video-') ? 'video' : 'audio');
    player.controls = true;
    player.preload = 'metadata';
    player.src = previewUrl;
    target.append(player);
    const actions = el('div',undefined,'actions');
    for (const [name,text] of [['start','Fixer le début ici'],['end','Fixer la fin ici'],['at','Choisir cette image']]) {
      const field = $('settings').querySelector('[name="'+name+'"]');
      if (!field) continue;
      const button = el('button',text,'secondary');
      button.type = 'button';
      button.addEventListener('click',() => { field.value = player.currentTime.toFixed(2); });
      actions.append(button);
    }
    target.append(actions);
  }

  picker.addEventListener('change',() => { selectFiles(picker.files); picker.value = ''; });
  drop.addEventListener('dragover',event => {
    event.preventDefault();
    if (!working && !active?.tool.directory) drop.classList.add('over');
  });
  drop.addEventListener('dragleave',() => drop.classList.remove('over'));
  drop.addEventListener('drop',event => {
    event.preventDefault();
    drop.classList.remove('over');
    if (!active?.tool.directory) selectFiles(event.dataTransfer.files);
  });
  $('reuse').addEventListener('click',() => selectFiles(previous));
  $('close-tool').addEventListener('click',() => toolDialog.close());
  toolDialog.addEventListener('close',() => { if (!toolDialog.open) clearMediaPreview(); });

  function values() {
    return Object.fromEntries([...$('settings').querySelectorAll('[name]')]
      .map(input => [input.name,input.type === 'checkbox' ? input.checked : input.value]));
  }
  $('save-preset').addEventListener('click',() => {
    const settings = read(presetsKey,{});
    const options = values();
    for (const field of active.tool.fields || []) if (field.type === 'password') delete options[field.name];
    settings[active.id] = options;
    $('task-status').textContent = save(presetsKey,settings) ? 'Réglages mémorisés pour cet outil.' : 'Le navigateur ne permet pas de mémoriser les réglages.';
  });

  function prepareFile(record) {
    return new File([record.blob],record.name,{type:record.blob.type});
  }
  function renderResult(result) {
    clearResults();
    if (result.text) $('results').append(el('pre',result.text));
    if (!result.files?.length) return;
    previous = result.files.map(prepareFile);
    const list = el('ul');
    for (const file of previous) {
      const link = el('a','Télécharger ' + file.name,'download');
      const url = URL.createObjectURL(file);
      urls.push(url);
      link.href = url;
      link.download = file.name;
      const item = el('li');
      item.append(link);
      list.append(item);
    }
    $('results').append(list);
    const next = el('button','Enchaîner avec un autre outil','secondary');
    next.type = 'button';
    next.addEventListener('click',showChain);
    $('results').append(next);
  }

  async function run(event) {
    event.preventDefault();
    if (working || !active || $('run').disabled) return;
    clearResults();
    const tool = active.tool;
    const controller = new AbortController();
    const job = {name:active.name,status:'En cours',controller};
    working = job;
    const options = values();
    $('run').disabled = picker.disabled = true;
    $('save-preset').disabled = $('reuse').disabled = true;
    $('cancel').hidden = false;
    progress.hidden = false;
    progress.removeAttribute('value');
    $('task-status').textContent = 'Traitement en cours…';
    function update(message,percent) {
      if (controller.signal.aborted) return;
      $('task-status').textContent = job.status = message;
      if (Number.isFinite(percent)) progress.value = Math.max(0,Math.min(100,percent));
      updateQueue();
    }
    try {
      await new Promise(resolve => setTimeout(resolve,16));
      const result = await tool.run([...files],options,{signal:controller.signal,progress:update});
      controller.signal.throwIfAborted();
      renderResult(result);
      job.status = 'Terminé';
    } catch (error) {
      job.status = controller.signal.aborted ? 'Annulé' : 'Erreur · ' + (error.message || 'Traitement interrompu.');
    } finally {
      $('task-status').textContent = job.status;
      jobs.unshift(job.name + ' · ' + job.status);
      if (jobs.length > 12) jobs.pop();
      working = undefined;
      picker.disabled = $('reuse').disabled = $('save-preset').disabled = false;
      $('cancel').hidden = progress.hidden = true;
      renderFiles();
      updateQueue();
    }
  }

  function updateQueue() {
    $('queue-current').textContent = working ? working.name + ' · ' + working.status : 'Aucun traitement en cours.';
    $('queue-cancel').hidden = !working;
    $('history').replaceChildren(...jobs.map(item => el('li',item)));
  }
  function showQueue() {
    if (toolDialog.open) toolDialog.close();
    updateQueue();
    queueDialog.showModal();
  }
  function cancel() {
    if (!working) return;
    working.controller.abort();
    working.status = 'Annulation demandée';
    $('task-status').textContent = working.status;
    updateQueue();
  }
  function info(title,text) {
    active = undefined;
    clearResults();
    $('tool-title').textContent = title;
    $('tool-note').textContent = text;
    $('task-status').textContent = '';
    progress.hidden = form.hidden = true;
    if (!toolDialog.open) toolDialog.showModal();
  }
  function clearFiles() {
    previous = [];
    files = [];
    selections.clear();
    clearMediaPreview();
    picker.value = '';
    info('Espace de travail vidé','Les sélections et résultats en mémoire ont été effacés.');
  }
  function showPresets() {
    const count = Object.keys(read(presetsKey,{})).length;
    info('Réglages mémorisés','Reprends tes réglages en ouvrant un outil. Utilise « Mémoriser ces réglages » pour enregistrer les valeurs actuelles.');
    $('results').append(el('p',count+' outils avec des réglages enregistrés.'));
    if (!count) return;
    const clear = el('button','Effacer les réglages','secondary');
    clear.addEventListener('click',() => {
      save(presetsKey,{});
      showPresets();
    });
    $('results').append(clear);
  }
  function showChain() {
    if (!previous.length) {
      info('Enchaîner les outils','Télécharge ou réutilise le résultat d’un premier traitement. Les fichiers de sortie restent disponibles pendant cette session.');
      return;
    }
    info('Choisis le prochain outil','Tu retrouveras tes fichiers avec « Utiliser les résultats précédents » dans l’outil suivant.');
    const title = previous.length + (previous.length === 1 ? ' fichier prêt' : ' fichiers prêts');
    $('results').append(el('p',title));
    const zip = el('button','Préparer un ZIP','secondary');
    zip.type = 'button';
    zip.addEventListener('click',() => {
      toolDialog.close();
      openTool('zip-store','Regrouper des fichiers en ZIP','Crée une archive avec les résultats.');
      if (active) selectFiles(previous);
    });
    $('results').append(zip);
  }

  form.addEventListener('submit',run);
  $('cancel').addEventListener('click',cancel);
  $('queue-cancel').addEventListener('click',cancel);
  $('search').addEventListener('input',render);
  $('theme').addEventListener('click',toggleContrast);
  renderTheme();
  render();
})();
