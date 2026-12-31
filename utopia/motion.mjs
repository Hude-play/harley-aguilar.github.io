import { animate, createLayout, spring, stagger, utils } from './vendor/anime-5.0.0.min.js';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let tabAnimation;
let rollAnimation;
let riskAnimation;
let riskLayout;

export function enterTab(content) {
  if (reducedMotion.matches) return;
  tabAnimation?.revert();
  const panels = content.querySelectorAll(':scope > section, :scope > .two > section');
  if (!panels.length) return;
  tabAnimation = animate(panels, {
    y: [7, 0],
    opacity: [.62, 1],
    duration: 215,
    delay: stagger(36),
    ease: 'out(3)',
    onComplete: utils.cleanInlineStyles,
  });
}

export function showRoll(result) {
  if (reducedMotion.matches) return;
  rollAnimation?.revert();
  rollAnimation = animate(result, {
    y: [5, 0],
    scale: [.88, 1],
    opacity: { from: .66, to: 1, duration: 140, ease: 'out(2)' },
    ease: spring({ bounce: .23, duration: 265 }),
    onComplete: utils.cleanInlineStyles,
  });
}

export function markRisk(grid, previousCount, count) {
  if (reducedMotion.matches) return;
  riskAnimation?.revert();
  const start = Math.min(previousCount, count);
  const end = Math.max(previousCount, count);
  const marked = count > previousCount;
  const squares = Array.from(grid.children).slice(start, end);
  if (!squares.length) return;
  riskAnimation = animate(squares, {
    scale: [marked ? .87 : .94, 1],
    duration: 170,
    delay: stagger([0, Math.min(110, (squares.length - 1) * 24)], { from: marked ? 'first' : 'last' }),
    ease: 'out(3)',
    onComplete: utils.cleanInlineStyles,
  });
}

export function updateRiskRows(sidebar, render) {
  if (reducedMotion.matches) {
    render();
    return;
  }
  riskLayout ??= createLayout(sidebar, {
    children: Array.from(sidebar.children).slice(1),
    duration: 200,
    ease: 'out(3)',
  });
  riskLayout.update(() => render());
}

reducedMotion.addEventListener('change', ({ matches }) => {
  if (!matches) return;
  tabAnimation?.revert();
  rollAnimation?.revert();
  riskAnimation?.revert();
  riskLayout?.revert();
  riskLayout = undefined;
});
