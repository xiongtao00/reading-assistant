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
  const effect = viewer.match(/useEffect\(\(\) => \{\n    \/\/ CSS zoom[\s\S]*?\n  \}, \[scale, renderVersion\]\);/)![0];
  const script = ts.transpileModule(effect, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  await page.setContent('<div class="pdf-page"><canvas></canvas></div>');
  await page.addStyleTag({ content: css.replace(/^@import.*$/gm, '') });
  for (const dpr of [1, 2]) {
    for (const zoom of [1, 2]) {
      const result = await page.evaluate(({ script, dpr, zoom }) => {
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
        const canvas = document.querySelector('canvas')!;
        const wrapper = canvas.parentElement!;
        wrapper.style.setProperty('--pdf-page-zoom', String(zoom));
        canvas.style.width = '750px'; canvas.style.height = '1000px';
        let transform: number[] = [];
        let cancellations = 0;
        const tasks = { current: [{ cancel: () => { cancellations++; } }] };
        const entries = { current: [{ canvas, page: {
          getViewport: () => ({ width: 750, height: 1000 }),
          render: (options: { transform: number[] }) => {
            transform = options.transform;
            return { promise: Promise.resolve(), cancel: () => {} };
          },
        } }] };
        new Function('useEffect', 'renderEntries', 'renderTasks', 'scale', 'renderVersion', script)(
          (callback: () => void) => callback(), entries, tasks, zoom * 1.25, 1,
        );
        return { width: canvas.width, height: canvas.height, displayedWidth: canvas.getBoundingClientRect().width,
          displayedHeight: canvas.getBoundingClientRect().height, transform, cancellations };
      }, { script, dpr, zoom });
      expect(result.width).toBe(750 * zoom * dpr);
      expect(result.height).toBe(1000 * zoom * dpr);
      expect(result.width).toBeCloseTo(result.displayedWidth * dpr, 0);
      expect(result.height).toBeCloseTo(result.displayedHeight * dpr, 0);
      expect(result.transform).toEqual([zoom * dpr, 0, 0, zoom * dpr, 0, 0]);
      expect(result.cancellations).toBe(1);
    }
  }
});

test('rapid reader pinches synchronously cancel browser zoom, including at zoom limits', async ({ page }) => {
  const ts = await import('typescript');
  const source = readFileSync('apps/next-app/components/reading/pdf-gestures.ts', 'utf8');
  const script = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  } }).outputText.replace('export function', 'function');
  await page.setContent('<div id="reader"></div><div id="outside"></div>');
  const result = await page.evaluate(({ script }) => {
    const attach = new Function(`${script}; return attachPdfZoomGestures;`)();
    const root = document.querySelector<HTMLElement>('#reader')!;
    let scale = 1.25;
    const detach = attach(root, () => scale, (value: number) => { scale = value; });
    const wheel = (target: Element, deltaY: number, ctrlKey = true) => {
      const event = new WheelEvent('wheel', { deltaY, ctrlKey, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const rapid = Array.from({ length: 30 }, () => wheel(root, -100));
    const maximum = scale;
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
    const touchScale = scale;
    const cancel = touch('touchcancel', []);
    const gesture = (name: string, factor: number) => {
      const event = new Event(name, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'scale', { value: factor });
      root.dispatchEvent(event);
      return event.defaultPrevented;
    };
    scale = 1.25;
    const safari = [gesture('gesturestart', 1), gesture('gesturechange', 1.5), gesture('gestureend', 1.5)];
    const safariScale = scale;
    detach();
    const afterDetach = wheel(root, -100);
    return { rapid, maximum, atLimit, ordinary, outside, single, start, move, touchScale, cancel, safari, safariScale, afterDetach };
  }, { script });
  expect(result.rapid.every(Boolean)).toBe(true);
  expect(result.maximum).toBe(2.5);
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
