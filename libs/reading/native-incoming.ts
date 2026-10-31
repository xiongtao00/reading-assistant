/** Buffer cold-start input until the first workspace subscribes. Never carry
 * events across later workspace/account changes. */
export function createNativeIncoming<T>() {
  const listeners = new Set<(value: T) => void>();
  let subscribed = false;
  let generation = 0;
  const pending: T[] = [];
  return {
    capture() {
      const recipients = [...listeners];
      const coldStart = !subscribed;
      const capturedGeneration = generation;
      return (value: T) => {
        if (capturedGeneration !== generation) return;
        if (coldStart && !subscribed) {
          if (pending.length < 16) pending.push(value);
          return;
        }
        if (coldStart) {
          for (const listener of listeners) listener(value);
          return;
        }
        for (const listener of recipients) if (listeners.has(listener)) listener(value);
      };
    },
    subscribe(listener: (value: T) => void) {
      listeners.add(listener);
      if (!subscribed) {
        subscribed = true;
        const initial = pending.splice(0);
        queueMicrotask(() => {
          if (listeners.has(listener)) for (const value of initial) listener(value);
        });
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) generation++;
      };
    },
  };
}
