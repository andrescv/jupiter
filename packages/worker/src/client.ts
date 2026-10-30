/** Client-side proxy for the simulator worker. */
import type { Event, PortLike, RequestMap, ResultOf, WorkerMessage } from './protocol.ts';

type Listener<E extends Event['type']> = (e: Extract<Event, { type: E }>) => void;

export class SimClient {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private readonly listeners = new Map<string, Set<(e: Event) => void>>();

  constructor(private readonly port: PortLike) {
    port.onmessage = (e) => this.onMessage(e.data as WorkerMessage);
  }

  private onMessage(msg: WorkerMessage): void {
    if (msg.kind === 'event') {
      const set = this.listeners.get(msg.event.type);
      if (set) for (const l of set) l(msg.event);
      return;
    }
    const p = this.pending.get(msg.response.id);
    if (p === undefined) return;
    this.pending.delete(msg.response.id);
    if (msg.response.ok) p.resolve(msg.response.result);
    else p.reject(new SimClientError(msg.response.error.message));
  }

  /** Send a request, e.g. `client.request('assemble', { files })`. */
  request<T extends keyof RequestMap>(
    type: T,
    payload?: Omit<RequestMap[T], 'type'>,
  ): Promise<ResultOf<T>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.port.postMessage({ ...(payload ?? {}), type, id });
    });
  }

  on<E extends Event['type']>(type: E, cb: Listener<E>): () => void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb as (e: Event) => void);
    return () => set!.delete(cb as (e: Event) => void);
  }
}

export class SimClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimClientError';
  }
}
