/** Own pinch zoom inside the reader before the browser performs page zoom. */
export function attachPdfZoomGestures(
  root: HTMLElement,
  getScale: () => number,
  setScale: (scale: number) => void,
) {
  const clamp = (value: number) => Math.max(.75, Math.min(2.5, value));
  let touchDistance: number | null = null;
  let touchScale = 1;
  let gestureScale = 1;
  const distance = (touches: TouchList) => Math.hypot(
    touches[0].clientX - touches[1].clientX,
    touches[0].clientY - touches[1].clientY,
  );
  const block = (event: Event) => {
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  };
  const wheel = (event: WheelEvent) => {
    if (!event.ctrlKey) return;
    block(event);
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1);
    setScale(clamp(getScale() * Math.exp(-delta * .002)));
  };
  const touchStart = (event: TouchEvent) => {
    if (event.touches.length !== 2) return;
    block(event);
    touchDistance = distance(event.touches);
    touchScale = getScale();
  };
  const touchMove = (event: TouchEvent) => {
    if (event.touches.length !== 2) return;
    block(event);
    const nextDistance = distance(event.touches);
    if (touchDistance === null) {
      touchDistance = nextDistance;
      touchScale = getScale();
    }
    if (touchDistance > 0) setScale(clamp(touchScale * nextDistance / touchDistance));
  };
  const touchEnd = (event: TouchEvent) => {
    if (touchDistance !== null) block(event);
    if (event.touches.length < 2) touchDistance = null;
  };
  // Safari on macOS exposes trackpad pinch as gesture events rather than wheel.
  const gestureStart = (event: Event) => {
    block(event);
    gestureScale = getScale();
  };
  const gestureChange = (event: Event) => {
    block(event);
    if (touchDistance !== null) return;
    const factor = (event as Event & { scale: number }).scale;
    if (Number.isFinite(factor) && factor > 0) setScale(clamp(gestureScale * factor));
  };
  const listeners: Array<[string, EventListener]> = [
    ['wheel', wheel as EventListener],
    ['touchstart', touchStart as EventListener],
    ['touchmove', touchMove as EventListener],
    ['touchend', touchEnd as EventListener],
    ['touchcancel', touchEnd as EventListener],
    ['gesturestart', gestureStart],
    ['gesturechange', gestureChange],
    ['gestureend', block],
  ];
  for (const [name, handler] of listeners) root.addEventListener(name, handler, { passive: false });
  return () => {
    for (const [name, handler] of listeners) root.removeEventListener(name, handler);
  };
}
