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
    expect(html).toContain('На проверке: <strong>0</strong>');
    expect(html).toContain('5 / 5');
  });

  it('escapes untrusted colorMode values and handles missing techStats safely', () => {
    const html = buildReviewGradebookHtml([
      {
        submission: {
          version: 1,
          studentName: 'Тест',
          studentGroup: 'П-22',
          workTitle: 'Макет',
          submittedAt: '2026-12-24T12:00:00Z',
          techStats: {
            widthPx: 100,
            heightPx: 100,
            widthMm: Number.NaN,
            heightMm: 50,
            dpi: 300,
            colorMode: '<script>alert(1)</script>' as unknown as 'cmyk',
            bleedMm: 0,
            safeMarginMm: 0,
            fonts: [],
            artboardCount: 1,
            layerCount: 1,
            textLayerCount: 0,
            imageLayerCount: 0,
          },
          reviewStatus: 'pending',
          reviewNotes: [],
        },
        preflightErrors: 0,
        preflightWarnings: 0,
        criteriaPassed: null,
        criteriaTotal: null,
      },
    ]);
    expect(html).not.toContain('<script>');
    expect(html).toContain('<td>—</td>');
  });
});
