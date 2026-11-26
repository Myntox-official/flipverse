export interface PublicationSummary {
  summary: string;
  keyTakeaways: string[];
  readingTimeMinutes: number;
}

export interface PublicationAnswer {
  answer: string;
  relevantPages: number[];
}

export interface PageContent {
  pageNumber: number;
  text: string;
}

const STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', "aren't", 'as',
  'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can', "can't",
  'cannot', 'could', "couldn't", 'did', "didn't", 'do', 'does', "doesn't", 'doing', "don't", 'down', 'during',
  'each', 'few', 'for', 'from', 'further', 'had', "hadn't", 'has', "hasn't", 'have', "haven't", 'having',
  'he', "he'd", "he'll", "he's", 'her', 'here', "here's", 'hers', 'herself', 'him', 'himself', 'his', 'how',
  "how's", 'i', "i'd", "i'll", "i'm", "i've", 'if', 'in', 'into', 'is', "isn't", 'it', "it's", 'its',
  'itself', "let's", 'me', 'more', 'most', "mustn't", 'my', 'myself', 'no', 'nor', 'not', 'of', 'off', 'on',
  'once', 'only', 'or', 'other', 'ought', 'our', 'ours', 'ourselves', 'out', 'over', 'own', 'same', "shan't",
  'she', "she'd", "she'll", "she's", 'should', "shouldn't", 'so', 'some', 'such', 'than', 'that', "that's",
  'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', "there's", 'these', 'they', "they'd",
  "they'll", "they're", "they've", 'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very',
  'was', "wasn't", 'we', "we'd", "we'll", "we're", "we've", 'were', "weren't", 'what', "what's", 'when',
  "when's", 'where', "where's", 'which', 'while', 'who', "who's", 'whom', 'why', "why's", 'with', "won't",
  'would', "wouldn't", 'you', "you'd", "you'll", "you're", "you've", 'your', 'yours', 'yourself', 'yourselves'
]);

export function extractJsonFromText(rawText: string): Record<string, unknown> {
  const clean = rawText
    .replace(/^```json\s*/im, '')
    .replace(/^```\s*/im, '')
    .replace(/```\s*$/m, '')
    .trim();

  try {
    return JSON.parse(clean) as Record<string, unknown>;
  } catch {
    const firstBrace = clean.indexOf('{');
    const lastBrace = clean.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(clean.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
    }
  }
  throw new Error('Failed to parse JSON payload from response.');
}

export function parseContextPages(context: string): PageContent[] {
  if (!context || !context.trim()) {
    return [];
  }

  const markerRegex = /(?:^|\n)(?:---+[\s*]*Page\s*(\d+)[\s*]*---+|\[Page\s*(\d+)\]|Page\s*(\d+)\s*:)/gi;
  const matches: Array<{ pageNumber: number; index: number; fullLength: number }> = [];

  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(context)) !== null) {
    const pageNumStr = match[1] || match[2] || match[3];
    const pageNumber = parseInt(pageNumStr, 10);
    matches.push({
      pageNumber: isNaN(pageNumber) ? matches.length + 1 : pageNumber,
      index: match.index,
      fullLength: match[0].length
    });
  }

  if (matches.length === 0) {
    return [{ pageNumber: 1, text: context.trim() }];
  }

  const pages: PageContent[] = [];
  for (let i = 0; i < matches.length; i++) {
    const current = matches[i];
    const contentStart = current.index + current.fullLength;
    const contentEnd = i + 1 < matches.length ? matches[i + 1].index : context.length;
    pages.push({
      pageNumber: current.pageNumber,
      text: context.substring(contentStart, contentEnd).trim()
    });
  }

  return pages;
}

export function generateHeuristicSummary(text: string): PublicationSummary {
  const cleanText = text.replace(/---+[\s*]*Page\s*\d+[\s*]*---+|\[Page\s*\d+\]/gi, ' ').trim();
  const words = cleanText.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const readingTimeMinutes = Math.max(1, Math.round(wordCount / 200));

  if (wordCount < 15) {
    return {
      summary: cleanText || 'This publication contains visual layouts and presentation media.',
      keyTakeaways: [
        'Interactive flipbook reader format',
        'High-resolution multi-page document',
        'Fluid navigation with zoom and search'
      ],
      readingTimeMinutes: 1
    };
  }

  const rawSentences = cleanText
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => s.length > 25 && !s.toLowerCase().startsWith('page ') && !s.toLowerCase().startsWith('copyright'));

  if (rawSentences.length === 0) {
    return {
      summary: cleanText.slice(0, 300) + '...',
      keyTakeaways: ['Visual publication document'],
      readingTimeMinutes
    };
  }

  const freqMap = new Map<string, number>();
  for (const w of words) {
    const lower = w.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (lower.length > 2 && !STOPWORDS.has(lower)) {
      freqMap.set(lower, (freqMap.get(lower) || 0) + 1);
    }
  }

  const scoredSentences = rawSentences.map((sentence, idx) => {
    const sWords = sentence.toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, ''));
    let score = 0;
    for (const w of sWords) {
      if (freqMap.has(w)) {
        score += freqMap.get(w)!;
      }
    }
    const positionBoost = idx < 3 ? 1.5 : idx > rawSentences.length - 3 ? 1.2 : 1.0;
    const lengthPenalty = sentence.length > 300 || sentence.length < 40 ? 0.7 : 1.0;
    const finalScore = (score / Math.max(5, sWords.length)) * positionBoost * lengthPenalty;
    return { sentence, score: finalScore, index: idx };
  });

  const topForSummary = [...scoredSentences]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.sentence);

  const summary = topForSummary.join(' ');

  const bulletLines = cleanText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[-•*]\s+|\d+\.\s+/.test(l))
    .map((l) => l.replace(/^[-•*]\s+|\d+\.\s+/, '').trim())
    .filter((l) => l.length > 15 && l.length < 200);

  let keyTakeaways: string[] = [];
  if (bulletLines.length >= 3) {
    keyTakeaways = bulletLines.slice(0, 5);
  } else {
    const sortedByScore = [...scoredSentences].sort((a, b) => b.score - a.score);
    const selectedIndices = new Set<number>();
    for (const item of sortedByScore) {
      const tooClose = Array.from(selectedIndices).some((idx) => Math.abs(idx - item.index) < 2);
      if (!tooClose && !topForSummary.includes(item.sentence)) {
        selectedIndices.add(item.index);
        let bullet = item.sentence;
        if (bullet.endsWith('.')) bullet = bullet.slice(0, -1);
        keyTakeaways.push(bullet);
      }
      if (keyTakeaways.length >= 4) break;
    }

    if (keyTakeaways.length < 3) {
      keyTakeaways.push('Comprehensive overview of core subject matters');
      keyTakeaways.push('Key thematic findings and analysis presented throughout');
    }
  }

  return {
    summary,
    keyTakeaways: keyTakeaways.slice(0, 5),
    readingTimeMinutes
  };
}

export function askHeuristicQuestion(context: string, question: string): PublicationAnswer {
  const pages = parseContextPages(context);
  const qClean = question.trim().toLowerCase();

  const isOverviewQuery = /what is this (book|flipbook|document|publication) about|summary|overview|what does this cover/i.test(qClean);
  if (isOverviewQuery) {
    const summary = generateHeuristicSummary(context);
    const pagesSampled = pages.slice(0, 2).map((p) => p.pageNumber);
    return {
      answer: `This publication covers: ${summary.summary}`,
      relevantPages: pagesSampled.length > 0 ? pagesSampled : [1]
    };
  }

  const qTokens = qClean
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));

  if (qTokens.length === 0) {
    return {
      answer: 'Please provide a more specific question regarding the topics or text in this publication.',
      relevantPages: []
    };
  }

  const pageScores: Array<{
    pageNumber: number;
    score: number;
    matchedSentences: string[];
  }> = [];

  for (const page of pages) {
    const pageLower = page.text.toLowerCase();
    let score = 0;

    if (qTokens.length >= 2 && pageLower.includes(qTokens.join(' '))) {
      score += 25;
    }

    const sentences = page.text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 15);

    const matchedSentences: Array<{ sentence: string; matches: number }> = [];

    for (const sent of sentences) {
      const sentLower = sent.toLowerCase();
      let sentMatches = 0;
      for (const token of qTokens) {
        if (sentLower.includes(token)) {
          sentMatches++;
          score += 5;
        }
      }
      if (sentMatches > 0) {
        matchedSentences.push({ sentence: sent, matches: sentMatches });
      }
    }

    if (score > 0) {
      matchedSentences.sort((a, b) => b.matches - a.matches);
      pageScores.push({
        pageNumber: page.pageNumber,
        score,
        matchedSentences: matchedSentences.map((m) => m.sentence)
      });
    }
  }

  pageScores.sort((a, b) => b.score - a.score);

  if (pageScores.length === 0) {
    return {
      answer: `I could not find direct references to "${question.trim()}" in the text of this publication. You can try searching for related keywords or flipping through the Table of Contents.`,
      relevantPages: []
    };
  }

  const topPages = pageScores.slice(0, 3);
  const relevantPages = topPages.map((p) => p.pageNumber).sort((a, b) => a - b);

  const bestSentences: string[] = [];
  for (const p of topPages) {
    if (p.matchedSentences.length > 0) {
      bestSentences.push(`(Page ${p.pageNumber}) "${p.matchedSentences[0]}"`);
    }
  }

  return {
    answer: `Based on the publication content on page ${relevantPages.join(', ')}:\n\n${bestSentences.join('\n\n')}`,
    relevantPages
  };
}
