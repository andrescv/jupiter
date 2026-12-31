import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { parseExtensions } from '@/lib/source-files';
import { DEFAULT_SETTINGS, type Settings, type UpdaterStatus } from '../platform/types.ts';
import { useSettings } from '../stores/settings.ts';
import { useUi } from '../stores/ui.ts';
import { usePlatform } from './context.ts';

type Section = 'general' | 'assembler' | 'simulator' | 'cache' | 'editor' | 'console';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'assembler', label: 'Assembler' },
  { id: 'simulator', label: 'Simulator' },
  { id: 'cache', label: 'Cache' },
  { id: 'editor', label: 'Editor' },
  { id: 'console', label: 'Console' },
];

const POWERS_OF_TWO = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];

export function SettingsDialog() {
  const open = useUi((s) => s.settingsOpen);
  const set = useUi((s) => s.set);
  const [section, setSection] = useState<Section>('general');
  return (
    <Dialog open={open} onOpenChange={(o) => set({ settingsOpen: o })}>
      <DialogContent className="flex h-[560px] max-h-[calc(100vh-2rem)] flex-col gap-0 p-0 text-sm sm:max-w-3xl">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Simulator and editor preferences.</DialogDescription>
        </DialogHeader>
        <Tabs
          orientation="vertical"
          value={section}
          onValueChange={(v) => setSection(v as Section)}
          className="min-h-0 flex-1 gap-0"
        >
          <TabsList variant="line" className="w-40 shrink-0 items-stretch border-r p-2">
            {SECTIONS.map((s) => (
              <TabsTrigger key={s.id} value={s.id} className="justify-start">
                {s.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
            <TabsContent value="general">
              <GeneralSection />
            </TabsContent>
            <TabsContent value="assembler">
              <AssemblerSection />
            </TabsContent>
            <TabsContent value="simulator">
              <SimulatorSection />
            </TabsContent>
            <TabsContent value="cache">
              <CacheSection />
            </TabsContent>
            <TabsContent value="editor">
              <EditorSection />
            </TabsContent>
            <TabsContent value="console">
              <ConsoleSection />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- building blocks ---------- */

function SectionHeader({
  title,
  hint,
  onReset,
}: {
  title: string;
  hint?: string;
  onReset: () => void;
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h3 className="font-semibold text-base">{title}</h3>
        {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
      </div>
      <Button variant="outline" size="xs" onClick={onReset}>
        Restore defaults
      </Button>
    </div>
  );
}

function Row({
  label,
  description,
  htmlFor,
  children,
}: {
  label: string;
  description?: string | undefined;
  htmlFor?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-2.5">
      <div className="min-w-0">
        <Label htmlFor={htmlFor}>{label}</Label>
        {description && <p className="mt-1 text-muted-foreground text-xs">{description}</p>}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

function SwitchRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  description?: string | undefined;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Row label={label} description={description} htmlFor={id}>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </Row>
  );
}

function NumberRow({
  id,
  label,
  description,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  description?: string | undefined;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  // Keep a local string so the user can clear the field while typing.
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number.parseInt(text, 10);
    if (Number.isNaN(n)) {
      setText(String(value));
      return;
    }
    const clamped = Math.min(max, Math.max(min, n));
    setText(String(clamped));
    if (clamped !== value) onChange(clamped);
  };
  return (
    <Row label={label} description={description} htmlFor={id}>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className="h-8 w-24 text-right"
      />
    </Row>
  );
}

function SelectRow<T extends string>({
  id,
  label,
  description,
  value,
  options,
  onChange,
  className,
}: {
  id: string;
  label: string;
  description?: string | undefined;
  value: T;
  options: { value: T; label: string; description?: string | undefined }[];
  onChange: (v: T) => void;
  className?: string | undefined;
}) {
  return (
    <Row label={label} description={description} htmlFor={id}>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id} size="sm" className={className ?? 'w-36'}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              <span className="flex flex-col items-start">
                <span>{o.label}</span>
                {o.description && (
                  <span className="text-muted-foreground text-xs">{o.description}</span>
                )}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  );
}

function ExtensionsRow({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  // Keep the raw text while typing; parse it on blur or Enter.
  const joined = value.join(', ');
  const [text, setText] = useState(joined);
  useEffect(() => setText(joined), [joined]);
  const commit = () => {
    const parsed = parseExtensions(text);
    const next = parsed.length > 0 ? parsed : DEFAULT_SETTINGS.sourceExtensions;
    setText(next.join(', '));
    if (next.join(', ') !== joined) onChange(next);
  };
  return (
    <Row
      label="Source file extensions"
      description="Files shown in the explorer and assembled in Folder mode. Separate with commas."
      htmlFor="sourceExtensions"
    >
      <Input
        id="sourceExtensions"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className="h-8 w-36 font-mono"
        spellCheck={false}
      />
    </Row>
  );
}

const NEXT_ASSEMBLE = 'Changes apply on the next Assemble.';

function useSettingsEditor() {
  const settings = useSettings((s) => s.settings);
  const update = useSettings((s) => s.update);
  const reset = (keys: (keyof Settings)[]) => {
    const patch: Partial<Settings> = {};
    for (const k of keys) (patch as Record<string, unknown>)[k] = DEFAULT_SETTINGS[k];
    update(patch);
  };
  return { settings, update, reset };
}

/* ---------- sections ---------- */

function GeneralSection() {
  const { settings, update, reset } = useSettingsEditor();
  const platform = usePlatform();
  const updater = platform.updater;
  const [status, setStatus] = useState<UpdaterStatus | null>(null);
  useEffect(() => {
    if (!updater) return;
    return updater.onStatus(setStatus);
  }, [updater]);

  return (
    <div>
      <SectionHeader
        title="General"
        onReset={() => reset(['theme', 'sourceExtensions', 'checkUpdates'])}
      />
      <SelectRow
        id="theme"
        label="Theme"
        description="Follow the operating system or force light/dark."
        value={settings.theme}
        options={[
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
        onChange={(theme) => update({ theme })}
      />
      <ExtensionsRow
        value={settings.sourceExtensions}
        onChange={(sourceExtensions) => update({ sourceExtensions })}
      />
      {updater && (
        <>
          <SwitchRow
            id="checkUpdates"
            label="Check for updates on startup"
            description="Looks for a new release when Jupiter starts. Downloads are always manual."
            checked={settings.checkUpdates}
            onChange={(checkUpdates) => update({ checkUpdates })}
          />
          <Row label="Updates" description={describeUpdater(status)}>
            <div className="flex items-center gap-2">
              {status?.state === 'available' && (
                <Button size="xs" onClick={() => void updater.download()}>
                  Download {status.version}
                </Button>
              )}
              {status?.state === 'downloaded' && (
                <Button size="xs" onClick={() => void updater.install()}>
                  Restart to install
                </Button>
              )}
              <Button
                size="xs"
                variant="outline"
                disabled={status?.state === 'checking' || status?.state === 'downloading'}
                onClick={() => void updater.check()}
              >
                Check now
              </Button>
            </div>
          </Row>
        </>
      )}
    </div>
  );
}

function describeUpdater(s: UpdaterStatus | null): string {
  if (!s || s.state === 'idle') return 'No check has run yet.';
  switch (s.state) {
    case 'checking':
      return 'Checking for updates…';
    case 'available':
      return `Version ${s.version ?? ''} is available.`;
    case 'downloading':
      return `Downloading… ${Math.round(s.percent ?? 0)}%`;
    case 'downloaded':
      return `Version ${s.version ?? ''} is ready to install.`;
    case 'none':
      return s.message ?? 'Jupiter is up to date.';
    case 'error':
      return `Update check failed: ${s.message ?? 'unknown error'}`;
  }
}

function AssemblerSection() {
  const { settings, update, reset } = useSettingsEditor();
  return (
    <div>
      <SectionHeader
        title="Assembler"
        hint={NEXT_ASSEMBLE}
        onReset={() =>
          reset(['startLabel', 'permitPseudos', 'strictWarnings', 'rvc', 'layout', 'assembleScope'])
        }
      />
      <Row
        label="Start label"
        description="Global label where execution begins."
        htmlFor="startLabel"
      >
        <Input
          id="startLabel"
          value={settings.startLabel}
          onChange={(e) => update({ startLabel: e.target.value })}
          onBlur={(e) => {
            if (e.target.value.trim() === '') update({ startLabel: DEFAULT_SETTINGS.startLabel });
          }}
          className="h-8 w-36 font-mono"
          spellCheck={false}
        />
      </Row>
      <SwitchRow
        id="permitPseudos"
        label="Permit pseudo-instructions"
        description="Off = bare machine mode: li, la, call, j… are errors."
        checked={settings.permitPseudos}
        onChange={(permitPseudos) => update({ permitPseudos })}
      />
      <SwitchRow
        id="strictWarnings"
        label="Strict mode"
        description="Lossy conversions and other warnings are reported as errors."
        checked={settings.strictWarnings}
        onChange={(strictWarnings) => update({ strictWarnings })}
      />
      <SwitchRow
        id="rvc"
        label="Compressed instructions (C extension)"
        description="Emit 16-bit encodings when an instruction has one."
        checked={settings.rvc}
        onChange={(rvc) => update({ rvc })}
      />
      <SelectRow
        id="layout"
        label="Memory layout"
        description="Where the data segment is placed."
        value={settings.layout}
        className="w-44"
        options={[
          {
            value: 'jupiter',
            label: 'Jupiter',
            description: 'Jupiter 3 compatible: data follows text',
          },
          { value: 'standard', label: 'Standard', description: 'data at 0x10000000' },
        ]}
        onChange={(layout) => update({ layout })}
      />
      <SelectRow
        id="assembleScope"
        label="Assemble"
        description="Which files are assembled and linked together."
        value={settings.assembleScope}
        className="w-44"
        options={[
          { value: 'selected', label: 'Current file', description: 'only the active editor tab' },
          { value: 'open', label: 'Open files', description: 'every open editor tab' },
          {
            value: 'directory',
            label: 'Folder',
            description: `every ${settings.sourceExtensions.join('/')} in the opened folder`,
          },
        ]}
        onChange={(assembleScope) => update({ assembleScope })}
      />
    </div>
  );
}

function SimulatorSection() {
  const { settings, update, reset } = useSettingsEditor();
  return (
    <div>
      <SectionHeader
        title="Simulator"
        hint={NEXT_ASSEMBLE}
        onReset={() =>
          reset(['historySize', 'selfModifying', 'trapMisaligned', 'ebreakBreakpoints'])
        }
      />
      <NumberRow
        id="historySize"
        label="Back-step history"
        description="Instructions that can be undone. 0 disables back-stepping and runs faster."
        value={settings.historySize}
        min={0}
        max={1_000_000}
        onChange={(historySize) => update({ historySize })}
      />
      <SwitchRow
        id="selfModifying"
        label="Allow self-modifying code"
        description="Lets programs write to the text segment."
        checked={settings.selfModifying}
        onChange={(selfModifying) => update({ selfModifying })}
      />
      <SwitchRow
        id="trapMisaligned"
        label="Trap misaligned accesses"
        description="Loads and stores to unaligned addresses raise an exception."
        checked={settings.trapMisaligned}
        onChange={(trapMisaligned) => update({ trapMisaligned })}
      />
      <SwitchRow
        id="ebreakBreakpoints"
        label="ebreak pauses execution"
        description="Treat ebreak as a breakpoint instead of an exception."
        checked={settings.ebreakBreakpoints}
        onChange={(ebreakBreakpoints) => update({ ebreakBreakpoints })}
      />
    </div>
  );
}

function CacheSection() {
  const { settings, update } = useSettingsEditor();
  const cache = settings.cache;
  const patch = (p: Partial<Settings['cache']>) => update({ cache: { ...cache, ...p } });
  const size = cache.blockSize * cache.numBlocks;
  const assocOptions = POWERS_OF_TWO.filter((n) => n <= cache.numBlocks);
  return (
    <div>
      <SectionHeader
        title="Cache"
        hint={NEXT_ASSEMBLE}
        onReset={() => update({ cache: { ...DEFAULT_SETTINGS.cache } })}
      />
      <SwitchRow
        id="cacheEnabled"
        label="Simulate a data cache"
        description="Counts hits and misses for every load and store."
        checked={cache.enabled}
        onChange={(enabled) => patch({ enabled })}
      />
      <SelectRow
        id="numBlocks"
        label="Number of blocks"
        value={String(cache.numBlocks)}
        className="w-28"
        options={POWERS_OF_TWO.map((n) => ({ value: String(n), label: String(n) }))}
        onChange={(v) => {
          const numBlocks = Number(v);
          patch({ numBlocks, associativity: Math.min(cache.associativity, numBlocks) });
        }}
      />
      <SelectRow
        id="blockSize"
        label="Block size"
        description="Bytes per block."
        value={String(cache.blockSize)}
        className="w-28"
        options={POWERS_OF_TWO.map((n) => ({ value: String(n), label: `${n} B` }))}
        onChange={(v) => patch({ blockSize: Number(v) })}
      />
      <SelectRow
        id="associativity"
        label="Associativity"
        description="1 = direct mapped, equal to the number of blocks = fully associative."
        value={String(cache.associativity)}
        className="w-28"
        options={assocOptions.map((n) => ({
          value: String(n),
          label: n === 1 ? '1 (direct)' : n === cache.numBlocks ? `${n} (full)` : String(n),
        }))}
        onChange={(v) => patch({ associativity: Number(v) })}
      />
      <SelectRow
        id="policy"
        label="Replacement policy"
        value={cache.policy}
        className="w-28"
        options={[
          { value: 'LRU', label: 'LRU' },
          { value: 'FIFO', label: 'FIFO' },
          { value: 'RAND', label: 'Random' },
        ]}
        onChange={(policy) => patch({ policy })}
      />
      <p className="mt-2 text-muted-foreground text-xs">
        Cache size: {formatBytes(size)} ({cache.numBlocks / cache.associativity} set
        {cache.numBlocks / cache.associativity === 1 ? '' : 's'} × {cache.associativity} way
        {cache.associativity === 1 ? '' : 's'} × {cache.blockSize} B)
      </p>
    </div>
  );
}

function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${n / (1024 * 1024)} MiB`;
  if (n >= 1024) return `${n / 1024} KiB`;
  return `${n} B`;
}

function EditorSection() {
  const { settings, update } = useSettingsEditor();
  const editor = settings.editor;
  const patch = (p: Partial<Settings['editor']>) => update({ editor: { ...editor, ...p } });
  return (
    <div>
      <SectionHeader
        title="Editor"
        onReset={() => update({ editor: { ...DEFAULT_SETTINGS.editor } })}
      />
      <SelectRow
        id="tabSize"
        label="Tab size"
        value={String(editor.tabSize)}
        className="w-24"
        options={[2, 4, 8].map((n) => ({ value: String(n), label: String(n) }))}
        onChange={(v) => patch({ tabSize: Number(v) })}
      />
      <NumberRow
        id="editorFontSize"
        label="Font size"
        description="10 to 24 px."
        value={editor.fontSize}
        min={10}
        max={24}
        onChange={(fontSize) => patch({ fontSize })}
      />
      <SwitchRow
        id="lineWrapping"
        label="Wrap long lines"
        checked={editor.lineWrapping}
        onChange={(lineWrapping) => patch({ lineWrapping })}
      />
    </div>
  );
}

function ConsoleSection() {
  const { settings, update } = useSettingsEditor();
  return (
    <div>
      <SectionHeader
        title="Console"
        onReset={() => update({ console: { ...DEFAULT_SETTINGS.console } })}
      />
      <NumberRow
        id="consoleFontSize"
        label="Font size"
        description="10 to 24 px."
        value={settings.console.fontSize}
        min={10}
        max={24}
        onChange={(fontSize) => update({ console: { ...settings.console, fontSize } })}
      />
    </div>
  );
}
