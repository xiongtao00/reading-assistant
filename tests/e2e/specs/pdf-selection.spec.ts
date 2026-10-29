import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const appRequire = createRequire(path.resolve('apps/next-app/package.json'));
const pdfjs = readFileSync(appRequire.resolve('pdfjs-dist/build/pdf.mjs'), 'utf8');
const css = readFileSync('apps/next-app/app/globals.css', 'utf8');
const viewer = readFileSync('apps/next-app/components/reading/pdf-viewer.tsx', 'utf8');

test('PDF text selection and page zoom share coordinates without resizing the scrollport', async ({ page }) => {
  // Exercise the installed PDF.js TextLayer and production CSS without auth or a PDF upload.
  await page.route('http://pdf.test/**', route => route.fulfill({
    contentType: route.request().url().endsWith('.mjs') ? 'text/javascript' : 'text/html',
    body: route.request().url().endsWith('.mjs') ? pdfjs : '<html><body></body></html>',
  }));
  await page.goto('http://pdf.test/');
  await page.addStyleTag({ content: css.replace(/^@import.*$/gm, '') });
  const result = await page.evaluate(async ({ viewer }) => {
    const { TextLayer } = await import(/* webpackIgnore: true */ String('http://pdf.test/pdf.mjs'));
    document.body.innerHTML = '<div style="width:500px;height:400px"><div class="pdf-canvas-viewer"><div class="pdf-page"><canvas width="750" height="1000"></canvas><div class="pdf-text-layer"></div></div></div></div>';
    const host = document.querySelector<HTMLElement>('.pdf-canvas-viewer')!;
    const wrapper = document.querySelector<HTMLElement>('.pdf-page')!;
    const container = document.querySelector<HTMLElement>('.pdf-text-layer')!;
    // Read the actual rendering scale from the viewer, keeping this harness aligned with it.
    const scale = Number(viewer.match(/getViewport\(\{ scale: ([\d.]+)/)![1]);
    wrapper.style.setProperty('--total-scale-factor', String(scale));
    await new TextLayer({ container, viewport: {
      scale, rotation: 0, width: 750, height: 1000,
      rawDims: { pageWidth: 600, pageHeight: 800, pageX: 0, pageY: 0 },
    }, textContentSource: {
      items: [{ str: 'Selection alignment', dir: 'ltr', width: 160, height: 16,
        transform: [16, 0, 0, 16, 40, 740], fontName: 'test', hasEOL: false }],
      styles: { test: { fontFamily: 'sans-serif', ascent: .8, descent: -.2, vertical: false } },
    } }).render();
    const measurements = [];
    for (const zoom of [.6, 1, 2]) {
      host.style.setProperty('--pdf-page-zoom', String(zoom));
      const span = container.querySelector('span')!;
      const range = document.createRange(); range.selectNodeContents(span);
      window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
      const selection = range.getBoundingClientRect();
      const bounds = wrapper.getBoundingClientRect();
      measurements.push({ zoom, width: selection.width, left: selection.left - bounds.left,
        hostWidth: host.getBoundingClientRect().width, fontSize: getComputedStyle(span).fontSize });
    }
    return measurements;
  }, { viewer });
  for (const value of result) {
    expect(value.fontSize).toBe('20px');
    expect(value.width / value.zoom).toBeCloseTo(200, 0);
    expect(value.left / value.zoom).toBeCloseTo(50, 0);
    expect(value.hostWidth).toBe(result[0].hostWidth);
  }
  expect(viewer).not.toContain('transform: `scale(');
  expect(viewer).toContain('wrapperRect.width / wrapper.offsetWidth');
});

test('PDF redraw resolution covers zoom and device pixel density', async ({ page }) => {
  const ts = await import('typescript');
  const source = readFileSync('apps/next-app/components/reading/pdf-renderer.ts', 'utf8');
  const script = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace('export function', 'function');
  await page.setContent('<div class="pdf-canvas-viewer" style="width:500px;height:400px"><div class="pdf-page" style="width:750px;height:1000px"><canvas></canvas></div></div>');
  await page.addStyleTag({ content: css.replace(/^@import.*$/gm, '') });
  for (const dpr of [1, 2]) {
    for (const zoom of [1, 2]) {
      const result = await page.evaluate(async ({ script, dpr, zoom }) => {
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
        const root = document.querySelector<HTMLElement>('.pdf-canvas-viewer')!;
        const canvas = document.querySelector('canvas')!;
        const wrapper = canvas.parentElement!;
        root.style.setProperty('--pdf-page-zoom', String(zoom));
        canvas.style.width = '750px'; canvas.style.height = '1000px';
        let transform: number[] = [];
        const attach = new Function(`${script}; return attachPdfPageRendering;`)();
        const renderer = attach(root, [{ canvas, wrapper, loadText: async () => {}, page: {
          getViewport: () => ({ width: 750, height: 1000 }), cleanup: () => {},
          render: (options: { transform: number[] }) => {
            transform = options.transform;
            return { promise: Promise.resolve(), cancel: () => {} };
          },
        } }], zoom * 1.25);
        await new Promise<void>(resolve => {
          const timer = setInterval(() => { if (canvas.dataset.renderScale) { clearInterval(timer); resolve(); } }, 10);
        });
        const result = { width: canvas.width, height: canvas.height, displayedWidth: canvas.getBoundingClientRect().width,
          displayedHeight: canvas.getBoundingClientRect().height, transform };
        renderer.dispose();
        return result;
      }, { script, dpr, zoom });
      expect(result.width).toBe(750 * zoom * dpr);
      expect(result.height).toBe(1000 * zoom * dpr);
      expect(result.width).toBeCloseTo(result.displayedWidth * dpr, 0);
      expect(result.height).toBeCloseTo(result.displayedHeight * dpr, 0);
      expect(result.transform).toEqual([zoom * dpr, 0, 0, zoom * dpr, 0, 0]);
    }
  }
});

test('rapid reader pinches synchronously cancel browser zoom, including at zoom limits', async ({ page }) => {
  const ts = await import('typescript');
  const source = readFileSync('apps/next-app/components/reading/reader-gestures.ts', 'utf8');
  const script = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  } }).outputText.replace('export function', 'function');
  await page.setContent('<div id="reader"></div><div id="outside"></div>');
  const result = await page.evaluate(({ script }) => {
    const attach = new Function(`${script}; return attachReaderZoomGestures;`)();
    const root = document.querySelector<HTMLElement>('#reader')!;
    let scale = 1.25;
    let point: { x: number; y: number } | undefined;
    const detach = attach(root, () => scale, (value: number, anchor: typeof point) => { scale = value; point = anchor; });
    const wheel = (target: Element, deltaY: number, ctrlKey = true) => {
      const event = new WheelEvent('wheel', { deltaY, ctrlKey, clientX: 120, clientY: 180, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const rapid = Array.from({ length: 30 }, () => wheel(root, -100));
    const maximum = scale, wheelPoint = point;
    const atLimit = wheel(root, -1000);
    const ordinary = wheel(root, 30, false);
    const outside = wheel(document.querySelector('#outside')!, -100);
    const touch = (name: string, positions: number[]) => {
      const touches = positions.map((x, identifier) => new Touch({ identifier, target: root, clientX: x, clientY: 0 }));
      const event = new TouchEvent(name, { touches, bubbles: true, cancelable: true });
      root.dispatchEvent(event);
      return event.defaultPrevented;
    };
    scale = 1.25;
    const single = touch('touchstart', [0]);
    const start = touch('touchstart', [0, 100]);
    const move = touch('touchmove', [0, 180]);
    const touchScale = scale, touchPoint = point;
    const cancel = touch('touchcancel', []);
    const gesture = (name: string, factor: number) => {
      const event = new Event(name, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'scale', { value: factor });
      root.dispatchEvent(event);
      return event.defaultPrevented;
    };
    scale = 1.25;
    root.dispatchEvent(new PointerEvent('pointermove', { clientX: 140, clientY: 200 }));
    const safari = [gesture('gesturestart', 1), gesture('gesturechange', 1.5), gesture('gestureend', 1.5)];
    const safariScale = scale, safariPoint = point;
    detach();
    const afterDetach = wheel(root, -100);
    return { wheelPoint, touchPoint, safariPoint, rapid, maximum, atLimit, ordinary, outside, single, start, move, touchScale, cancel, safari, safariScale, afterDetach };
  }, { script });
  expect(result.rapid.every(Boolean)).toBe(true);
  expect(result.maximum).toBe(2.5);
  expect(result.wheelPoint).toEqual({ x: 120, y: 180 });
  expect(result.touchPoint).toEqual({ x: 90, y: 0 });
  expect(result.safariPoint).toEqual({ x: 140, y: 200 });
  expect(result.atLimit).toBe(true);
  expect(result.ordinary).toBe(false);
  expect(result.outside).toBe(false);
  expect(result.single).toBe(false);
  expect(result.start && result.move && result.cancel).toBe(true);
  expect(result.touchScale).toBeCloseTo(2.25);
  expect(result.safari.every(Boolean)).toBe(true);
  expect(result.safariScale).toBeCloseTo(1.875);
  expect(result.afterDetach).toBe(false);
});

test('PDF rendering coalesces zoom, bounds concurrency, preserves old images and cancels disposed work', async ({ page }) => {
  const ts = await import('typescript');
  const source = readFileSync('apps/next-app/components/reading/pdf-renderer.ts', 'utf8');
  const script = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace('export function', 'function');
  await page.setContent('<div id="root" style="width:500px;height:400px;overflow:auto"></div>');
  const result = await page.evaluate(async script => {
    const attach = new Function(`${script}; return attachPdfPageRendering;`)();
    const root = document.querySelector<HTMLElement>('#root')!;
    let active = 0, maxActive = 0, calls = 0, cancelled = 0;
    const entries = Array.from({ length: 6 }, () => {
      const wrapper = document.createElement('div'); wrapper.style.height = '100px';
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 0;
      wrapper.append(canvas); root.append(wrapper);
      return { wrapper, canvas, loadText: async () => {}, page: {
        getViewport: () => ({ width: 64, height: 64 }), cleanup: () => {},
        render: ({ canvas: buffer }: { canvas: HTMLCanvasElement }) => {
          active++; calls++; maxActive = Math.max(maxActive, active);
          let reject!: (reason: Error) => void, settled = false;
          const promise = new Promise<void>((resolve, fail) => {
            reject = fail;
            setTimeout(() => {
              if (settled) return;
              settled = true; active--;
              buffer.getContext('2d')!.fillRect(0, 0, buffer.width, buffer.height);
              resolve();
            }, 60);
          });
          return { promise, cancel: () => {
            if (settled) return;
            settled = true; active--; cancelled++;
            reject(Object.assign(new Error('cancelled'), { name: 'RenderingCancelledException' }));
          } };
        },
      } };
    });
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const waitFor = async (condition: () => boolean) => {
      for (let i = 0; i < 250 && !condition(); i++) await wait(10);
      if (!condition()) throw new Error('render queue did not settle');
    };
    const renderer = attach(root, entries, 1.25);
    await waitFor(() => entries.every(entry => entry.canvas.dataset.renderScale === '1.25'));
    renderer.setScale(1.5);
    await waitFor(() => active === 2);
    const preservedBeforeCancel = entries.every(entry => entry.canvas.width === 64);
    for (const scale of [1.75, 2, 2.25, 2.5]) renderer.setScale(scale);
    const preservedAfterCancel = entries.every(entry => entry.canvas.width === 64);
    await waitFor(() => entries.every(entry => entry.canvas.dataset.renderScale === '2.5'));
    const callsAfterZoom = calls;
    renderer.setScale(1.25);
    await waitFor(() => active === 2);
    renderer.dispose();
    await wait(80);
    return { maxActive, callsAfterZoom, cancelled, preservedBeforeCancel, preservedAfterCancel, active,
      released: entries.every(entry => entry.canvas.width === 0 && !entry.canvas.dataset.renderScale) };
  }, script);
  expect(result.maxActive).toBe(2);
  expect(result.callsAfterZoom).toBe(14); // Six initial, two cancelled, six at final zoom.
  expect(result.cancelled).toBe(4);
  expect(result.preservedBeforeCancel && result.preservedAfterCancel).toBe(true);
  expect(result.active).toBe(0);
  expect(result.released).toBe(true);
});

test('zoom anchors use page coordinates across mixed page sizes, padding and gaps', async ({ page }) => {
  const ts = await import('typescript');
  const source = readFileSync('apps/next-app/components/reading/pdf-zoom.ts', 'utf8');
  const script = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace('export function', 'function');
  await page.setContent('<div class="pdf-canvas-viewer" style="width:500px;height:400px"></div>');
  await page.addStyleTag({ content: css.replace(/^@import.*$/gm, '') });
  const drifts = await page.evaluate(script => {
    const zoom = new Function(`${script}; return zoomPdfAtPoint;`)();
    const root = document.querySelector<HTMLElement>('.pdf-canvas-viewer')!;
    const pages = [[650, 800], [750, 1100], [900, 600], [700, 1400]].map(([width, height]) => {
      const wrapper = document.createElement('div'); wrapper.className = 'pdf-page';
      wrapper.style.width = `${width}px`; wrapper.style.height = `${height}px`;
      root.append(wrapper); return wrapper;
    });
    root.scrollTop += pages[1].getBoundingClientRect().top - root.getBoundingClientRect().top + 100;
    root.scrollLeft = 100;
    const bounds = root.getBoundingClientRect(), rect = pages[1].getBoundingClientRect();
    const point = { x: bounds.left + root.clientWidth * .6, y: bounds.top + root.clientHeight * .7 };
    const x = (point.x - rect.left) / rect.width, y = (point.y - rect.top) / rect.height;
    return [1.5, 2, 1.25].map(scale => {
      zoom(root, pages, scale, point);
      const after = pages[1].getBoundingClientRect();
      return { x: after.left + x * after.width - point.x, y: after.top + y * after.height - point.y };
    });
  }, script);
  for (const drift of drifts) {
    expect(Math.abs(drift.x)).toBeLessThan(1.5);
    expect(Math.abs(drift.y)).toBeLessThan(1.5);
  }
});
