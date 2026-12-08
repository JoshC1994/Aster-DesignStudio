import {useEffect, useMemo, useRef} from 'react';
import Plotly from 'plotly.js-basic-dist-min';
import type {Config, Data, Layout} from 'plotly.js';

interface PlotlyChartBoxProps {
  data: Data[];
  layout?: Partial<Layout>;
  height: number | string;
}

const PLOTLY_CONFIG: Partial<Config> = {
  displayModeBar: false,
  staticPlot: true,
  responsive: true,
};

export function PlotlyChartBox({data, layout, height}: PlotlyChartBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const mergedLayout = useMemo<Partial<Layout>>(() => {
    const numericHeight = typeof height === 'number' && Number.isFinite(height) ? Math.max(48, Math.round(height)) : undefined;
    return {
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      autosize: true,
      height: numericHeight,
      margin: {l: 28, r: 8, t: 6, b: 18, pad: 2},
      font: {
        family: 'JetBrains Mono, ui-monospace, monospace',
        size: 11,
        color: '#94A3B8',
      },
      showlegend: false,
      ...layout,
    };
  }, [layout, height]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    void Plotly.react(el, data, mergedLayout, PLOTLY_CONFIG);
  }, [data, mergedLayout]);

  useEffect(() => {
    const el = containerRef.current;
    return () => {
      if (el) {
        Plotly.purge(el);
      }
    };
  }, []);

  return <div ref={containerRef} className="w-full h-full" style={{height: typeof height === 'number' ? `${height}px` : height}} />;
}
