import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { useConsole } from '../stores/console.ts';
import { useUi } from '../stores/ui.ts';
import { useWorkspace } from '../stores/workspace.ts';
import { fakePlatform } from '../test-utils.ts';
import { App } from './App.tsx';

const FIB = `.globl __start
.data
msg: .asciz "n="
.text
__start:
  li a7, 4
  la a0, msg
  ecall
  li a7, 5
  ecall
  mv t3, a0
  li t0, 0
  li t1, 1
loop:
  beqz t3, done
  add t2, t1, t0
  mv t0, t1
  mv t1, t2
  addi t3, t3, -1
  j loop
done:
  li a7, 1
  mv a0, t0
  ecall
  li a7, 10
  ecall
`;

// jsdom lacks these; the virtualized tables and CodeMirror need them.
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, value: 600 });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 800 });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.scrollTo ??= () => {};
  // CodeMirror measures text with ranges; jsdom has no layout.
  const rects = () =>
    ({
      length: 0,
      item: () => null,
      [Symbol.iterator]: [][Symbol.iterator],
    }) as unknown as DOMRectList;
  Range.prototype.getClientRects ??= rects;
  Range.prototype.getBoundingClientRect ??= () =>
    ({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      toJSON: () => ({}),
    }) as DOMRect;
});

afterEach(() => {
  cleanup();
  useWorkspace.setState({ tabs: [], activeTab: null, problems: [], folder: null, tree: [] });
  useConsole.getState().clear();
});

describe('App end to end (real core through an in-process worker)', () => {
  test('assembles, runs with input and prints the result', async () => {
    const platform = fakePlatform();
    render(<App platform={platform} />);
    await screen.findByRole('button', { name: 'Assemble' });

    // Create a buffer with the program and assemble it via the toolbar.
    act(() => {
      const tab = useWorkspace.getState().newFile();
      useWorkspace.getState().setText(tab.id, FIB);
    });
    (await screen.findByRole('button', { name: 'Assemble' })).click();
    await waitFor(() => expect(useUi.getState().view).toBe('simulator'));
    expect(useWorkspace.getState().problems).toEqual([]);

    // Run: the program prints the prompt and waits for input.
    (await screen.findByRole('button', { name: 'Run' })).click();
    await waitFor(() => expect(useConsole.getState().inputMode).toBe('line'), { timeout: 5000 });
    expect(useConsole.getState().partial).toBe('n=');

    // Provide the input through the console input box.
    const input = await screen.findByPlaceholderText(/press Enter/i);
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    await waitFor(
      () => {
        const text =
          useConsole
            .getState()
            .lines.map((l) => l.text)
            .join('\n') + useConsole.getState().partial;
        expect(text).toContain('55');
        expect(text).toContain('exit(0)');
      },
      { timeout: 5000 },
    );
    // Status reflects the halt.
    await waitFor(() => expect(screen.getByTestId('status').textContent).toContain('exited'));
  });

  test('reports assembler errors in the Problems panel', async () => {
    const platform = fakePlatform();
    render(<App platform={platform} />);
    await screen.findByRole('button', { name: 'Assemble' });
    act(() => {
      const tab = useWorkspace.getState().newFile();
      useWorkspace.getState().setText(tab.id, '.globl __start\n__start:\n  addi a0, a1, 5000\n');
    });
    (await screen.findByRole('button', { name: 'Assemble' })).click();
    await waitFor(() => expect(useWorkspace.getState().problems.length).toBe(1));
    expect(useWorkspace.getState().problems[0]!.diagnostic.message).toContain('out of range');
    expect(useUi.getState().bottomTab).toBe('problems');
  });
});
