export interface ChartPalette {
  paper: string;
  surface: string;
  ink: string;
  text: string;
  muted: string;
  line: string;
  lineStrong: string;
  grid: string;
  shade: string;
  bid: string;
  ask: string;
  spread: string;
  slip: Record<string, string>;
}

/** Resolves the active theme's chart palette from CSS custom properties. */
export function chartPalette(): ChartPalette {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string): string => styles.getPropertyValue(name).trim();
  return {
    paper: read('--paper'),
    surface: read('--surface'),
    ink: read('--ink'),
    text: read('--text'),
    muted: read('--muted'),
    line: read('--line'),
    lineStrong: read('--line-strong'),
    grid: read('--grid'),
    shade: read('--shade'),
    bid: read('--bid'),
    ask: read('--ask'),
    spread: read('--spread'),
    slip: {
      '10': read('--slip-10'),
      '100': read('--slip-100'),
      '500': read('--slip-500'),
      '1000': read('--slip-1000'),
    },
  };
}
