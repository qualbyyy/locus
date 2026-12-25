import { memo } from 'react';
import type { SafeSvgIconData } from './safeSvgParser';

export const SafeSvgPreview = memo(function SafeSvgPreview({
  data,
  className = 'h-6 w-6',
}: {
  data: SafeSvgIconData;
  className?: string;
}) {
  const vb = data.viewBox;
  const viewBox = `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;
  return (
    <svg
      viewBox={viewBox}
      aria-hidden="true"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {data.shapes.map((s, idx) => (
        <path
          key={idx}
          d={s.d}
          fill={s.fill ?? 'none'}
          fillRule={s.fillRule}
          fillOpacity={s.fillOpacity < 1 ? s.fillOpacity : undefined}
          stroke={s.stroke ?? 'none'}
          strokeWidth={s.stroke ? s.strokeWidth : undefined}
          strokeLinecap={s.stroke ? s.strokeLineCap : undefined}
          strokeLinejoin={s.stroke ? s.strokeLineJoin : undefined}
          strokeOpacity={s.stroke && s.strokeOpacity < 1 ? s.strokeOpacity : undefined}
          opacity={s.opacity < 1 ? s.opacity : undefined}
        />
      ))}
    </svg>
  );
});
