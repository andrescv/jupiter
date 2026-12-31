import type { DirId, Entry, FileId } from '../platform/types.ts';

/** Whether `name` ends in one of `extensions` (".s" style). Case-insensitive, so ".S" matches. */
export function isSourceFile(name: string, extensions: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return extensions.some((ext) => lower.endsWith(ext));
}

/** Parse user input such as "s, .ASM *.inc" into [".s", ".asm", ".inc"]. */
export function parseExtensions(input: string): string[] {
  const exts = input
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((e) => e.replace(/^[*.]+/, ''))
    .filter((e) => e !== '')
    .map((e) => `.${e}`);
  return [...new Set(exts)];
}

/** Drop files that are not sources. Folders always stay, even when nothing in them is shown. */
export function filterTree(entries: readonly Entry[], extensions: readonly string[]): Entry[] {
  const out: Entry[] = [];
  for (const e of entries) {
    if (e.kind === 'dir') out.push({ ...e, children: filterTree(e.children ?? [], extensions) });
    else if (isSourceFile(e.name, extensions)) out.push(e);
  }
  return out;
}

/** Every file at or below `entry`. */
export function filesIn(entry: Entry): Entry[] {
  return entry.kind === 'dir' ? (entry.children ?? []).flatMap(filesIn) : [entry];
}

export function findEntry(entries: readonly Entry[], id: FileId | DirId): Entry | undefined {
  for (const e of entries) {
    const found = e.id === id ? e : findEntry(e.children ?? [], id);
    if (found !== undefined) return found;
  }
  return undefined;
}
