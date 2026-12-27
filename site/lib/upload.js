// Sending a picture, sound or video to the server.
export const ACCEPT = { image: 'image/png,image/jpeg,image/gif,image/webp,image/avif', audio: 'audio/*,.mp3,.wav,.ogg,.m4a,.flac', video: 'video/mp4,video/webm' };
const MAX_MB = 50;

/** Resolves to { kind, file }, or to null when stopped through `signal`. `progress` gets a percentage. */
export function upload(file, { progress = () => {}, signal } = {}) {
  return new Promise((done, fail) => {
    if (file.size > MAX_MB * 1e6) throw new Error(`That file is too big. The most is ${MAX_MB} MB.`);
    const request = new XMLHttpRequest(); // fetch can't tell how far an upload is
    request.open('POST', '/api/media');
    request.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
    request.onload = () => {
      let result = {};
      try { result = JSON.parse(request.responseText); } catch { /* shown below */ }
      if (request.status === 201) done({ kind: result.kind, file: result.file }); else fail(new Error(result.error ?? 'The upload didn’t work.'));
    };
    request.onerror = () => fail(new Error('The upload didn’t work. Check your connection.'));
    request.onabort = () => done(null);
    signal?.addEventListener('abort', () => request.abort());
    request.send(file);
  });
}
