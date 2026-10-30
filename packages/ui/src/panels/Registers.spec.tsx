import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ClientContext, PlatformContext } from '../app/context.ts';
import { SimulatorClient } from '../core/SimulatorClient.ts';
import type { Platform } from '../platform/types.ts';
import { useUi } from '../stores/ui.ts';
import { RegistersPanel } from './Registers.tsx';

function fakeClient(): SimulatorClient {
  const worker = { postMessage() {}, terminate() {}, onmessage: null } as unknown as Worker;
  const client = new SimulatorClient(worker);
  client.x[10] = 42;
  client.x[11] = -1;
  client.pc = 0x10004;
  client.status = 'paused';
  client.changedX.add(10);
  client.fw[0] = 0x3f800000;
  client.fw[1] = 0xffffffff;
  return client;
}

const platform = { app: { openExternal() {} } } as unknown as Platform;

function renderPanel(client: SimulatorClient) {
  return render(
    <PlatformContext.Provider value={platform}>
      <ClientContext.Provider value={client}>
        <TooltipProvider>
          <RegistersPanel />
        </TooltipProvider>
      </ClientContext.Provider>
    </PlatformContext.Provider>,
  );
}

describe('RegistersPanel', () => {
  beforeAll(() => {
    if (typeof ResizeObserver === 'undefined') {
      class RO {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      (globalThis as { ResizeObserver?: unknown }).ResizeObserver = RO;
    }
  });
  afterEach(() => {
    cleanup();
    useUi.getState().set({ intDisplay: 'hex', floatDisplay: 'float' });
  });

  it('renders integer registers in hex and flags changed cells', () => {
    renderPanel(fakeClient());
    expect(screen.getByText('a0')).toBeInTheDocument();
    const a0 = screen.getByText('0x0000002a');
    expect(a0).toHaveAttribute('data-changed', 'true');
    expect(screen.getByText('0xffffffff')).toBeInTheDocument();
    expect(screen.getByText('0x00010004')).toBeInTheDocument();
  });

  it('switches to decimal display', () => {
    renderPanel(fakeClient());
    fireEvent.click(screen.getByRole('radio', { name: 'dec' }));
    expect(useUi.getState().intDisplay).toBe('dec');
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('-1')).toBeInTheDocument();
  });

  it('shows NaN-boxed singles in the float view', () => {
    renderPanel(fakeClient());
    fireEvent.click(screen.getByRole('radio', { name: 'f' }));
    expect(screen.getByText('ft0')).toBeInTheDocument();
    expect(screen.getByText('1.0')).toBeInTheDocument();
  });

  it('opens an inline editor on double-click', () => {
    renderPanel(fakeClient());
    fireEvent.doubleClick(screen.getByText('0x0000002a'));
    const input = screen.getByDisplayValue('0x0000002a');
    expect(input).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByDisplayValue('0x0000002a')).not.toBeInTheDocument();
  });
});
