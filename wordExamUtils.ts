import crypto from 'crypto';
import {Document, HeadingLevel, Packer, Paragraph, TextRun} from 'docx';
import mammoth from 'mammoth';
import type {Exam, MatchingPair, Question, QuestionType} from './src/types/exam.ts';

type Lang = 'rw' | 'en';

export interface ParsedWordExam {
  title: string;
  subject: string;
  code: string;
  instructions: string;
  durationMinutes: number;
  passMarkPercent: number;
  isPermanent: boolean;
  questions: Question[];
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function htmlToStructuredLines(html: string): string[] {
  const lines: string[] = [];

  // Convert tables row by row so 2-column matching tables become "Left <-> Right"
  const withoutTables = html.replace(/<table[\s\S]*?<\/table>/gi, (tableHtml) => {
    const rowMatches = tableHtml.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const extractedRows: string[] = [];
    for (const row of rowMatches) {
      const cells = (row.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map((cell) => stripTags(cell));
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length === 2) {
        extractedRows.push(`<p>${nonEmpty[0]} <-> ${nonEmpty[1]}</p>`);
      } else if (nonEmpty.length > 0) {
        extractedRows.push(`<p>${nonEmpty.join(' ')}</p>`);
      }
    }
    return extractedRows.join('\n');
  });

  // Handle nested ordered/unordered lists inside list items before flattening top-level lists
  let normalized = withoutTables;
  normalized = normalized.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (olMatch, inner) => {
    // Check if this ol contains mostly options or questions
    const items: string[] = [];
    const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let match: RegExpExecArray | null;
    let idx = 0;
    while ((match = liRegex.exec(inner)) !== null) {
      idx += 1;
      const itemContent = match[1];
      // Extract nested lists if present
      const nestedMatch = itemContent.match(/<(ol|ul)[^>]*>([\s\S]*?)<\/\1>/i);
      if (nestedMatch) {
        const parentText = stripTags(itemContent.replace(nestedMatch[0], ''));
        const prefix = /^\d+[.)]\s*/.test(parentText) ? '' : `${idx}. `;
        if (parentText) items.push(`<p>${prefix}${parentText}</p>`);
        const nestedLis = nestedMatch[2].match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
        nestedLis.forEach((subLi, subIdx) => {
          const subText = stripTags(subLi);
          if (!subText) return;
          const letter = String.fromCharCode(65 + subIdx);
          const subPrefix = /^(\*\s*)?[A-Fa-f][.)]\s*/.test(subText) ? '' : `${letter}. `;
          items.push(`<p>${subPrefix}${subText}</p>`);
        });
        items.push('<p></p>');
      } else {
        const text = stripTags(itemContent);
        if (!text) continue;
        const alreadyNumbered = /^\d+[.)]\s*/.test(text) || /^(\*\s*)?[A-Fa-f][.)]\s*/.test(text);
        items.push(`<p>${alreadyNumbered ? '' : `${idx}. `}${text}</p>`);
      }
    }
    return items.length > 0 ? items.join('\n') : olMatch;
  });

  normalized = normalized.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_ulMatch, inner) => {
    const liMatches = inner.match(/<li[^>]*>([\s\S]*?)<\/li>/gi) || [];
    return liMatches
      .map((li: string) => {
        const text = stripTags(li);
        return text ? `<p>${text}</p>` : '';
      })
      .join('\n');
  });

  const blockRegex = /<(p|h[1-6]|div|br\s*\/?)[^>]*>([\s\S]*?)<\/\1>|<br\s*\/?>/gi;
  let blockMatch: RegExpExecArray | null;
  let matchedAny = false;
  while ((blockMatch = blockRegex.exec(normalized)) !== null) {
    matchedAny = true;
    const rawText = blockMatch[2] ? stripTags(blockMatch[2]) : '';
    lines.push(rawText);
  }

  if (!matchedAny) {
    return stripTags(normalized).split(/\r?\n/);
  }

  return lines;
}

function cleanQuestionPrefix(line: string): string {
  return line
    .replace(/^(?:question|ikibazo|q)\s*\d+\s*[:.)-]?\s*/i, '')
    .replace(/^\d+[.)]\s*/, '')
    .trim();
}

function parseExplicitTypeTag(text: string): {type?: QuestionType; points?: number; cleaned: string} {
  let cleaned = text.trim();
  let type: QuestionType | undefined;
  let points: number | undefined;

  const ptsMatch = cleaned.match(/(?:\[|\()(\d+(?:\.\d+)?)\s*(?:pts?|points?|amanota)(?:\]|\))/i);
  if (ptsMatch) {
    const parsedPts = Number(ptsMatch[1]);
    if (Number.isFinite(parsedPts) && parsedPts > 0) {
      points = Math.min(100, parsedPts);
    }
    cleaned = cleaned.replace(ptsMatch[0], '').trim();
  }

  const tagPatterns: Array<[RegExp, QuestionType]> = [
    [/\[(?:single(?:\s+choice)?|mcq|igisubizo\s+kimwe)\]/i, 'single'],
    [/\[(?:multi(?:ple)?(?:\s+choice)?|ibisubizo\s+byinshi)\]/i, 'multiple'],
    [/\[(?:true\s*\/?\s*false|t\s*\/\s*f|ukuri\s*\/?\s*si\s*ukuri)\]/i, 'true_false'],
    [/\[(?:fill(?:\s+in)?(?:\s+the)?\s*gaps?|gaps?|blanks?|uzuza(?:\s+imyanya)?)\]/i, 'fill_gaps'],
    [/\[(?:matching|match|huza)\]/i, 'matching'],
    [/\[(?:open[- ]?ended|essay|kwandika)\]/i, 'open_ended'],
  ];

  for (const [pattern, qType] of tagPatterns) {
    if (pattern.test(cleaned)) {
      type = qType;
      cleaned = cleaned.replace(pattern, '').trim();
      break;
    }
  }

  return {type, points, cleaned};
}

function splitIntoQuestionBlocks(lines: string[]): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];

  const isQuestionStart = (line: string) =>
    /^(?:\d+[.)]\s+\S|(?:question|ikibazo|q)\s*\d+\s*[:.)-]\s+\S)/i.test(line);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
      continue;
    }
    if (current.length > 0 && isQuestionStart(line)) {
      blocks.push(current);
      current = [line];
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) {
    blocks.push(current);
  }
  return blocks;
}

function parseTrueFalseAnswer(text: string): 0 | 1 | null {
  const norm = text.trim().toLowerCase();
  if (/^(?:true|t|yes|ni\s+ukuri|ukuri|a)$/i.test(norm)) return 0;
  if (/^(?:false|f|no|si\s+ukuri|b)$/i.test(norm)) return 1;
  return null;
}

export async function parseWordExamBuffer(
  buffer: Buffer,
  fileName: string,
  lang: Lang,
): Promise<ParsedWordExam> {
  const htmlRes = await mammoth.convertToHtml({buffer});
  const textRes = await mammoth.extractRawText({buffer});

  let lines = htmlToStructuredLines(htmlRes.value);
  const nonEmptyHtmlCount = lines.filter((l) => l.trim().length > 0).length;
  if (nonEmptyHtmlCount === 0 && textRes.value.trim()) {
    lines = textRes.value.split(/\r?\n/).map((l) => l.trim());
  }

  const baseNameTitle = fileName
    .replace(/\.(docx?|DOCX?)$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  let title = baseNameTitle || (lang === 'en' ? 'Imported Word Exam' : 'Ikizamini cyakuwe muri Word');
  let subject = lang === 'en' ? 'General' : 'Rusange';
  let code = '';
  let instructions =
    lang === 'en'
      ? 'Read each question carefully and provide your best answer.'
      : 'Soma buri kibazo witonze utange igisubizo cy’ukuri.';
  let durationMinutes = 30;
  let passMarkPercent = 70;
  let isPermanent = false;

  const contentLines: string[] = [];
  let readingHeader = true;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (readingHeader && line) {
      const metaMatch = line.match(
        /^(title|exam\s*title|umutwe|subject|isomo|code|exam\s*code|duration|time|igihe|pass\s*mark|pass|gutsinda|permanent|ubudasibika|instructions|amabwiriza)\s*:\s*(.+)$/i,
      );
      if (metaMatch) {
        const key = metaMatch[1].toLowerCase().replace(/\s+/g, '');
        const val = metaMatch[2].trim();
        if (key === 'title' || key === 'examtitle' || key === 'umutwe') {
          title = val;
        } else if (key === 'subject' || key === 'isomo') {
          subject = val;
        } else if (key === 'code' || key === 'examcode') {
          code = val.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        } else if (key === 'duration' || key === 'time' || key === 'igihe') {
          const num = parseInt(val, 10);
          if (Number.isFinite(num) && num >= 1 && num <= 300) durationMinutes = num;
        } else if (key === 'passmark' || key === 'pass' || key === 'gutsinda') {
          const num = parseInt(val, 10);
          if (Number.isFinite(num) && num >= 0 && num <= 100) passMarkPercent = num;
        } else if (key === 'permanent' || key === 'ubudasibika') {
          isPermanent = /^(yes|true|1|yego)$/i.test(val);
        } else if (key === 'instructions' || key === 'amabwiriza') {
          instructions = val;
        }
        continue;
      }
      readingHeader = false;
    }
    contentLines.push(rawLine);
  }

  const blocks = splitIntoQuestionBlocks(contentLines);
  const questions: Question[] = [];

  for (const block of blocks) {
    if (block.length === 0) continue;

    // Extract prompt (first line, plus any leading continuation lines before options/answers/pairs)
    const firstParsed = parseExplicitTypeTag(cleanQuestionPrefix(block[0]));
    let explicitType = firstParsed.type;
    let points = firstParsed.points ?? 2;
    const promptParts: string[] = [firstParsed.cleaned];

    const optionLines: Array<{text: string; isStarred: boolean}> = [];
    const matchingLines: Array<{left: string; right: string}> = [];
    const gapAnswerLines: string[] = [];
    let answerLine = '';
    let sampleAnswer = '';

    for (let i = 1; i < block.length; i++) {
      const line = block[i].trim();
      if (!line) continue;

      const typeLineMatch = line.match(/^type\s*:\s*(.+)$/i);
      if (typeLineMatch) {
        const parsedTag = parseExplicitTypeTag(`[${typeLineMatch[1].trim()}]`);
        if (parsedTag.type) explicitType = parsedTag.type;
        continue;
      }

      const ptsLineMatch = line.match(/^(?:points|amanota)\s*:\s*(\d+(?:\.\d+)?)/i);
      if (ptsLineMatch) {
        const n = Number(ptsLineMatch[1]);
        if (Number.isFinite(n) && n > 0) points = Math.min(100, n);
        continue;
      }

      const gapMatch = line.match(/^(?:gap|blank|umwanya)\s*\d*\s*:\s*(.+)$/i);
      if (gapMatch) {
        gapAnswerLines.push(gapMatch[1].trim());
        continue;
      }

      const modelMatch = line.match(
        /^(?:model\s*answer|sample\s*answer|rubric|igisubizo\s*cy['’]icyitegererezo)\s*:\s*(.+)$/i,
      );
      if (modelMatch) {
        sampleAnswer = modelMatch[1].trim();
        continue;
      }

      const ansMatch = line.match(/^(?:answers?|correct(?:\s*answers?)?|igisubizo)\s*:\s*(.+)$/i);
      if (ansMatch) {
        answerLine = ansMatch[1].trim();
        continue;
      }

      // Matching pair detection: "Left <-> Right" or "Left -> Right" or "Left => Right"
      const pairMatch = line.match(/^(.+?)\s*(?:<->|->|=>|↔|→)\s*(.+)$/);
      if (pairMatch) {
        matchingLines.push({
          left: pairMatch[1].replace(/^\d+[.)]\s*/, '').trim(),
          right: pairMatch[2].trim(),
        });
        continue;
      }

      // Option detection: "*A. text", "[x] A. text", "A. text", "A) text", "*text"
      const optMatch = line.match(/^(\*|\[\s*[xX✓]\s*\]|\(\s*[xX✓]\s*\))?\s*([A-Fa-f])[.)]\s*(.+)$/);
      if (optMatch) {
        let text = optMatch[3].trim();
        let isStarred = Boolean(optMatch[1]);
        if (/\((?:correct|ukuri)\)\s*$/i.test(text)) {
          isStarred = true;
          text = text.replace(/\((?:correct|ukuri)\)\s*$/i, '').trim();
        }
        if (text) optionLines.push({text, isStarred});
        continue;
      }

      // Starred/bulleted option without letter prefix (e.g., "* Kigali" or "- Huye" inside an MCQ)
      if (optionLines.length > 0 && /^(\*|-|•)\s+/.test(line)) {
        const isStarred = line.startsWith('*');
        const text = line.replace(/^(\*|-|•)\s+/, '').trim();
        if (text) optionLines.push({text, isStarred});
        continue;
      }

      if (
        optionLines.length === 0 &&
        matchingLines.length === 0 &&
        gapAnswerLines.length === 0 &&
        !answerLine
      ) {
        promptParts.push(line);
      }
    }

    const prompt = promptParts.filter(Boolean).join('\n').trim();
    if (!prompt) continue;

    const id = `q-${crypto.randomUUID().slice(0, 8)}`;

    // 1. Matching
    if (explicitType === 'matching' || matchingLines.length >= 2) {
      const pairs: MatchingPair[] = matchingLines.map((p, idx) => ({
        id: `pair-${idx + 1}`,
        left: p.left,
        right: p.right,
      }));
      if (pairs.length >= 2) {
        questions.push({
          id,
          type: 'matching',
          prompt,
          options: [],
          correctIndex: 0,
          correctIndices: [],
          allowMultiple: false,
          matchingPairs: pairs,
          points,
        });
        continue;
      }
    }

    // 2. Fill in the Gaps
    if (explicitType === 'fill_gaps' || /_{2,}/.test(prompt) || gapAnswerLines.length > 0) {
      let gapAnswers = [...gapAnswerLines];
      if (gapAnswers.length === 0 && answerLine) {
        gapAnswers = answerLine
          .split(/[;,]/)
          .map((s) => s.trim())
          .filter(Boolean);
      }
      const blankCount = (prompt.match(/_{2,}/g) || []).length;
      if (gapAnswers.length === 0) {
        gapAnswers = Array.from({length: Math.max(1, blankCount)}, () => '');
      }
      questions.push({
        id,
        type: 'fill_gaps',
        prompt,
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        gapAnswers,
        points,
      });
      continue;
    }

    // 3. True / False
    const looksLikeTrueFalseOptions =
      optionLines.length === 2 &&
      /^(?:true|ni\s+ukuri|ukuri)/i.test(optionLines[0].text) &&
      /^(?:false|si\s+ukuri)/i.test(optionLines[1].text);

    const parsedTfFromAnswerLine = optionLines.length === 0 && answerLine ? parseTrueFalseAnswer(answerLine) : null;

    if (explicitType === 'true_false' || looksLikeTrueFalseOptions || parsedTfFromAnswerLine !== null) {
      let tfIndex: 0 | 1 = 0;
      if (parsedTfFromAnswerLine !== null) {
        tfIndex = parsedTfFromAnswerLine;
      } else if (optionLines.length === 2) {
        const starredIdx = optionLines.findIndex((o) => o.isStarred);
        if (starredIdx === 1) tfIndex = 1;
        else if (answerLine) {
          const fromLetter = answerLine.trim().toUpperCase();
          if (fromLetter === 'B') tfIndex = 1;
          else if (parseTrueFalseAnswer(answerLine) === 1) tfIndex = 1;
        }
      }
      questions.push({
        id,
        type: 'true_false',
        prompt,
        options: ['True', 'False'],
        correctIndex: tfIndex,
        correctIndices: [tfIndex],
        allowMultiple: false,
        points,
      });
      continue;
    }

    // 4. Single / Multiple Choice
    if (optionLines.length >= 2) {
      const options = optionLines.map((o) => o.text);
      const correctSet = new Set<number>();
      optionLines.forEach((o, idx) => {
        if (o.isStarred) correctSet.add(idx);
      });

      if (correctSet.size === 0 && answerLine) {
        const tokens = answerLine
          .split(/[,;\s]+/)
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean);
        for (const tok of tokens) {
          const cleanTok = tok.replace(/[.)]/g, '');
          if (/^[A-F]$/.test(cleanTok)) {
            const idx = cleanTok.charCodeAt(0) - 65;
            if (idx >= 0 && idx < options.length) correctSet.add(idx);
          } else if (/^\d+$/.test(cleanTok)) {
            const idx = Number(cleanTok) - 1;
            if (idx >= 0 && idx < options.length) correctSet.add(idx);
          }
        }
      }

      if (correctSet.size === 0) correctSet.add(0);
      const correctIndices = Array.from(correctSet).sort((a, b) => a - b);
      const allowMultiple = explicitType === 'multiple' || correctIndices.length > 1;

      questions.push({
        id,
        type: allowMultiple ? 'multiple' : 'single',
        prompt,
        options,
        correctIndex: correctIndices[0],
        correctIndices,
        allowMultiple,
        points,
      });
      continue;
    }

    // 5. Open-Ended (fallback when no options/gaps/matching)
    questions.push({
      id,
      type: 'open_ended',
      prompt,
      options: [],
      correctIndex: 0,
      correctIndices: [],
      allowMultiple: false,
      sampleAnswer: sampleAnswer || answerLine,
      points,
    });
  }

  if (questions.length === 0) {
    throw new Error(
      lang === 'en'
        ? 'No questions were detected in this Word (.docx) file. Number each question (1., 2., ...) or download the Word template.'
        : 'Nta bibazo byabonetse muri iyi dosiye ya Word (.docx). Nimero buri kibazo (1., 2., ...) cyangwa ukuremo urugero rwa Word.',
    );
  }

  if (!code) {
    const prefix =
      subject
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 4) || 'WORD';
    code = `${prefix}-${Math.floor(1000 + Math.random() * 9000)}`;
  }

  return {
    title,
    subject,
    code,
    instructions,
    durationMinutes,
    passMarkPercent,
    isPermanent,
    questions,
  };
}

function questionTypeTag(q: Question): string {
  const qType = q.type || (q.allowMultiple ? 'multiple' : 'single');
  switch (qType) {
    case 'single':
      return '[Single]';
    case 'multiple':
      return '[Multiple]';
    case 'true_false':
      return '[True/False]';
    case 'fill_gaps':
      return '[Fill in the Gaps]';
    case 'matching':
      return '[Matching]';
    case 'open_ended':
      return '[Open-Ended]';
  }
}

export async function buildExamWordBuffer(exam: Exam, lang: Lang): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      text: exam.title,
      heading: HeadingLevel.HEADING_1,
      spacing: {after: 160},
    }),
    new Paragraph({
      children: [new TextRun({text: `Title: ${exam.title}`})],
    }),
    new Paragraph({
      children: [new TextRun({text: `Subject: ${exam.subject}`})],
    }),
    new Paragraph({
      children: [new TextRun({text: `Code: ${exam.code}`})],
    }),
    new Paragraph({
      children: [new TextRun({text: `Duration: ${exam.durationMinutes}`})],
    }),
    new Paragraph({
      children: [new TextRun({text: `Pass Mark: ${exam.passMarkPercent}`})],
    }),
    new Paragraph({
      children: [new TextRun({text: `Permanent: ${exam.isPermanent ? 'Yes' : 'No'}`})],
    }),
  ];

  if (exam.instructions) {
    children.push(
      new Paragraph({
        children: [new TextRun({text: `Instructions: ${exam.instructions}`})],
        spacing: {after: 240},
      }),
    );
  } else {
    children.push(new Paragraph({text: ''}));
  }

  exam.questions.forEach((q, idx) => {
    const qType = q.type || (q.allowMultiple ? 'multiple' : 'single');
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `${idx + 1}. ${questionTypeTag(q)} [${q.points} pts] ${q.prompt}`,
            bold: true,
          }),
        ],
        spacing: {before: 180, after: 80},
      }),
    );

    if (qType === 'single' || qType === 'multiple') {
      const correctSet = new Set(
        Array.isArray(q.correctIndices) && q.correctIndices.length > 0
          ? q.correctIndices
          : [q.correctIndex],
      );
      q.options.forEach((opt, optIdx) => {
        const letter = String.fromCharCode(65 + optIdx);
        const prefix = correctSet.has(optIdx) ? '*' : '';
        children.push(
          new Paragraph({
            children: [new TextRun({text: `${prefix}${letter}. ${opt}`})],
          }),
        );
      });
    } else if (qType === 'true_false') {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `Answer: ${q.correctIndex === 1 ? 'False' : 'True'}`,
            }),
          ],
        }),
      );
    } else if (qType === 'fill_gaps') {
      (q.gapAnswers || []).forEach((ans, gIdx) => {
        children.push(
          new Paragraph({
            children: [new TextRun({text: `Gap ${gIdx + 1}: ${ans}`})],
          }),
        );
      });
    } else if (qType === 'matching') {
      (q.matchingPairs || []).forEach((pair) => {
        children.push(
          new Paragraph({
            children: [new TextRun({text: `${pair.left} <-> ${pair.right}`})],
          }),
        );
      });
    } else if (qType === 'open_ended') {
      if (q.sampleAnswer) {
        children.push(
          new Paragraph({
            children: [new TextRun({text: `Model Answer: ${q.sampleAnswer}`})],
          }),
        );
      } else {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text:
                  lang === 'en'
                    ? 'Model Answer: Graded manually by teacher'
                    : 'Model Answer: Ikibazo gikosorwa n’umwarimu',
              }),
            ],
          }),
        );
      }
    }

    children.push(new Paragraph({text: ''}));
  });

  const doc = new Document({
    sections: [{children}],
  });

  return Packer.toBuffer(doc);
}

export async function buildWordTemplateBuffer(lang: Lang): Promise<Buffer> {
  const sampleExam: Exam = {
    code: 'BIO-2026',
    title:
      lang === 'en'
        ? 'Biology Sample Examination (Word Template)'
        : 'Ikizamini cy’Ibinyabuzima (Urugero rwa Word)',
    subject: lang === 'en' ? 'Biology' : 'Ibinyabuzima',
    teacherName: 'Mwalimu Protais',
    instructions:
      lang === 'en'
        ? 'Answer every question carefully. Keep * before correct choices.'
        : 'Soma buri kibazo witonze. Shyira * imbere y’igisubizo cy’ukuri.',
    durationMinutes: 30,
    passMarkPercent: 70,
    isActive: true,
    isPermanent: true,
    allowRetake: true,
    showResultsImmediately: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    questions: [
      {
        id: 'tpl-1',
        type: 'single',
        prompt:
          lang === 'en'
            ? 'Which organelle is the powerhouse of the cell?'
            : 'Ni ikihe gice cy’ingirabuzimafatizo gitanga ingufu?',
        options: ['Nucleus', 'Mitochondria', 'Ribosome', 'Golgi body'],
        correctIndex: 1,
        correctIndices: [1],
        allowMultiple: false,
        points: 2,
      },
      {
        id: 'tpl-2',
        type: 'multiple',
        prompt:
          lang === 'en'
            ? 'Which two gases are directly involved in photosynthesis? (Select 2)'
            : 'Ni iyihe myuka ibiri igira uruhare muri photosynthesis?',
        options: ['Carbon dioxide', 'Nitrogen', 'Oxygen', 'Argon'],
        correctIndex: 0,
        correctIndices: [0, 2],
        allowMultiple: true,
        points: 4,
      },
      {
        id: 'tpl-3',
        type: 'true_false',
        prompt:
          lang === 'en'
            ? 'Plant cells contain chloroplasts for making food.'
            : 'Ingirabuzimafatizo z’ibimera zigira chloroplasts zikora ibiryo.',
        options: ['True', 'False'],
        correctIndex: 0,
        correctIndices: [0],
        allowMultiple: false,
        points: 2,
      },
      {
        id: 'tpl-4',
        type: 'fill_gaps',
        prompt:
          lang === 'en'
            ? 'The capital city of Rwanda is ___ and its currency is ___.'
            : 'Umurwa mukuru w’u Rwanda ni ___ naho ifaranga ryarwo ni ___.',
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        gapAnswers: ['Kigali', 'RWF|Franc'],
        points: 4,
      },
      {
        id: 'tpl-5',
        type: 'matching',
        prompt:
          lang === 'en'
            ? 'Match each organ with its primary function:'
            : 'Huza buri gice cy’umubiri n’akazi kacyo:',
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        matchingPairs: [
          {id: 'p1', left: 'Heart', right: 'Pumps blood'},
          {id: 'p2', left: 'Lungs', right: 'Gas exchange'},
          {id: 'p3', left: 'Kidneys', right: 'Filter blood'},
        ],
        points: 6,
      },
      {
        id: 'tpl-6',
        type: 'open_ended',
        prompt:
          lang === 'en'
            ? 'Explain why clean water is important for human health.'
            : 'Sobanura akamaro k’amazi meza ku buzima bw’umuntu.',
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        sampleAnswer:
          lang === 'en'
            ? 'Prevents waterborne diseases, supports hydration and digestion.'
            : 'Birinda indwara ziterwa n’umwanda kandi bigafasha umubiri gukora neza.',
        points: 5,
      },
    ],
  };

  return buildExamWordBuffer(sampleExam, lang);
}
