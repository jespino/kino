// `kino export`: the same page, in a hidden window, runs one export and
// reports back. The Go side (export.go) opened the project, answers the save
// dialog with the output path, and prints what we post:
//
//	POST /__kino/cli/progress   text: a progress line
//	POST /__kino/cli/done       {ok, path?, note?, error?}
//
// The query string holds the job: format (pdf, html, zip, mp4, svg, png), theme,
// at (ms, svg/png), scale (pdf/png), bitrate (Mbit/s, mp4), voice=0 (mp4
// without narration).
import { collectNarration, findTheme, themeNames, KinoError } from '../kino.ts';
import { saveFile } from '@jespino/agentstudio';
import { loadFonts } from '../fonts.ts';
import { preloadEmoji } from '../emoji.ts';
import { preloadImages } from '../images.ts';
import { api, errorText } from './api.ts';
import { buildFrame, buildFramePng, buildPage, buildPageZip, buildSlides, buildVideo, loadUserThemes, narration, projectVoice, rebuild, setHeadless, type Built } from './engine.ts';
import { useStore } from './store.ts';

const st = useStore.getState;

function post(path: string, body: string) {
  return fetch(`/__kino/cli/${path}`, { method: 'POST', body }).catch(() => {});
}

let lastProgress = '';
let lastSent = 0;
function progress(message: string) {
  // one line per message, at most a few a second (video frames)
  const now = Date.now();
  if (message === lastProgress || (now - lastSent < 250 && !message.startsWith('Generating'))) return;
  lastProgress = message;
  lastSent = now;
  post('progress', message);
}

const number = (q: URLSearchParams, name: string): number | undefined => {
  const v = q.get(name);
  if (v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`--${name}: not a number: ${v}`);
  return n;
};

async function run(q: URLSearchParams): Promise<{ path: string; note?: string }> {
  setHeadless();
  const [project, settings] = await Promise.all([api.currentProject(), api.settings().catch(() => null), loadUserThemes()]);
  if (!project) throw new Error('no project is open');
  await loadFonts();
  // the studio's theme selector is kept in localStorage, which this window shares: only --theme counts
  const theme = q.get('theme') ?? '';
  if (theme && !findTheme(theme, st().userThemes)) {
    throw new Error(`unknown theme "${theme}" (known: ${themeNames(st().userThemes).join(', ')})`);
  }
  useStore.setState({ settings, theme });
  st().setProject(project);

  // everything the compile needs before the first one: cached narration, emoji, pictures
  const { source } = st();
  let reqs: ReturnType<typeof collectNarration> = [];
  try {
    reqs = collectNarration(source, projectVoice());
  } catch {
    /* reported by the compile */
  }
  await Promise.all([narration.check(reqs), preloadEmoji(source), preloadImages(source)]);
  rebuild();
  const { error, movie } = st();
  if (error || !movie) throw new Error(error ? `${project.path}${error.line ? `:${error.line}:${error.col ?? 1}` : ''}: ${error.message}` : 'nothing to export');

  // narration generation reports through the store
  const off = useStore.subscribe((s, prev) => s.progress && s.progress !== prev.progress && progress(s.progress));
  try {
    const at = number(q, 'at') ?? 0;
    if (at > movie.duration) throw new Error(`--at is past the end (the deck is ${(movie.duration / 1000).toFixed(1)}s long)`);
    const scale = number(q, 'scale');
    let out: Built;
    switch (q.get('format')) {
      case 'pdf':
        out = await buildSlides(progress, scale);
        break;
      case 'html':
        out = await buildPage();
        break;
      case 'zip':
        out = await buildPageZip();
        break;
      case 'mp4':
        out = await buildVideo(progress, { voice: q.get('voice') !== '0', bitrate: number(q, 'bitrate') });
        break;
      case 'svg':
        out = buildFrame(at);
        break;
      case 'png':
        out = await buildFramePng(at, scale);
        break;
      default:
        throw new Error(`unknown format ${q.get('format')}`);
    }
    progress('Saving…');
    const path = await saveFile(out.blob, out.name);
    if (!path) throw new Error('the file was not saved');
    return { path, note: out.note };
  } finally {
    off();
  }
}

/** Runs the export the query string describes and reports the outcome. */
export function headlessExport() {
  const fail = (e: unknown) => post('done', JSON.stringify({ ok: false, error: e instanceof KinoError || e instanceof Error ? errorText(e) : String(e) }));
  window.addEventListener('error', (ev) => fail(ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => fail(ev.reason));
  run(new URLSearchParams(location.search)).then((r) => post('done', JSON.stringify({ ok: true, ...r })), fail);
}
