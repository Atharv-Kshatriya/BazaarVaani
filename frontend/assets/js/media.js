// Voice notes, photos and speech for the retailer phone simulator.

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// Record a voice note (webm/opus in Chrome/Android, mp4 in Safari); toWav16k converts it before upload.
export async function startRecording({ onLiveText } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't record audio. Try Chrome on Android or desktop.");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(250);
  // Browser speech recognition only powers the offline preview; live mode uses a Bedrock speech model.
  let recog = null, transcript = "";
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (onLiveText && SR) {
    try {
      recog = new SR(); recog.lang = "hi-IN"; recog.interimResults = true; recog.continuous = true;
      recog.onresult = (e) => { transcript = [...e.results].map((r) => r[0].transcript).join(" "); onLiveText(transcript); };
      recog.start();
    } catch { recog = null; }
  }
  const started = Date.now();
  return {
    started,
    stop: () => new Promise((resolve) => {
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        try { recog?.stop(); } catch { /* ignore */ }
        resolve({ blob: new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }), mime: rec.mimeType || type || "audio/webm", seconds: (Date.now() - started) / 1000, transcript });
      };
      rec.stop();
    }),
    cancel: () => { try { rec.stop(); recog?.stop(); } catch { /* ignore */ } stream.getTracks().forEach((t) => t.stop()); },
  };
}

// Re-encode a recording as 16 kHz mono 16-bit WAV, the format speech models accept most widely.
export async function toWav16k(blob, rate = 16000) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx || !window.OfflineAudioContext) return null;
  const ctx = new Ctx();
  let decoded;
  try {
    const buf = await blob.arrayBuffer();
    decoded = await new Promise((res, rej) => ctx.decodeAudioData(buf, res, rej));
  } finally { try { ctx.close(); } catch { /* ignore */ } }
  const frames = Math.max(1, Math.ceil(decoded.duration * rate));
  const off = new OfflineAudioContext(1, frames, rate);
  const src = off.createBufferSource();
  src.buffer = decoded; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const tag = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  tag(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(44 + i * 2, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

// Shrink photos before upload (keeps requests small on 4G).
export function compressImage(file, maxSide = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", quality);
      URL.revokeObjectURL(img.src);
      resolve({ base64: url.split(",")[1], mime: "image/jpeg", url });
    };
    img.onerror = () => reject(new Error("That file isn't a photo we can read."));
    img.src = URL.createObjectURL(file);
  });
}

// Draws a handwritten order slip so the sample goes through real OCR + vision on AWS.
export async function parchiImage(text) {
  try { await document.fonts.load('28px "Kalam"'); } catch { /* fallback font */ }
  const lines = text.split("\n");
  const W = 900, LH = 64, H = 120 + lines.length * LH;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#fffdf4"; g.fillRect(0, 0, W, H);
  g.strokeStyle = "#c9d4ee"; g.lineWidth = 2;
  for (let y = 100; y < H; y += LH) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  g.strokeStyle = "#e6a2a0"; g.beginPath(); g.moveTo(70, 0); g.lineTo(70, H); g.stroke();
  g.fillStyle = "#1f3a8f";
  g.font = '34px "Kalam", "Comic Sans MS", cursive';
  lines.forEach((l, i) => {
    g.save(); g.translate(92, 88 + i * LH); g.rotate((((i * 37) % 7) - 3) / 300);
    g.fillText(l, 0, 0); g.restore();
  });
  const url = c.toDataURL("image/jpeg", 0.9);
  return { base64: url.split(",")[1], mime: "image/jpeg", url };
}

// Speak a reply: Amazon Polly audio when available, otherwise the browser's voice.
export function speak(text, lang = "hi-IN") {
  if (!("speechSynthesis" in window)) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  const v = speechSynthesis.getVoices().find((x) => x.lang === lang) || speechSynthesis.getVoices().find((x) => x.lang.startsWith(lang.slice(0, 2)));
  if (v) u.voice = v;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return true;
}
