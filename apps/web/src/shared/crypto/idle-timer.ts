/** Calls onIdle once, after `ms` without activity(). */
export function createIdleTimer(ms: number, onIdle: () => void) {
  let handle: ReturnType<typeof setTimeout> | undefined = setTimeout(onIdle, ms);
  return {
    activity() {
      if (handle === undefined) return;
      clearTimeout(handle);
      handle = setTimeout(onIdle, ms);
    },
    stop() {
      clearTimeout(handle);
      handle = undefined;
    },
  };
}
