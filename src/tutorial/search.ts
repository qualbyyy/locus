import type { TutorialChapter, TutorialLesson } from './content';

export interface TutorialSearchResult {
  chapter: TutorialChapter;
  lesson: TutorialLesson;
  matchedStepIds: string[];
  score: number;
}

function normalizeSearchText(raw: string): string {
  return raw.trim().toLowerCase().replace(/ё/g, 'е');
}

function matchesToken(haystack: string, token: string): boolean {
  if (haystack.includes(token)) return true;
  if (token.length >= 5 && /[аяуоеиыюйь]$/.test(token)) {
    return haystack.includes(token.slice(0, -1));
  }
  return false;
}

function matchesTokens(haystack: string, tokens: string[]): boolean {
  return tokens.every((token) => matchesToken(haystack, token));
}

export function searchTutorial(
  chapters: TutorialChapter[],
  rawQuery: string
): TutorialSearchResult[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) return [];
  const tokens = query.split(/\s+/).filter(Boolean);

  const results: TutorialSearchResult[] = [];
  for (const chapter of chapters) {
    const chapterHaystack = normalizeSearchText(`${chapter.title} ${chapter.summary}`);
    for (const lesson of chapter.lessons) {
      const lessonHaystack = normalizeSearchText(`${lesson.title} ${lesson.summary}`);
      const stepEntries = lesson.steps.map((step) => ({
        id: step.id,
        haystack: normalizeSearchText(`${step.title} ${step.body} ${step.tip ?? ''}`),
      }));

      const matchedStepIds = stepEntries
        .filter(
          (entry) =>
            entry.haystack.includes(query) ||
            (tokens.length > 1 && matchesTokens(entry.haystack, tokens))
        )
        .map((entry) => entry.id);

      let score = 0;
      if (lessonHaystack.includes(query)) score += 3;
      else if (tokens.length > 1 && matchesTokens(lessonHaystack, tokens)) score += 2;

      if (chapterHaystack.includes(query)) score += 1;
      score += matchedStepIds.length * 2;

      if (score === 0 && tokens.length > 1) {
        const combinedLessonHaystack = `${chapterHaystack} ${lessonHaystack} ${stepEntries
          .map((e) => e.haystack)
          .join(' ')}`;
        if (matchesTokens(combinedLessonHaystack, tokens)) {
          score = 1;
        }
      }

      if (score > 0) {
        results.push({ chapter, lesson, matchedStepIds, score });
      }
    }
  }

  return results.sort(
    (a, b) =>
      b.score - a.score ||
      a.lesson.title.localeCompare(b.lesson.title, 'ru')
  );
}
