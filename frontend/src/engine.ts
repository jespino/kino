// Compiling, saving and playing the open script. React components read the
// results from the store; everything here runs outside React.
import { collectNarration, compile, extractEmojis, extractImages, findTheme, KinoError, themeTokens, type ImageAsset, type ThemeTokens, type Movie, type NarrationRequest, type ProjectVoice } from '../kino.ts';
import { createSourceSaver, saveFile, toast } from '@jespino/agentstudio';
import { exportHtml, exportHtmlZip, exportMp4, exportPdf, exportPng, exportSheet } from '../export.ts';
import type { PlayerData } from '../player/main.ts';
import { customWidgets } from '../widgets.ts';
import { Narration } from '../narration.ts';
import { preloadEmoji, studioEmoji } from '../emoji.ts';
import { inlineImages, preloadImages, studioImages } from '../images.ts';
import { api, errorText, isWails, type Status } from './api.ts';
import { useStore } from './store.ts';

export const narration = new Narration();
const st = useStore.getState;

// ---- compile ---------------------------------------------------------------

/** The project's voice settings (kino.json) and Kino's default provider. */
export function projectVoice(): ProjectVoice {
  const tts = st().project?.settings?.tts ?? {};
  return { settings: { ...tts.voice, provider: tts.provider }, defaultProvider: st().settings?.settings.tts.provider };
}

/**
 * The theme the selector picks over the script's ('' = the script's own);
 * a user theme that went away falls back to the script's.
 */
function themeOptions() {
  const { theme, userThemes } = st();
  return { theme: theme && findTheme(theme, userThemes) ? theme : undefined, themes: userThemes };
}

/**
 * The user themes an exported page needs: the selected one, those the script
 * names, and their bases (the rest stay out of a file meant to be shared).
 */
function usedThemes(source: string, theme: string | undefined, all: Record<string, ThemeTokens>): Record<string, ThemeTokens> {
  const out: Record<string, ThemeTokens> = {};
  const add = (name: string | undefined) => {
    if (!name || out[name] || !all[name]) return;
    out[name] = all[name];
    add(all[name].base);
  };
  add(theme);
  for (const name of Object.keys(all)) if (new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(source)) add(name);
  return out;
}

let themesSeen = '';

/**
 * (Re)read the user themes (<config dir>/kino/themes); true when they changed.
 * A theme that doesn't parse is reported once and left out.
 */
export async function loadUserThemes(): Promise<boolean> {
  let view;
  try {
    view = await api.themes();
  } catch {
    return false;
  }
  const userThemes: Record<string, ThemeTokens> = {};
  const broken: string[] = [];
  for (const t of view.themes) {
    try {
      userThemes[t.name] = themeTokens(t.source);
    } catch (e) {
      broken.push(`${t.name} (${t.path}): ${errorText(e)}`);
    }
  }
  const seen = JSON.stringify([userThemes, broken]);
  if (seen === themesSeen) return false;
  themesSeen = seen;
  for (const b of broken) toast(`Theme ${b}`);
  useStore.setState({ userThemes });
  return true;
}

let statusTimer = 0;

/** `kino export` drives the engine without the studio: no .kino/status.json, no contact sheet. */
let headless = false;
export function setHeadless() {
  headless = true;
}

// ---- keeping the playhead on its step across recompiles ---------------------

/** Where the playhead is, by step rather than by absolute time (edits shift every later step). */
interface Anchor {
  index: number;
  name: string;
  /** ms into the step */
  offset: number;
}

/** the anchor of the last placement, and the time it put the playhead at */
let anchor: Anchor | null = null;
let anchoredTime = -1;

function anchorOf(movie: Movie, time: number): Anchor | null {
  const index = currentChapter(movie, time);
  const c = movie.chapters[index];
  return c ? { index, name: c.name, offset: Math.max(0, time - c.time) } : null;
}

/** The time of the anchored spot in a (re)compiled movie: the same step if it's still there, else the same position in the list. */
function placeAnchor(movie: Movie, a: Anchor): number {
  const chapters = movie.chapters;
  if (!chapters.length) return 0;
  let i = chapters[a.index]?.name === a.name ? a.index : -1;
  if (i < 0) {
    // renamed or moved: the nearest step with that name, if any
    let best = Infinity;
    chapters.forEach((c, k) => {
      if (c.name === a.name && Math.abs(k - a.index) < best) {
        best = Math.abs(k - a.index);
        i = k;
      }
    });
  }
  if (i < 0) i = Math.min(a.index, chapters.length - 1);
  const start = chapters[i].time;
  const end = chapters[i + 1]?.time ?? movie.duration;
  return Math.max(0, Math.min(start + a.offset, end, movie.duration));
}

/** Where the playhead goes in a freshly compiled movie. */
function keepPosition(prev: Movie | null, next: Movie, time: number): number {
  // the playhead hasn't moved since the last recompile: keep aiming at the same spot, even if
  // an intermediate compile (a half-written file, a half-typed edit) couldn't show it
  if (!(anchor && time === anchoredTime)) anchor = prev ? anchorOf(prev, time) : null;
  const t = anchor ? placeAnchor(next, anchor) : Math.min(time, next.duration);
  anchoredTime = t;
  return t;
}

/** Compile the current source; on errors the last good movie keeps playing. */
export function rebuild() {
  const { source } = st();
  let reqs: NarrationRequest[] = [];
  try {
    reqs = collectNarration(source, projectVoice());
  } catch {
    /* reported by compile below */
  }
  // learn which clips are cached, so timings use real durations
  narration.check(reqs).then((learned) => learned && rebuild());
  preloadEmoji(source).then((arrived) => arrived && rebuild());
  preloadImages(source).then((arrived) => arrived && rebuild());
  try {
    const movie = compile(source, { ...themeOptions(), voice: projectVoice(), widgets: customWidgets, narration: narration.lookup, emoji: studioEmoji, images: studioImages });
    useStore.setState((s) => ({ movie, error: null, time: keepPosition(s.movie, movie, s.time) }));
    if (st().playing) resync();
  } catch (e) {
    if (!(e instanceof KinoError)) console.error(e);
    const message = errorText(e).replace(/^\d+:\d+: /, '');
    useStore.setState({ error: e instanceof KinoError && e.pos ? { message, line: e.pos.line, col: e.pos.col } : { message } });
  }
  if (headless) return;
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => reportStatus(source), 300);
}

/** .kino/status.json, for the agent in the terminal panel */
function reportStatus(source: string) {
  const { project, movie, error } = st();
  if (!project || st().source !== source) return;
  const status: Status = error
    ? { ok: false, error: { line: error.line ?? 0, col: error.col ?? 0, message: error.message }, duration: 0 }
    : {
        ok: true,
        duration: movie?.duration ?? 0,
        steps: movie?.timeline.steps.map(({ kind, name, start, end, line }) => ({ kind, name, start, end, line })),
        narration: movie ? { clips: new Set(movie.narration.map((c) => c.request.id)).size, missing: new Set(movie.narration.filter((c) => !c.ready).map((c) => c.request.id)).size } : undefined,
      };
  api
    .reportStatus(source, status)
    .then(() => {
      window.clearTimeout(sheetTimer);
      if (status.ok) sheetTimer = window.setTimeout(() => reportSheet(source), 1000);
    })
    .catch(() => {});
}

let sheetTimer = 0;

/** .kino/sheet.png, every page in one picture, so the agent can look at its work (only while an agent runs) */
async function reportSheet(source: string) {
  const movie = st().movie;
  const stale = () => st().source !== source || st().movie !== movie;
  if (!movie || stale()) return;
  try {
    if (!(await api.terminals())?.some((t) => t.running)) return;
    const png = await exportSheet(movie, stale);
    if (!png || stale()) return;
    const bytes = new Uint8Array(await png.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    await api.reportSheet(source, btoa(bin));
  } catch (e) {
    console.warn('contact sheet:', e);
  }
}

const saver = createSourceSaver();
let rebuildTimer = 0;

/** The editor changed the script: recompile soon, save to disk a bit later. */
export function editSource(text: string) {
  st().setSource(text);
  window.clearTimeout(rebuildTimer);
  rebuildTimer = window.setTimeout(rebuild, 200);
  saver.schedule(text);
}

/** The script was replaced from outside the editor (disk change, another project). */
export function replaceSource(text: string) {
  saver.cancel();
  st().setSource(text, true);
  rebuild();
}

// ---- playback --------------------------------------------------------------

// playback clock: timeline time `baseTime` at audio-context time `baseCtx`
let baseTime = 0;
let baseCtx = 0;

/** bumped by every play/stop, so a stop while narration is still being prepared cancels that play */
let playRequest = 0;

export async function play(on = !st().playing) {
  const s = st();
  if (!on) {
    playRequest++;
    narration.stop();
    useStore.setState({ playing: false });
    return;
  }
  if (!s.movie || s.preparing) return;
  const request = ++playRequest;
  narration.audio().resume(); // inside the user gesture
  useStore.setState({ preparing: true });
  try {
    await prepareAudio();
  } finally {
    useStore.setState({ preparing: false });
  }
  const movie = st().movie;
  if (!movie || request !== playRequest) return;
  if (st().time >= movie.duration) useStore.setState({ time: 0 });
  useStore.setState({ playing: true });
  resync();
  requestAnimationFrame(tick);
}

/** restart the clock and the audio at the current time (after seek, speed change, recompile) */
export function resync() {
  const { movie, time, speed } = st();
  if (!movie) return;
  baseTime = time;
  baseCtx = narration.audio().currentTime;
  narration.start(movie, time, speed);
}

function tick() {
  const { playing, movie, speed } = st();
  if (!playing || !movie) return;
  let time = baseTime + (narration.audio().currentTime - baseCtx) * 1000 * speed;
  if (time >= movie.duration) {
    time = movie.duration;
    useStore.setState({ time });
    play(false);
    return;
  }
  useStore.setState({ time });
  requestAnimationFrame(tick);
}

export function seek(t: number) {
  const movie = st().movie;
  anchor = null; // the user picked a spot: anchor the next recompile there
  useStore.setState({ time: Math.max(0, Math.min(t, movie?.duration ?? 0)) });
  if (st().playing) resync();
}

export function currentChapter(movie: Movie, time: number): number {
  let idx = 0;
  movie.chapters.forEach((c, i) => {
    if (c.time <= time + 1) idx = i;
  });
  return idx;
}

/** previous/next step ("previous" goes to the start of the current step if we're past it); stops playback */
export function jump(dir: 1 | -1) {
  const { movie, time } = st();
  if (!movie) return;
  play(false);
  const idx = currentChapter(movie, time);
  const chapters = movie.chapters;
  const target = dir < 0 ? (time - chapters[idx].time > 300 ? idx : idx - 1) : idx + 1;
  if (target < 0) return seek(0);
  if (target >= chapters.length) return seek(movie.duration);
  seek(chapters[target].time);
}

/** Generate missing narration (with progress), recompile with real durations, decode audio. */
async function prepareAudio(): Promise<boolean> {
  const movie = st().movie;
  if (!movie) return false;
  const missing = [...new Map(movie.narration.filter((c) => !c.ready).map((c) => [c.request.id, c.request])).values()];
  if (missing.length) {
    try {
      await narration.generate(missing, (i, n, r) => {
        st().setProgress(`Generating narration ${i + 1}/${n}: “${r.text.slice(0, 60)}${r.text.length > 60 ? '…' : ''}”`);
      });
      st().setProgress(null);
    } catch (e) {
      st().setProgress(`Narration unavailable: ${errorText(e)}`);
      return false;
    } finally {
      rebuild();
    }
  }
  await narration.load(st().movie!);
  return true;
}

// ---- export ----------------------------------------------------------------

/** The movie with pictures embedded as data: URIs (the preview uses blob: URLs, which exported files can't load). */
function selfContained(): Movie {
  return compile(st().source, { ...themeOptions(), voice: projectVoice(), widgets: customWidgets, narration: narration.lookup, emoji: studioEmoji, images: inlineImages });
}


export const baseName = () => (st().project?.path.split(/[\\/]/).pop() ?? 'kino').replace(/\.kino$/, '');

/** An export, ready to save: the file and its suggested name. */
export interface Built {
  blob: Blob;
  name: string;
  /** what to tell the user besides "exported" (a video that lost its narration) */
  note?: string;
}

type Progress = (message: string) => void;

/** The frame at `time` (ms) as an SVG. */
export function buildFrame(time = st().time): Built {
  return { blob: new Blob([selfContained().svgAt(time)], { type: 'image/svg+xml' }), name: `${baseName()}-${(time / 1000).toFixed(1)}s.svg` };
}

/** The frame at `time` (ms) as a PNG, `scale`× the video size. */
export async function buildFramePng(time: number, scale = 1): Promise<Built> {
  return { blob: await exportPng(selfContained(), time, scale), name: `${baseName()}-${(time / 1000).toFixed(1)}s.png` };
}

/** The slides as a PDF: a page per step and sub-step. */
export async function buildSlides(progress: Progress, scale = st().settings?.settings.export.pdfScale || 2): Promise<Built> {
  const blob = await exportPdf(selfContained(), baseName(), (done, total) => progress(done < total ? `Rendering page ${done + 1}/${total}…` : 'Saving…'), scale);
  return { blob, name: `${baseName()}.pdf` };
}

/** The whole video as an MP4, with the narration unless `voice` is false or it can't be made. */
export async function buildVideo(progress: Progress, { voice = true, bitrate = st().settings?.settings.export.videoBitrate || 8 } = {}): Promise<Built> {
  const withVoice = voice && (await prepareAudio());
  const movie = st().movie!;
  progress('Mixing narration…');
  const audio = withVoice ? await narration.mix(movie) : null;
  const blob = await exportMp4(selfContained(), (done, total) => progress(`Rendering frame ${done}/${total}…`), audio, bitrate * 1_000_000);
  const note = voice && !withVoice && movie.narration.length ? 'without narration (TTS unavailable)' : undefined;
  return { blob, name: `${baseName()}.mp4`, note };
}

/** What a presentation page needs besides the player: the script, its themes, emoji and pictures. */
function pageData(): PlayerData {
  const movie = st().movie!;
  const { source } = st();
  const emoji: Record<string, string> = {};
  for (const e of extractEmojis(source)) {
    const svg = studioEmoji(e);
    if (svg) emoji[e] = svg;
  }
  const images: Record<string, ImageAsset> = {};
  for (const src of extractImages(source)) {
    const img = inlineImages(src);
    if (img) images[src] = img;
  }
  const durations = Object.fromEntries(movie.narration.filter((c) => c.ready).map((c) => [c.request.id, c.duration]));
  return { title: st().project?.name || baseName(), source, theme: themeOptions().theme, themes: usedThemes(source, themeOptions().theme, st().userThemes), voice: projectVoice(), narration: durations, emoji, images };
}

/** The slides as one self-contained HTML page (player, fonts, pictures and emoji inline). */
export async function buildPage(): Promise<Built> {
  return { blob: await exportHtml(selfContained(), pageData()), name: `${baseName()}.html` };
}

/** The slides as a zipped folder: index.html with the player, deck, fonts and pictures in their own files. */
export async function buildPageZip(): Promise<Built> {
  return { blob: await exportHtmlZip(selfContained(), pageData(), baseName()), name: `${baseName()}.zip` };
}

/** Runs an export from the Export menu: progress in the status bar, then the save dialog. */
async function exportWith(what: string, build: (progress: Progress) => Promise<Built>) {
  if (!st().movie) return;
  play(false);
  try {
    const out = await build((m) => st().setProgress(m));
    st().setProgress('Saving…');
    const saved = await saveFile(out.blob, out.name);
    st().setProgress(null);
    if (saved) toast(`${what} exported${out.note ? ` ${out.note}` : ''}.`);
  } catch (e) {
    st().setProgress(null);
    toast(`${what} export failed: ${errorText(e)}`);
  }
}

export async function exportFrame() {
  if (!st().movie) return;
  try {
    const out = buildFrame();
    await saveFile(out.blob, out.name);
  } catch (e) {
    toast(`Could not save the frame: ${errorText(e)}`);
  }
}

export const exportSlides = () => exportWith('PDF', buildSlides);
export const exportVideo = () => exportWith('Video', (progress) => buildVideo(progress));
export const exportPage = () => exportWith('HTML', () => buildPage());
export const exportPageZip = () => exportWith('HTML zip', () => buildPageZip());
