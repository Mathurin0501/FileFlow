'use strict';

(() => {
  const maxDuration = 300;
  const audioSize = 80 * 1024 * 1024;
  const videoSize = 150 * 1024 * 1024;
  const converters = {
    wav: { extension: 'wav' },
    webm: { extension: 'webm', mimes: ['audio/webm;codecs=opus', 'audio/webm'] },
    opus: { extension: 'ogg', mimes: ['audio/ogg;codecs=opus', 'audio/ogg'] },
    m4a: { extension: 'm4a', mimes: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'] }
  };
  const encoders = {
    webm: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'],
    mp4: ['video/mp4;codecs=avc1.42001E,mp4a.40.2', 'video/mp4']
  };

  function check(signal) {
    if (signal?.aborted) throw signal.reason || new DOMException('Traitement annulé.', 'AbortError');
  }

  function fileName(file, suffix, extension) {
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100);
    return (stem || 'fileflow') + suffix + '.' + extension;
  }

  function result(file, blob, suffix, extension, detail) {
    return { files: [{ name: fileName(file, suffix, extension), blob }], text: detail };
  }

  function validate(file, limit) {
    if (!file?.size) throw new Error('Choisis un fichier contenant des données.');
    if (file.size > limit) throw new Error('Ce fichier dépasse la limite de ' + limit / (1024 * 1024) + ' Mio.');
  }

  function time(value, fallback) {
    const parsed = value === '' || value == null ? fallback : Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Indique des temps positifs en secondes.');
    return parsed;
  }

  function range(duration, options) {
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('La durée du média est inconnue.');
    const start = time(options.start, 0);
    const end = time(options.end, duration);
    if (start >= Math.min(end, duration) || end > duration + 0.002) throw new Error('Vérifie que le passage se trouve entre 0 et ' + duration.toFixed(2) + ' secondes et que sa fin suit son début.');
    const stop = Math.min(end, duration);
    if (stop - start > maxDuration) throw new Error('Sélectionne un passage de 5 minutes maximum.');
    return { start, end: stop, duration: stop - start };
  }

  function wav(samples, sampleRate, frames, first, signal) {
    const channels = samples.length;
    const bytes = new ArrayBuffer(44 + frames * channels * 2);
    const view = new DataView(bytes);
    const text = (offset, value) => {
      for (let index = 0; index < value.length; index++) view.setUint8(offset + index, value.charCodeAt(index));
    };
    text(0, 'RIFF');
    view.setUint32(4, bytes.byteLength - 8, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * 2, true);
    view.setUint16(32, channels * 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, bytes.byteLength - 44, true);
    let offset = 44;
    for (let index = 0; index < frames; index++) {
      if ((index & 65535) === 0) check(signal);
      for (const channel of samples) {
        const sample = Math.max(-1, Math.min(1, channel[index + first]));
        view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true);
        offset += 2;
      }
    }
    return new Blob([bytes], { type: 'audio/wav' });
  }

  function operationSignal(signal, start, timeout = 12000) {
    check(signal);
    return new Promise((resolve, reject) => {
      const stop = () => done(false, signal.reason || new DOMException('Traitement annulé.', 'AbortError'));
      const timer = setTimeout(() => done(false, new Error('Le navigateur n’a pas terminé cette opération à temps.')), timeout);
      const done = (success, value) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        success ? resolve(value) : reject(value);
      };
      signal?.addEventListener('abort', stop, { once: true });
      Promise.resolve().then(start).then(value => done(true, value), error => done(false, error));
    });
  }

  function mediaEvent(media, event, signal, action) {
    check(signal);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('Le navigateur ne parvient pas à lire ce fichier.')), 12000);
      const success = () => finish();
      const failure = () => finish(new Error('Ce format ou ce codec n’est pas lisible dans ce navigateur.'));
      const cancelled = () => finish(signal.reason || new DOMException('Traitement annulé.', 'AbortError'));
      function finish(error) {
        clearTimeout(timer);
        media.removeEventListener(event, success);
        media.removeEventListener('error', failure);
        signal?.removeEventListener('abort', cancelled);
        error ? reject(error) : resolve();
      }
      media.addEventListener(event, success, { once: true });
      media.addEventListener('error', failure, { once: true });
      signal?.addEventListener('abort', cancelled, { once: true });
      try { action(); } catch (error) { finish(error); }
    });
  }

  function liveAudio(signal) {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Audio) throw new Error('Le traitement audio est indisponible dans ce navigateur.');
    const audio = new Audio();
    let ready;
    try {
      ready = audio.state === 'running' ? Promise.resolve() :
        (() => {
          const resumed = audio.resume();
          return operationSignal(signal, () => resumed, 5000);
        })();
    } catch (error) {
      ready = Promise.reject(error);
    }
    ready.catch(() => {});
    return { audio, ready };
  }

  async function decode(file, ctx) {
    const Audio = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
    if (!Audio) throw new Error('Le décodage audio est indisponible dans ce navigateur.');
    ctx.progress('Lecture de la piste audio…', 10);
    await loadMedia(file, 'audio', ctx.signal, element => {
      if (!Number.isFinite(element.duration) || element.duration > maxDuration * 2) {
        throw new Error('Choisis un fichier audio dont la durée totale ne dépasse pas 10 minutes.');
      }
    });
    const bytes = await file.arrayBuffer();
    check(ctx.signal);
    // Keep sample rate and memory predictable across devices.
    const decoder = new Audio(2, 1, 44100);
    try {
      return await operationSignal(ctx.signal, () => decoder.decodeAudioData(bytes), 25000);
    } catch (error) {
      check(ctx.signal);
      throw new Error('Ce format audio n’est pas décodable ici, ou le fichier est illisible.', { cause: error });
    }
  }

  function encoding(types, suffix) {
    const Recorder = globalThis.MediaRecorder;
    const mimetype = types.find(type => Recorder?.isTypeSupported?.(type));
    if (!mimetype) throw new Error('Ton navigateur ne propose pas l’encodage ' + suffix + '. Essaie un autre format de sortie.');
    return mimetype;
  }

  function recording(stream, mimetype, rates, seconds, signal, begin) {
    check(signal);
    const recorder = new MediaRecorder(stream, { mimeType: mimetype, ...rates });
    const chunks = [];
    return new Promise((resolve, reject) => {
      let timer;
      const abort = () => fail(signal.reason || new DOMException('Traitement annulé.', 'AbortError'));
      const done = () => {
        if (recorder.state === 'recording') {
          try { recorder.stop(); } catch (error) { fail(error); }
        }
      };
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      };
      function fail(error) {
        cleanup();
        reject(error);
        if (recorder.state === 'recording') {
          try { recorder.stop(); } catch { /* Rejection already sent. */ }
        }
      }
      recorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => fail(new Error('Le navigateur a interrompu l’encodage du média.'));
      recorder.onstop = () => {
        cleanup();
        if (!chunks.length) reject(new Error('L’encodage n’a produit aucun résultat.'));
        else resolve(new Blob(chunks, { type: recorder.mimeType || mimetype }));
      };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        recorder.start(500);
        timer = setTimeout(() => fail(new Error('Encodage interrompu. Garde cet onglet ouvert pendant le traitement.')), seconds * 1000 + 15000);
        Promise.resolve(begin(done, fail)).catch(fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  function audioExport(buffer, clip, signal) {
    if (buffer.numberOfChannels < 1 || buffer.numberOfChannels > 2) throw new Error('L’export WAV accepte les pistes mono ou stéréo.');
    const first = Math.floor(clip.start * buffer.sampleRate);
    const end = Math.min(buffer.length, Math.ceil(clip.end * buffer.sampleRate));
    const samples = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
    return wav(samples, buffer.sampleRate, end - first, first, signal);
  }

  async function audioFile(file, opts, ctx) {
    validate(file, audioSize);
    const format = opts.format || 'wav';
    const target = converters[format];
    if (!target) throw new Error('Format audio de sortie invalide.');
    const mimetype = target.mimes && encoding(target.mimes, target.extension.toUpperCase());
    const live = mimetype && liveAudio(ctx.signal);
    try {
      const buffer = await decode(file, ctx);
      const clip = range(buffer.duration, opts);
      let blob;
      if (format === 'wav') {
        ctx.progress('Préparation du fichier WAV…', 65);
        blob = audioExport(buffer, clip, ctx.signal);
      } else {
        const { audio, ready } = live;
        await ready;
        const output = audio.createMediaStreamDestination();
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(output);
        let timer;
        try {
          blob = await recording(output.stream, mimetype, { audioBitsPerSecond: 128000 }, clip.duration, ctx.signal, (finish) => {
            const started = audio.currentTime;
            timer = setInterval(() => {
              const elapsed = Math.min(clip.duration, audio.currentTime - started);
              ctx.progress('Encodage audio… ' + Math.floor(elapsed) + ' s / ' + Math.ceil(clip.duration) + ' s', Math.min(98, 40 + elapsed / clip.duration * 58));
            }, 200);
            source.onended = finish;
            source.start(0, clip.start, clip.duration);
          });
        } finally {
          clearInterval(timer);
          try { source.stop(); } catch { /* The source can already be finished. */ }
          source.disconnect();
          output.stream.getTracks().forEach(track => track.stop());
        }
      }
      return result(file, blob, '-audio', target.extension, 'Passage exporté · ' + clip.duration.toFixed(2) + ' s.');
    } finally {
      if (live) await live.audio.close().catch(() => {});
    }
  }

  async function loadMedia(file, kind, signal, work) {
    validate(file, kind === 'video' ? videoSize : audioSize);
    check(signal);
    const media = document.createElement(kind);
    const url = URL.createObjectURL(file);
    media.preload = kind === 'video' ? 'auto' : 'metadata';
    media.playsInline = true;
    try {
      const firstEvent = kind === 'video' ? 'loadeddata' : 'loadedmetadata';
      await mediaEvent(media, firstEvent, signal, () => { media.src = url; });
      if (kind === 'video' && (!media.videoWidth || !media.videoHeight)) {
        throw new Error('Le fichier ne contient pas de piste vidéo lisible.');
      }
      return await work(media);
    } finally {
      media.pause();
      media.removeAttribute('src');
      media.load();
      URL.revokeObjectURL(url);
    }
  }

  async function seek(media, seconds, signal) {
    check(signal);
    if (Math.abs(media.currentTime - seconds) < 0.0001 && !media.seeking) return;
    await mediaEvent(media, 'seeked', signal, () => { media.currentTime = seconds; });
  }

  function createCanvas(media, maxEdge, even = false) {
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, maxEdge / Math.max(media.videoWidth, media.videoHeight));
    const dimension = pixels => even ? Math.max(2, Math.floor(pixels * ratio / 2) * 2) : Math.max(1, Math.floor(pixels * ratio));
    canvas.width = dimension(media.videoWidth);
    canvas.height = dimension(media.videoHeight);
    const painter = canvas.getContext('2d');
    if (!painter) throw new Error('Le rendu des images est indisponible dans ce navigateur.');
    return { canvas, draw: () => painter.drawImage(media, 0, 0, canvas.width, canvas.height) };
  }

  function videoStill(file, opts, ctx) {
    ctx.progress('Chargement de la vidéo…', 15);
    return loadMedia(file, 'video', ctx.signal, async media => {
      const at = time(opts.at, 0);
      if (at >= media.duration) throw new Error('Choisis un instant inférieur à ' + media.duration.toFixed(2) + ' secondes.');
      await seek(media, at, ctx.signal);
      if (media.readyState < 2) throw new Error('Aucune image disponible à cet instant.');
      ctx.progress('Création de l’image…', 70);
      const { canvas, draw } = createCanvas(media, 8192);
      draw();
      const jpeg = opts.format === 'jpeg';
      const blob = await new Promise(resolve => canvas.toBlob(resolve, jpeg ? 'image/jpeg' : 'image/png', 0.9));
      check(ctx.signal);
      if (!blob) throw new Error('L’image n’a pas pu être enregistrée.');
      return result(file, blob, '-image', jpeg ? 'jpg' : 'png', canvas.width + ' × ' + canvas.height + ' px.');
    });
  }

  async function encodeVideo(file, opts, ctx) {
    const format = opts.format || 'auto';
    const preferMp4 = format === 'mp4';
    const formats = format === 'auto' ? ['webm', 'mp4'] : [format];
    const actual = formats.find(item => encoders[item]?.some(type => globalThis.MediaRecorder?.isTypeSupported?.(type)));
    if (!actual) throw new Error('Ton navigateur ne propose pas l’encodage vidéo demandé. Essaie WebM ou MP4 dans un navigateur compatible.');
    const mimetype = encoding(encoders[actual], preferMp4 ? 'MP4' : actual.toUpperCase());
    const withSound = opts.sound !== false;
    const live = withSound && liveAudio(ctx.signal);
    try {
      return await loadMedia(file, 'video', ctx.signal, async media => {
        const clip = range(media.duration, opts);
        await seek(media, clip.start, ctx.signal);
        const maxEdge = opts.resolution === 'original' ? 4096 : Number(opts.resolution || 1280);
        if (!Number.isFinite(maxEdge) || maxEdge < 144 || maxEdge > 4096) throw new Error('Taille de sortie invalide.');
        const { canvas, draw } = createCanvas(media, maxEdge, true);
        if (!canvas.captureStream) throw new Error('L’encodage vidéo local est indisponible dans ce navigateur.');
        const stream = canvas.captureStream(30);
        let source;
        let output;
        let timer;
        let onEnd;
        let onError;
        try {
          media.muted = !withSound;
          if (live) {
            await live.ready;
            source = live.audio.createMediaElementSource(media);
            output = live.audio.createMediaStreamDestination();
            source.connect(output);
            output.stream.getAudioTracks().forEach(track => stream.addTrack(track));
          }
          const bitrate = Math.max(300000, Math.min(8000000, Number(opts.bitrate || 2200) * 1000));
          if (!Number.isFinite(bitrate)) throw new Error('Débit vidéo invalide.');
          draw();
          ctx.progress('Préparation de l’encodage vidéo…', 15);
          const blob = await recording(stream, mimetype, { videoBitsPerSecond: bitrate, audioBitsPerSecond: 128000 }, clip.duration, ctx.signal, async (finish, fail) => {
            onEnd = finish;
            onError = () => fail(new Error('La lecture de la vidéo a été interrompue.'));
            media.addEventListener('ended', onEnd, { once: true });
            media.addEventListener('error', onError, { once: true });
            timer = setInterval(() => {
              try {
                if (media.readyState >= 2) draw();
                const elapsed = Math.min(clip.duration, media.currentTime - clip.start);
                ctx.progress('Encodage vidéo… ' + Math.floor(elapsed) + ' s / ' + Math.ceil(clip.duration) + ' s', 20 + elapsed / clip.duration * 78);
                if (media.currentTime >= clip.end || media.ended) {
                  media.pause();
                  finish();
                }
              } catch (error) { fail(error); }
            }, 33);
            await media.play();
          });
          return result(file, blob, '-video', actual, canvas.width + ' × ' + canvas.height + ' px · ' + (blob.size / (1024 * 1024)).toFixed(2) + ' Mio.');
        } finally {
          clearInterval(timer);
          if (onEnd) media.removeEventListener('ended', onEnd);
          if (onError) media.removeEventListener('error', onError);
          source?.disconnect();
          stream.getTracks().forEach(track => track.stop());
        }
      });
    } finally {
      if (live) await live.audio.close().catch(() => {});
    }
  }

  function captureWav(media, audio, clip, ctx) {
    if (!audio.createScriptProcessor) throw new Error('Essaie WebM, Ogg ou M4A pour ce fichier. La capture WAV est indisponible dans ce navigateur.');
    const frameLimit = Math.ceil(clip.duration * audio.sampleRate);
    const samples = [new Float32Array(frameLimit), new Float32Array(frameLimit)];
    const source = audio.createMediaElementSource(media);
    // A silent output keeps the browser's audio graph active during local capture.
    const tap = audio.createScriptProcessor(4096, 2, 2);
    const silent = audio.createGain();
    silent.gain.value = 0;
    source.connect(tap);
    tap.connect(silent);
    silent.connect(audio.destination);
    let frames = 0;
    const promise = new Promise((resolve, reject) => {
      const abort = () => finish(ctx.signal.reason || new DOMException('Traitement annulé.', 'AbortError'));
      const ended = () => finish();
      const error = () => finish(new Error('Le navigateur a interrompu la lecture de la vidéo.'));
      const timer = setTimeout(() => finish(new Error('Capture audio interrompue. Garde cet onglet ouvert.')), clip.duration * 1000 + 15000);
      const interval = setInterval(() => {
        const elapsed = Math.min(clip.duration, media.currentTime - clip.start);
        ctx.progress('Extraction du son… ' + Math.floor(elapsed) + ' s', 20 + elapsed / clip.duration * 78);
        if (media.currentTime >= clip.end) finish();
      }, 120);
      function finish(problem) {
        clearTimeout(timer);
        clearInterval(interval);
        ctx.signal?.removeEventListener('abort', abort);
        media.removeEventListener('ended', ended);
        media.removeEventListener('error', error);
        tap.onaudioprocess = null;
        media.pause();
        if (problem) reject(problem);
        else if (!frames) reject(new Error('Aucun son n’a été capturé dans cette vidéo.'));
        else resolve(frames);
      }
      tap.onaudioprocess = event => {
        if (media.paused || frames >= frameLimit) return;
        const count = Math.min(event.inputBuffer.length, frameLimit - frames);
        for (let index = 0; index < 2; index++) {
          const channel = Math.min(index, event.inputBuffer.numberOfChannels - 1);
          samples[index].set(event.inputBuffer.getChannelData(channel).subarray(0, count), frames);
        }
        frames += count;
      };
      ctx.signal?.addEventListener('abort', abort, { once: true });
      media.addEventListener('ended', ended, { once: true });
      media.addEventListener('error', error, { once: true });
      try { media.play().catch(finish); } catch (error) { finish(error); }
    });
    return promise.then(length => wav(samples, audio.sampleRate, length, 0, ctx.signal)).finally(() => {
      source.disconnect();
      tap.disconnect();
      silent.disconnect();
    });
  }

  async function extractAudio(file, opts, ctx) {
    const format = opts.format || 'wav';
    const target = converters[format];
    if (!target) throw new Error('Format audio de sortie invalide.');
    const mimetype = target.mimes && encoding(target.mimes, target.extension.toUpperCase());
    const live = liveAudio(ctx.signal);
    try {
      return await loadMedia(file, 'video', ctx.signal, async media => {
        const clip = range(media.duration, opts);
        await seek(media, clip.start, ctx.signal);
        await live.ready;
        check(ctx.signal);
        if (media.audioTracks && !media.audioTracks.length) throw new Error('Cette vidéo ne contient aucune piste audio.');
        ctx.progress('Extraction de la piste audio…', 20);
        let blob;
        if (!mimetype) {
          blob = await captureWav(media, live.audio, clip, ctx);
        } else {
          const source = live.audio.createMediaElementSource(media);
          const output = live.audio.createMediaStreamDestination();
          source.connect(output);
          let timer;
          let ended;
          let onError;
          try {
            blob = await recording(output.stream, mimetype, { audioBitsPerSecond: 128000 }, clip.duration, ctx.signal, async (finish, fail) => {
              ended = finish;
              onError = () => fail(new Error('La lecture de la vidéo a été interrompue.'));
              media.addEventListener('ended', ended, { once: true });
              media.addEventListener('error', onError, { once: true });
              timer = setInterval(() => {
                const elapsed = Math.min(clip.duration, media.currentTime - clip.start);
                ctx.progress('Extraction du son… ' + Math.floor(elapsed) + ' s', 20 + elapsed / clip.duration * 78);
                if (media.currentTime >= clip.end) {
                  media.pause();
                  finish();
                }
              }, 65);
              await media.play();
            });
          } finally {
            clearInterval(timer);
            if (ended) media.removeEventListener('ended', ended);
            if (onError) media.removeEventListener('error', onError);
            source.disconnect();
            output.stream.getTracks().forEach(track => track.stop());
          }
        }
        return result(file, blob, '-son', target.extension, 'Piste audio exportée · ' + clip.duration.toFixed(2) + ' s.');
      });
    } finally {
      await live.audio.close().catch(() => {});
    }
  }

  const clipFields = [
    { name: 'start', label: 'Début (secondes)', type: 'number', min: 0, step: 0.01, value: '0' },
    { name: 'end', label: 'Fin (secondes)', type: 'number', min: 0, step: 0.01, placeholder: 'Jusqu’à la fin du fichier' }
  ];
  const audioFormat = { name: 'format', label: 'Format de sortie', type: 'select', value: 'wav', options: [
    ['wav', 'WAV · PCM 16 bits'], ['webm', 'WebM · Opus si disponible'], ['opus', 'Ogg · Opus si disponible'], ['m4a', 'M4A · si disponible']
  ] };
  const videoFormat = { name: 'format', label: 'Format de sortie', type: 'select', value: 'auto', options: [
    ['auto', 'Choisir un format compatible'], ['webm', 'WebM'], ['mp4', 'MP4']
  ] };
  const resolution = { name: 'resolution', label: 'Côté le plus long', type: 'select', value: '1280', options: [
    ['original', 'Taille d’origine (4 096 px maximum)'], ['1920', '1 920 px'], ['1280', '1 280 px'], ['960', '960 px'], ['640', '640 px']
  ] };
  const bitrate = { name: 'bitrate', label: 'Débit vidéo cible (kbit/s)', type: 'number', min: 300, max: 8000, step: 50, value: '1500' };
  const sound = { name: 'sound', label: 'Conserver le son', type: 'checkbox', value: true };
  const localAudio = 'Jusqu’à 80 Mio, 10 minutes en entrée et 5 minutes exportées. Les codecs d’entrée et les formats compressés dépendent du navigateur.';
  const localVideo = 'Jusqu’à 150 Mio et 5 minutes par passage. L’encodage prend environ la durée du passage. Garde cet onglet ouvert.';
  const audioAccept = 'audio/*,.wav,.mp3,.ogg,.opus,.m4a,.flac,.aac';
  const videoAccept = 'video/*,.mp4,.webm,.mov,.mkv,.ogv';

  Object.assign(globalThis.FileFlowModules ||= {}, {
    'audio-convert': { accept: audioAccept, fields: [audioFormat], note: localAudio, run: ([file], opts, ctx) => audioFile(file, opts, ctx) },
    'audio-cut': { accept: audioAccept, fields: [...clipFields, audioFormat], note: localAudio, run: ([file], opts, ctx) => audioFile(file, opts, ctx) },
    'video-audio': { accept: videoAccept, fields: [...clipFields, audioFormat], note: localVideo, run: ([file], opts, ctx) => extractAudio(file, opts, ctx) },
    'video-cut': { accept: videoAccept, fields: [...clipFields, videoFormat, { ...resolution, value: 'original' }, sound], note: localVideo, run: ([file], opts, ctx) => encodeVideo(file, opts, ctx) },
    'video-compress': { accept: videoAccept, fields: [resolution, bitrate, sound, videoFormat], note: localVideo + ' Le poids final dépend de la vidéo et de l’encodeur.', run: ([file], opts, ctx) => encodeVideo(file, opts, ctx) },
    'video-still': { accept: videoAccept, fields: [
      { name: 'at', label: 'Instant (secondes)', type: 'number', min: 0, step: 0.01, value: '0' },
      { name: 'format', label: 'Format de l’image', type: 'select', value: 'png', options: [['png', 'PNG'], ['jpeg', 'JPEG']] }
    ], note: 'Jusqu’à 150 Mio. La vidéo doit être lisible dans ton navigateur.', run: ([file], opts, ctx) => videoStill(file, opts, ctx) }
  });
})();