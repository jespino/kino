// Node-only: the user themes in <config dir>/kino/themes, one folder each
// (the studio's Go backend, internal/app/themes.go, reads the same folders):
//
//   <config dir>/kino/themes/<name>/theme.kino   a `video { theme: { ... } }` block
//
// A folder without a theme.kino uses its only .kino file, so a theme repo can
// be cloned straight in (git clone …/kino-victoria-theme ~/.config/kino/themes/victoria).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { themeTokens } from '../core/movie.ts';
import type { ThemeTokens } from '../core/theme.ts';
import { userConfigDir } from './settings.ts';

export const themesDir = () => join(userConfigDir(), 'kino', 'themes');

/** The theme script in a theme folder, or undefined. */
export function themeScript(dir: string): string | undefined {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.kino') && !f.startsWith('.'));
  } catch {
    return undefined;
  }
  if (files.includes('theme.kino')) return join(dir, 'theme.kino');
  return files.length === 1 ? join(dir, files[0]) : undefined;
}

/** The user themes by name; a broken one is reported through `warn` and skipped. */
export function loadUserThemes(dir = themesDir(), warn: (msg: string) => void = console.warn): Record<string, ThemeTokens> {
  const out: Record<string, ThemeTokens> = {};
  let ents;
  try {
    ents = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    if (e.name.startsWith('.') || !(e.isDirectory() || e.isSymbolicLink())) continue;
    const script = themeScript(join(dir, e.name));
    if (!script) continue;
    try {
      out[e.name] = themeTokens(readFileSync(script, 'utf8'));
    } catch (err) {
      warn(`theme '${e.name}' (${script}): ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}
