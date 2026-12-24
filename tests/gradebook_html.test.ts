import { describe, expect, it } from 'vitest';
import { buildReviewGradebookHtml } from '../src/education/reviewBatch';

describe('buildReviewGradebookHtml', () => {
  it('renders a safe printable HTML gradebook with summary counts', () => {
    const html = buildReviewGradebookHtml([
      {
        submission: {
          version: 1,
          studentName: 'Иванов <Тест>',
          studentGroup: 'П-21',
          workTitle: 'Плакат А3',
          submittedAt: '2026-12-24T12:00:00Z',
          techStats: {
            widthPx: 3508,
            heightPx: 4961,
            widthMm: 297,
            heightMm: 420,
            dpi: 300,
            colorMode: 'cmyk',
            bleedMm: 3,
            safeMarginMm: 5,
            fonts: ['Inter'],
            artboardCount: 1,
            layerCount: 12,
            textLayerCount: 3,
            imageLayerCount: 1,
          },
          reviewStatus: 'approved',
          reviewNotes: [],
        },
        preflightErrors: 0,
        preflightWarnings: 1,
        criteriaPassed: 5,
        criteriaTotal: 5,
      },
    ]);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Иванов &lt;Тест&gt;');
    expect(html).toContain('Принято: <strong>1</strong>');
    expect(html).toContain('5 / 5');
  });
});
