'use strict';

(() => {
  const button = document.getElementById('install-app');
  const help = document.getElementById('install-help');
  const offline = document.getElementById('cache-app');
  const status = document.getElementById('install-status');
  const secure = isSecureContext && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator;
  let eventToPrompt;
  let registering;

  function installed() {
    button.hidden = true;
    eventToPrompt = undefined;
    status.textContent = 'FileFlow est installé sur cet appareil.';
  }
  window.addEventListener('beforeinstallprompt',event => {
    event.preventDefault();
    eventToPrompt = event;
  });
  window.addEventListener('appinstalled',installed);
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) installed();
  button.addEventListener('click',async () => {
    if (!eventToPrompt) {
      help.open = true;
      help.querySelector('summary').focus();
      return;
    }
    const prompt = eventToPrompt;
    eventToPrompt = undefined;
    try {
      await prompt.prompt();
      if ((await prompt.userChoice)?.outcome === 'accepted') installed();
    } catch { help.open = true; }
  });

  if (secure) {
    registering = navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }

  offline.addEventListener('click',async () => {
    if (!secure) {
      status.textContent = 'Ouvre FileFlow depuis son adresse HTTPS pour préparer le mode hors connexion.';
      return;
    }
    offline.disabled = true;
    status.textContent = 'Chargement des ressources pour le mode hors connexion…';
    try {
      if (!(await registering)) throw new Error('Cache indisponible dans ce navigateur.');
      const worker = (await navigator.serviceWorker.ready).active;
      const response = await new Promise((resolve,reject) => {
        const channel = new MessageChannel();
        const timeout = setTimeout(() => {
          channel.port1.close();
          reject(new Error('Le chargement est trop long. Réessaie avec une connexion stable.'));
        },120000);
        channel.port1.onmessage = event => {
          if (event.data.progress) { status.textContent = event.data.progress; return; }
          channel.port1.close();
          clearTimeout(timeout);
          resolve(event.data);
        };
        worker.postMessage({type:'fileflow-offline'},[channel.port2]);
      });
      if (!response.ok) throw new Error(response.error);
      status.textContent = 'FileFlow est prêt à être utilisé hors connexion.';
    } catch (error) { status.textContent = error.message; }
    finally { offline.disabled = false; }
  });
})();
