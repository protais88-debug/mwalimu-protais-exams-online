import crypto from 'crypto';
import dotenv from 'dotenv';
import express, {NextFunction, Request, Response} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import type {
  Exam,
  MatchingPair,
  ProctoringSummary,
  ProctoringViolation,
  PublicExamSummary,
  Question,
  QuestionType,
  StudentExamPaper,
  Submission,
  SubmissionAnswerDetail,
} from './src/types/exam.ts';
import {
  buildExamWordBuffer,
  buildWordTemplateBuffer,
  parseWordExamBuffer,
} from './wordExamUtils.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'exam_store.json');

interface StoreData {
  teacherPasscodeHash: string;
  tokenSecret: string;
  defaultPassMarkPercent?: number;
  enforceGlobalPassMark?: boolean;
  googleSiteVerification?: string;
  publicAppUrl?: string;
  exams: Exam[];
  submissions: Submission[];
}

function normalizePublicAppUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

function normalizeGoogleVerification(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let val = raw.trim();
  if (!val) return '';
  const metaMatch = val.match(/content\s*=\s*["']([^"']+)["']/i);
  if (metaMatch?.[1]) {
    val = metaMatch[1].trim();
  }
  const fileMatch = val.match(/(google[a-zA-Z0-9_-]+\.html)/i);
  if (fileMatch?.[1]) {
    return fileMatch[1].slice(0, 128);
  }
  return val.replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 128);
}

function hashPasscode(passcode: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscode(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualHex = crypto.scryptSync(passcode, salt, 64).toString('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(actualHex, 'hex');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function createInitialStore(): StoreData {
  const defaultPasscode = process.env.TEACHER_PASSCODE || 'PROTAIS2026';
  const tokenSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
  const now = new Date().toISOString();

  const sampleExams: Exam[] = [
    {
      code: 'MATH-2026',
      title: 'Ikizamini cy’Imibare — Igihembwe cya 1',
      subject: 'Imibare (Mathematics)',
      teacherName: 'Mwalimu Protais',
      instructions:
        'Soma buri kibazo witonze mbere yo guhitamo igisubizo cy’ukuri. Igihe cyo gukora ikizamini kirabaze; nugera ku musozo kanda Ohereza Ikizamini.',
      durationMinutes: 20,
      passMarkPercent: 70,
      isActive: true,
      allowRetake: true,
      showResultsImmediately: true,
      createdAt: now,
      updatedAt: now,
      questions: [
        {
          id: 'm-q1',
          prompt: 'Igiteranyo cya (3x + 5) iyo x = 4 kingana gite?',
          options: ['12', '17', '19', '23'],
          correctIndex: 1,
          points: 2,
        },
        {
          id: 'm-q2',
          prompt: 'Ubuso bw’urukiramende rufite uburebure bwa 12 cm n’ubugari bwa 5 cm ni bwingana iki?',
          options: ['17 cm²', '34 cm²', '60 cm²', '120 cm²'],
          correctIndex: 2,
          points: 2,
        },
        {
          id: 'm-q3',
          prompt: 'Niba 25% y’umubare ari 45, uwo mubare wose ni uwuhe?',
          options: ['135', '150', '180', '225'],
          correctIndex: 2,
          points: 2,
        },
        {
          id: 'm-q4',
          prompt: 'Igisubizo cy’iyi equation: 2y - 6 = 14 ni ikihe?',
          options: ['y = 4', 'y = 8', 'y = 10', 'y = 20'],
          correctIndex: 2,
          points: 2,
        },
        {
          id: 'm-q5',
          prompt: 'Urugero rw’inyabutatu (triangle) rufite impande zingana (equilateral) rugira imfuruka imwe ingana ite?',
          options: ['45°', '60°', '90°', '120°'],
          correctIndex: 1,
          points: 2,
        },
      ],
    },
    {
      code: 'ICT-2026',
      title: 'Ikoranabuhanga na Mudasobwa (ICT Foundations)',
      subject: 'Ikoranabuhanga (ICT)',
      teacherName: 'Mwalimu Protais',
      instructions:
        'Hitamo igisubizo kimwe cy’ukuri kuri buri kibazo cyerekeye imikorere ya mudasobwa na interineti.',
      durationMinutes: 15,
      passMarkPercent: 70,
      isActive: true,
      allowRetake: true,
      showResultsImmediately: true,
      createdAt: now,
      updatedAt: now,
      questions: [
        {
          id: 'ict-q1',
          prompt: 'Igice cya mudasobwa gikora imibare n’isesengura ryose (Brain of the computer) cyitwa iki?',
          options: ['RAM', 'CPU', 'Hard Disk', 'Monitor'],
          correctIndex: 1,
          points: 2,
        },
        {
          id: 'ict-q2',
          prompt: 'Ijambo HTTP rihagarariye iki mu ikoranabuhanga rya interineti?',
          options: [
            'HyperText Transfer Protocol',
            'High Tech Transmission Process',
            'Home Tool Transfer Program',
            'Hyperlink Terminal Text Path',
          ],
          correctIndex: 0,
          points: 2,
        },
        {
          id: 'ict-q3',
          prompt: 'Ni iyihe mibare ibiri gusa (Binary system) mudasobwa ikoresha mu kubika amakuru?',
          options: ['1 na 2', '0 na 1', '0 na 9', '1 na 10'],
          correctIndex: 1,
          points: 2,
        },
        {
          id: 'ict-q4',
          prompt: 'Kilobyte imwe (1 KB) ingana n’ama-Bytes angahe mu buryo bwa binary?',
          options: ['100 Bytes', '512 Bytes', '1000 Bytes', '1024 Bytes'],
          correctIndex: 3,
          points: 2,
        },
        {
          id: 'ict-q5',
          prompt: 'Mu mutekano wa mudasobwa, icyitwa "Phishing" kivuga iki?',
          options: [
            'Gukora backup y’amakuru',
            'Kubeshya abantu kugira ngo batange amakuru yabo y’ibanga',
            'Kuvugurura porogaramu ya mudasobwa',
            'Kongera umuvuduko wa interineti',
          ],
          correctIndex: 1,
          points: 2,
        },
      ],
    },
  ];

  const sampleSubmissions: Submission[] = [
    {
      id: 'sub-demo-1',
      examCode: 'MATH-2026',
      examTitle: 'Ikizamini cy’Imibare — Igihembwe cya 1',
      studentName: 'Aline Mukamana',
      score: 8,
      totalPoints: 10,
      percentage: 80,
      passed: true,
      timeSpentSeconds: 425,
      submittedAt: now,
      details: [],
    },
    {
      id: 'sub-demo-2',
      examCode: 'ICT-2026',
      examTitle: 'Ikoranabuhanga na Mudasobwa (ICT Foundations)',
      studentName: 'Eric Niyonzima',
      score: 10,
      totalPoints: 10,
      percentage: 100,
      passed: true,
      timeSpentSeconds: 312,
      submittedAt: now,
      details: [],
    },
  ];

  return {
    teacherPasscodeHash: hashPasscode(defaultPasscode),
    tokenSecret,
    defaultPassMarkPercent: 70,
    enforceGlobalPassMark: true,
    exams: sampleExams,
    submissions: sampleSubmissions,
  };
}

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(STORE_FILE)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    if (!parsed.teacherPasscodeHash || !parsed.tokenSecret || !Array.isArray(parsed.exams)) {
      throw new Error('Invalid store format');
    }
    if (!Array.isArray(parsed.submissions)) {
      parsed.submissions = [];
    }
    if (typeof parsed.defaultPassMarkPercent !== 'number' || !Number.isFinite(parsed.defaultPassMarkPercent)) {
      parsed.defaultPassMarkPercent = 70;
    }
    if (typeof parsed.enforceGlobalPassMark !== 'boolean') {
      parsed.enforceGlobalPassMark = true;
    }
    return parsed;
  } catch {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
}

function saveStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function normalizeExamCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function signTeacherToken(secret: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'teacher',
      iat: Date.now(),
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyTeacherToken(token: string, secret: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'teacher' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function getEffectivePassMark(exam: Exam, store: StoreData): number {
  const globalMark =
    typeof store.defaultPassMarkPercent === 'number' && Number.isFinite(store.defaultPassMarkPercent)
      ? Math.max(0, Math.min(100, store.defaultPassMarkPercent))
      : 70;
  return store.enforceGlobalPassMark !== false ? globalMark : exam.passMarkPercent;
}

function toPublicSummary(exam: Exam, store: StoreData): PublicExamSummary {
  return {
    code: exam.code,
    title: exam.title,
    subject: exam.subject,
    teacherName: exam.teacherName,
    durationMinutes: exam.durationMinutes,
    passMarkPercent: getEffectivePassMark(exam, store),
    questionCount: exam.questions.length,
    totalPoints: exam.questions.reduce((acc, q) => acc + (q.points || 1), 0),
    isActive: exam.isActive,
    requireCamera: exam.requireCamera !== false,
    lockBrowserTab: exam.lockBrowserTab !== false,
  };
}

function getQuestionType(q: Partial<Question>): QuestionType {
  if (
    q.type === 'single' ||
    q.type === 'multiple' ||
    q.type === 'true_false' ||
    q.type === 'fill_gaps' ||
    q.type === 'matching' ||
    q.type === 'open_ended'
  ) {
    return q.type;
  }
  return q.allowMultiple ? 'multiple' : 'single';
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeTextAnswer(val: string): string {
  return val.trim().replace(/\s+/g, ' ').toLowerCase();
}

function toStudentPaper(exam: Exam, store: StoreData): StudentExamPaper {
  const maxTabSwitches =
    typeof exam.maxTabSwitches === 'number' && Number.isFinite(exam.maxTabSwitches)
      ? Math.max(1, Math.min(5, Math.round(exam.maxTabSwitches)))
      : 2;
  return {
    code: exam.code,
    title: exam.title,
    subject: exam.subject,
    teacherName: exam.teacherName,
    instructions: exam.instructions,
    durationMinutes: exam.durationMinutes,
    passMarkPercent: getEffectivePassMark(exam, store),
    showResultsImmediately: exam.showResultsImmediately,
    requireCamera: exam.requireCamera !== false,
    lockBrowserTab: exam.lockBrowserTab !== false,
    maxTabSwitches,
    totalPoints: exam.questions.reduce((acc, q) => acc + (q.points || 1), 0),
    questions: exam.questions.map((q) => {
      const qType = getQuestionType(q);
      if (qType === 'fill_gaps') {
        return {
          id: q.id,
          type: 'fill_gaps',
          prompt: q.prompt,
          options: [],
          allowMultiple: false,
          gapCount: q.gapAnswers && q.gapAnswers.length > 0 ? q.gapAnswers.length : 1,
          points: q.points || 1,
        };
      }
      if (qType === 'matching') {
        const pairs = q.matchingPairs || [];
        return {
          id: q.id,
          type: 'matching',
          prompt: q.prompt,
          options: [],
          allowMultiple: false,
          matchingLeft: pairs.map((p) => p.left),
          matchingRightOptions: shuffleArray(pairs.map((p) => p.right)),
          points: q.points || 1,
        };
      }
      if (qType === 'open_ended') {
        return {
          id: q.id,
          type: 'open_ended',
          prompt: q.prompt,
          options: [],
          allowMultiple: false,
          points: q.points || 1,
        };
      }
      if (qType === 'true_false') {
        return {
          id: q.id,
          type: 'true_false',
          prompt: q.prompt,
          options: ['True', 'False'],
          allowMultiple: false,
          points: q.points || 1,
        };
      }
      return {
        id: q.id,
        type: qType,
        prompt: q.prompt,
        options: q.options,
        allowMultiple: qType === 'multiple',
        points: q.points || 1,
      };
    }),
  };
}

type Lang = 'rw' | 'en';

function getLang(req: Request): Lang {
  return req.headers['x-lang'] === 'en' ? 'en' : 'rw';
}

function validateQuestions(rawQuestions: unknown, lang: Lang): Question[] {
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) {
    throw new Error(
      lang === 'en'
        ? 'An exam must have at least one question.'
        : 'Ikizamini kigomba kugira nibura ikibazo kimwe.',
    );
  }
  return rawQuestions.map((item, idx) => {
    const q = item as Partial<Question>;
    const prompt = typeof q.prompt === 'string' ? q.prompt.trim() : '';
    if (!prompt) {
      throw new Error(
        lang === 'en'
          ? `Question ${idx + 1} is missing prompt text.`
          : `Ikibazo cya ${idx + 1} ntabwo gifite umwandiko.`,
      );
    }

    const qType = getQuestionType(q);
    const id =
      typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q-${crypto.randomUUID().slice(0, 8)}`;
    const rawPts = Number(q.points);
    const points = Number.isFinite(rawPts) && rawPts > 0 ? Math.min(rawPts, 100) : 1;

    if (qType === 'fill_gaps') {
      const gapAnswers = Array.isArray(q.gapAnswers)
        ? q.gapAnswers.map((ans) => (typeof ans === 'string' ? ans.trim() : '')).filter(Boolean)
        : [];
      if (gapAnswers.length === 0) {
        throw new Error(
          lang === 'en'
            ? `Question ${idx + 1} (Fill in the Gaps) must have at least 1 answer.`
            : `Ikibazo cya ${idx + 1} (Uzuza imyanya) kigomba kugira nibura igisubizo 1.`,
        );
      }
      return {
        id,
        type: 'fill_gaps',
        prompt,
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        gapAnswers,
        points,
      };
    }

    if (qType === 'matching') {
      const matchingPairs: MatchingPair[] = Array.isArray(q.matchingPairs)
        ? q.matchingPairs
            .map((pair, pIdx) => ({
              id:
                typeof pair?.id === 'string' && pair.id.trim()
                  ? pair.id.trim()
                  : `pair-${pIdx + 1}`,
              left: typeof pair?.left === 'string' ? pair.left.trim() : '',
              right: typeof pair?.right === 'string' ? pair.right.trim() : '',
            }))
            .filter((p) => p.left.length > 0 && p.right.length > 0)
        : [];
      if (matchingPairs.length < 2) {
        throw new Error(
          lang === 'en'
            ? `Question ${idx + 1} (Matching) must have at least 2 complete pairs.`
            : `Ikibazo cya ${idx + 1} (Guhuza) kigomba kugira nibura ibice 2 byuzuye.`,
        );
      }
      return {
        id,
        type: 'matching',
        prompt,
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        matchingPairs,
        points,
      };
    }

    if (qType === 'open_ended') {
      const sampleAnswer = typeof q.sampleAnswer === 'string' ? q.sampleAnswer.trim() : '';
      return {
        id,
        type: 'open_ended',
        prompt,
        options: [],
        correctIndex: 0,
        correctIndices: [],
        allowMultiple: false,
        sampleAnswer,
        points,
      };
    }

    if (qType === 'true_false') {
      const single = Number(q.correctIndex);
      if (single !== 0 && single !== 1) {
        throw new Error(
          lang === 'en'
            ? `Please select True or False for question ${idx + 1}.`
            : `Hitamo Ni Ukuri cyangwa Si Ukuri ku kibazo cya ${idx + 1}.`,
        );
      }
      return {
        id,
        type: 'true_false',
        prompt,
        options: ['True', 'False'],
        correctIndex: single,
        correctIndices: [single],
        allowMultiple: false,
        points,
      };
    }

    const options = Array.isArray(q.options)
      ? q.options.map((opt) => (typeof opt === 'string' ? opt.trim() : '')).filter(Boolean)
      : [];
    if (options.length < 2) {
      throw new Error(
        lang === 'en'
          ? `Question ${idx + 1} must have at least 2 options.`
          : `Ikibazo cya ${idx + 1} kigomba kugira nibura amahitamo 2.`,
      );
    }

    const allowMultiple = qType === 'multiple';
    let correctIndices: number[] = [];
    if (allowMultiple) {
      const rawList = Array.isArray(q.correctIndices) ? q.correctIndices : [];
      correctIndices = Array.from(
        new Set(
          rawList
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < options.length),
        ),
      ).sort((a, b) => a - b);
      if (correctIndices.length === 0) {
        throw new Error(
          lang === 'en'
            ? `Please select at least one correct answer for question ${idx + 1}.`
            : `Hitamo nibura igisubizo kimwe cy'ukuri ku kibazo cya ${idx + 1}.`,
        );
      }
    } else {
      const single = Number(q.correctIndex);
      if (!Number.isInteger(single) || single < 0 || single >= options.length) {
        throw new Error(
          lang === 'en'
            ? `Please select the correct answer for question ${idx + 1}.`
            : `Hitamo igisubizo cy'ukuri ku kibazo cya ${idx + 1}.`,
        );
      }
      correctIndices = [single];
    }

    return {
      id,
      type: allowMultiple ? 'multiple' : 'single',
      prompt,
      options,
      correctIndex: correctIndices[0],
      correctIndices,
      allowMultiple,
      points,
    };
  });
}

async function startServer() {
  ensureStore();
  const app = express();
  app.use(express.json({limit: '10mb'}));

  const requireTeacher = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const store = ensureStore();
    const lang = getLang(req);
    if (!token || !verifyTeacherToken(token, store.tokenSecret)) {
      res.status(401).json({
        error:
          lang === 'en'
            ? 'Unauthorized. Sign in as teacher using your passcode.'
            : 'Unauthorized. Injira nk’umwarimu ukoresheje ijambo ry’ibanga.',
      });
      return;
    }
    next();
  };

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // Public summaries of active exams (no questions or answer keys exposed)
  app.get('/api/exams/public', (_req, res) => {
    const store = ensureStore();
    const activeExams = store.exams.filter((e) => e.isActive).map((e) => toPublicSummary(e, store));
    res.json({exams: activeExams});
  });

  // Student entry using Amazina (studentName) + Exam Code (examCode)
  app.post('/api/exams/enter', (req, res) => {
    const lang = getLang(req);
    const rawName = typeof req.body?.studentName === 'string' ? req.body.studentName.trim() : '';
    const rawCode = typeof req.body?.examCode === 'string' ? req.body.examCode : '';
    const code = normalizeExamCode(rawCode);

    if (rawName.length < 2) {
      res.status(400).json({
        error:
          lang === 'en'
            ? 'Enter your full name (at least 2 characters).'
            : 'Andika amazina yawe yose (nibura inyuguti 2).',
      });
      return;
    }
    if (!code) {
      res.status(400).json({
        error: lang === 'en' ? 'Enter the Exam Code.' : 'Andika Exam Code y’ikizamini.',
      });
      return;
    }

    const store = ensureStore();
    const exam = store.exams.find((e) => e.code === code);
    if (!exam) {
      res.status(404).json({
        error:
          lang === 'en'
            ? `Exam Code "${code}" was not found. Please check the code provided by your teacher.`
            : `Exam Code "${code}" ntiyabonetse. Ongera ugenzure code yatanzwe n’umwarimu.`,
      });
      return;
    }
    if (!exam.isActive) {
      res.status(403).json({
        error:
          lang === 'en'
            ? `Exam "${code}" is currently closed. Please contact Mwalimu Protais.`
            : `Ikizamini "${code}" kirafunze ubu. Baza Mwalimu Protais.`,
      });
      return;
    }
    if (!exam.allowRetake) {
      const existing = store.submissions.find(
        (s) => s.examCode === code && s.studentName.toLowerCase() === rawName.toLowerCase(),
      );
      if (existing) {
        res.json({
          status: 'already_submitted',
          previousSubmission: existing,
        });
        return;
      }
    }

    res.json({
      status: 'ready',
      exam: toStudentPaper(exam, store),
    });
  });

  // Grade and save student submission
  app.post('/api/submissions', (req, res) => {
    const lang = getLang(req);
    const studentName = typeof req.body?.studentName === 'string' ? req.body.studentName.trim() : '';
    const code = normalizeExamCode(typeof req.body?.examCode === 'string' ? req.body.examCode : '');
    const answers = (req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {}) as Record<
      string,
      unknown
    >;
    const timeSpentSeconds = Math.max(0, Math.round(Number(req.body?.timeSpentSeconds) || 0));

    if (studentName.length < 2 || !code) {
      res.status(400).json({
        error:
          lang === 'en'
            ? 'Student name and Exam Code are required.'
            : 'Amazina na Exam Code birakenewe.',
      });
      return;
    }

    const store = ensureStore();
    const exam = store.exams.find((e) => e.code === code);
    if (!exam) {
      res.status(404).json({
        error: lang === 'en' ? 'Exam not found.' : 'Ikizamini nticyabonetse.',
      });
      return;
    }

    let score = 0;
    let totalPoints = 0;
    const details: SubmissionAnswerDetail[] = exam.questions.map((q) => {
      const pts = q.points || 1;
      totalPoints += pts;
      const rawChoice = answers[q.id];
      const qType = getQuestionType(q);

      if (qType === 'fill_gaps') {
        const expectedGaps = q.gapAnswers || [];
        const rawArr = Array.isArray(rawChoice) ? rawChoice : [];
        const studentGapAnswers = expectedGaps.map((_, idx) =>
          typeof rawArr[idx] === 'string' ? rawArr[idx].trim() : String(rawArr[idx] ?? '').trim(),
        );
        let correctCount = 0;
        expectedGaps.forEach((expectedSpec, idx) => {
          const acceptedVariants = expectedSpec
            .split('|')
            .map(normalizeTextAnswer)
            .filter(Boolean);
          const studentNorm = normalizeTextAnswer(studentGapAnswers[idx] || '');
          if (studentNorm && acceptedVariants.includes(studentNorm)) {
            correctCount += 1;
          }
        });
        const isCorrect = expectedGaps.length > 0 && correctCount === expectedGaps.length;
        const pointsEarned = isCorrect
          ? pts
          : expectedGaps.length > 0
            ? Math.round((correctCount / expectedGaps.length) * pts * 10) / 10
            : 0;
        score += pointsEarned;

        return {
          questionId: q.id,
          questionType: 'fill_gaps',
          prompt: q.prompt,
          options: [],
          selectedIndex: null,
          correctIndex: 0,
          gapAnswers: expectedGaps,
          studentGapAnswers,
          isCorrect,
          pointsEarned,
          maxPoints: pts,
        };
      }

      if (qType === 'matching') {
        const pairs = q.matchingPairs || [];
        const rawArr = Array.isArray(rawChoice) ? rawChoice : [];
        const studentMatches = pairs.map((_, idx) =>
          typeof rawArr[idx] === 'string' ? rawArr[idx].trim() : String(rawArr[idx] ?? '').trim(),
        );
        let correctCount = 0;
        pairs.forEach((pair, idx) => {
          if (
            normalizeTextAnswer(studentMatches[idx] || '') === normalizeTextAnswer(pair.right)
          ) {
            correctCount += 1;
          }
        });
        const isCorrect = pairs.length > 0 && correctCount === pairs.length;
        const pointsEarned = isCorrect
          ? pts
          : pairs.length > 0
            ? Math.round((correctCount / pairs.length) * pts * 10) / 10
            : 0;
        score += pointsEarned;

        return {
          questionId: q.id,
          questionType: 'matching',
          prompt: q.prompt,
          options: [],
          selectedIndex: null,
          correctIndex: 0,
          matchingPairs: pairs,
          studentMatches,
          isCorrect,
          pointsEarned,
          maxPoints: pts,
        };
      }

      if (qType === 'open_ended') {
        const openEndedText = typeof rawChoice === 'string' ? rawChoice.trim() : '';
        return {
          questionId: q.id,
          questionType: 'open_ended',
          prompt: q.prompt,
          options: [],
          selectedIndex: null,
          correctIndex: 0,
          openEndedText,
          sampleAnswer: q.sampleAnswer || '',
          needsManualGrading: true,
          isCorrect: false,
          pointsEarned: 0,
          maxPoints: pts,
        };
      }

      const effectiveOptions =
        qType === 'true_false' && (!Array.isArray(q.options) || q.options.length < 2)
          ? ['True', 'False']
          : q.options;

      const rawList = Array.isArray(rawChoice)
        ? rawChoice
        : typeof rawChoice === 'number'
          ? [rawChoice]
          : [];
      const selectedIndices = Array.from(
        new Set(
          rawList
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n >= 0 && n < effectiveOptions.length),
        ),
      ).sort((a, b) => a - b);

      const allowMultiple = qType === 'multiple';
      const expectedIndices = allowMultiple
        ? Array.from(
            new Set(
              (Array.isArray(q.correctIndices) && q.correctIndices.length > 0
                ? q.correctIndices
                : [q.correctIndex]
              ).filter((n) => Number.isInteger(n) && n >= 0 && n < effectiveOptions.length),
            ),
          ).sort((a, b) => a - b)
        : [q.correctIndex];

      const effectiveSelected = allowMultiple
        ? selectedIndices
        : selectedIndices.length > 0
          ? [selectedIndices[0]]
          : [];

      const isCorrect =
        effectiveSelected.length === expectedIndices.length &&
        expectedIndices.every((val, i) => effectiveSelected[i] === val);

      const pointsEarned = isCorrect ? pts : 0;
      score += pointsEarned;

      return {
        questionId: q.id,
        questionType: qType,
        prompt: q.prompt,
        options: effectiveOptions,
        selectedIndex: effectiveSelected.length > 0 ? effectiveSelected[0] : null,
        selectedIndices: effectiveSelected,
        correctIndex: expectedIndices[0] ?? q.correctIndex,
        correctIndices: expectedIndices,
        allowMultiple,
        isCorrect,
        pointsEarned,
        maxPoints: pts,
      };
    });

    score = Math.round(score * 10) / 10;
    const percentage = totalPoints > 0 ? Math.round((score / totalPoints) * 100) : 0;
    const effectivePassMark = getEffectivePassMark(exam, store);
    const passed = percentage >= effectivePassMark;
    const hasPendingManualGrading = details.some((d) => Boolean(d.needsManualGrading));

    const rawProc = req.body?.proctoring as Partial<ProctoringSummary> | undefined;
    let proctoring: ProctoringSummary | undefined;
    if (rawProc && typeof rawProc === 'object') {
      const allowedViolationTypes = new Set([
        'tab_switch',
        'window_blur',
        'fullscreen_exit',
        'camera_lost',
        'copy_attempt',
      ]);
      const violations: ProctoringViolation[] = Array.isArray(rawProc.violations)
        ? rawProc.violations
            .filter(
              (v): v is ProctoringViolation =>
                Boolean(v) &&
                typeof v.type === 'string' &&
                allowedViolationTypes.has(v.type) &&
                typeof v.timestamp === 'string',
            )
            .slice(0, 30)
        : [];
      const snapshots = Array.isArray(rawProc.snapshots)
        ? rawProc.snapshots
            .filter(
              (s): s is string =>
                typeof s === 'string' &&
                s.startsWith('data:image/jpeg;base64,') &&
                s.length <= 80000,
            )
            .slice(0, 4)
        : [];
      proctoring = {
        cameraRequired: Boolean(rawProc.cameraRequired),
        cameraActive: Boolean(rawProc.cameraActive),
        tabLockEnabled: Boolean(rawProc.tabLockEnabled),
        tabSwitchCount: Math.max(0, Math.round(Number(rawProc.tabSwitchCount) || 0)),
        fullscreenExitCount: Math.max(0, Math.round(Number(rawProc.fullscreenExitCount) || 0)),
        copyAttemptCount: Math.max(0, Math.round(Number(rawProc.copyAttemptCount) || 0)),
        autoSubmittedReason:
          typeof rawProc.autoSubmittedReason === 'string'
            ? rawProc.autoSubmittedReason.trim().slice(0, 200)
            : undefined,
        violations,
        snapshots,
      };
    }

    const submission: Submission = {
      id: `sub-${crypto.randomUUID().slice(0, 10)}`,
      examCode: exam.code,
      examTitle: exam.title,
      studentName,
      score,
      totalPoints,
      percentage,
      passed,
      hasPendingManualGrading,
      timeSpentSeconds,
      submittedAt: new Date().toISOString(),
      proctoring,
      details,
    };

    store.submissions.unshift(submission);
    saveStore(store);

    const responseSubmission: Submission = exam.showResultsImmediately
      ? submission
      : {
          ...submission,
          details: [],
        };

    res.status(201).json({
      submission: responseSubmission,
      showResultsImmediately: exam.showResultsImmediately,
      passMarkPercent: effectivePassMark,
    });
  });

  // Teacher auth
  app.post('/api/teacher/auth', (req, res) => {
    const lang = getLang(req);
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    const store = ensureStore();
    if (!passcode || !verifyPasscode(passcode, store.teacherPasscodeHash)) {
      res.status(401).json({
        error:
          lang === 'en'
            ? 'Incorrect teacher passcode.'
            : 'Ijambo ry’ibanga ry’umwarimu si ryo.',
      });
      return;
    }
    const token = signTeacherToken(store.tokenSecret);
    res.json({token});
  });

  // Teacher: verify session
  app.get('/api/teacher/me', requireTeacher, (_req, res) => {
    res.json({authenticated: true});
  });

  // Teacher: list all exams (with full questions & answers)
  app.get('/api/teacher/exams', requireTeacher, (_req, res) => {
    const store = ensureStore();
    res.json({exams: store.exams});
  });

  // Teacher: create a new exam
  app.post('/api/teacher/exams', requireTeacher, (req, res) => {
    const lang = getLang(req);
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
      const teacherName =
        typeof req.body?.teacherName === 'string' && req.body.teacherName.trim()
          ? req.body.teacherName.trim()
          : 'Mwalimu Protais';
      const instructions = typeof req.body?.instructions === 'string' ? req.body.instructions.trim() : '';
      const code = normalizeExamCode(typeof req.body?.code === 'string' ? req.body.code : '');
      const store = ensureStore();
      const durationMinutes = Math.max(1, Math.min(300, Number(req.body?.durationMinutes) || 30));
      const rawPassMark = Number(req.body?.passMarkPercent);
      const passMarkPercent = Number.isFinite(rawPassMark)
        ? Math.max(0, Math.min(100, rawPassMark))
        : store.defaultPassMarkPercent ?? 70;
      const isActive = req.body?.isActive !== false;
      const isPermanent = Boolean(req.body?.isPermanent);
      const allowRetake = req.body?.allowRetake !== false;
      const showResultsImmediately = req.body?.showResultsImmediately !== false;
      const requireCamera = req.body?.requireCamera !== false;
      const lockBrowserTab = req.body?.lockBrowserTab !== false;
      const rawMaxSwitches = Number(req.body?.maxTabSwitches);
      const maxTabSwitches = Number.isFinite(rawMaxSwitches)
        ? Math.max(1, Math.min(5, Math.round(rawMaxSwitches)))
        : 2;

      if (!title || !subject || !code) {
        res.status(400).json({
          error:
            lang === 'en'
              ? 'Exam title, subject, and Exam Code are required.'
              : 'Umutwe w’ikizamini, isomo, na Exam Code birakenewe.',
        });
        return;
      }

      const questions = validateQuestions(req.body?.questions, lang);
      if (store.exams.some((e) => e.code === code)) {
        res.status(409).json({
          error:
            lang === 'en'
              ? `Exam Code "${code}" already exists. Please choose another code.`
              : `Exam Code "${code}" isanzwe ikoreshwa. Hitamo indi code.`,
        });
        return;
      }

      const now = new Date().toISOString();
      const exam: Exam = {
        code,
        title,
        subject,
        teacherName,
        instructions,
        durationMinutes,
        passMarkPercent,
        isActive,
        isPermanent,
        allowRetake,
        showResultsImmediately,
        requireCamera,
        lockBrowserTab,
        maxTabSwitches,
        questions,
        createdAt: now,
        updatedAt: now,
      };

      store.exams.unshift(exam);
      saveStore(store);
      res.status(201).json({exam});
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : lang === 'en'
              ? 'Error saving exam.'
              : 'Ikosa mu kubika ikizamini.',
      });
    }
  });

  // Teacher: download ready-to-edit Word (.docx) template
  app.get('/api/teacher/exams/word-template', requireTeacher, async (req, res) => {
    try {
      const queryLang = req.query.lang === 'en' ? 'en' : req.query.lang === 'rw' ? 'rw' : getLang(req);
      const buffer = await buildWordTemplateBuffer(queryLang);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="Mwalimu-Protais-Exam-Template.docx"',
      );
      res.send(buffer);
    } catch {
      res.status(500).json({error: 'Failed to generate Word template.'});
    }
  });

  // Teacher: parse uploaded Microsoft Word (.docx) document into exam structure
  app.post('/api/teacher/exams/import-word', requireTeacher, async (req, res) => {
    const lang = getLang(req);
    try {
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : 'exam.docx';
      const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
      if (!fileBase64) {
        res.status(400).json({
          error:
            lang === 'en'
              ? 'No Word file data received.'
              : 'Nta dosiye ya Word yakiriwe.',
        });
        return;
      }
      if (/\.doc$/i.test(fileName)) {
        res.status(400).json({
          error:
            lang === 'en'
              ? 'Legacy .doc format is not supported. Please open in Microsoft Word and Save As .docx.'
              : 'Ubwoko bwa .doc bushaje ntibwemewe. Bika dosiye muri Microsoft Word nka .docx.',
        });
        return;
      }

      const buffer = Buffer.from(fileBase64, 'base64');
      const parsedExam = await parseWordExamBuffer(buffer, fileName, lang);
      res.json({
        exam: parsedExam,
        questionCount: parsedExam.questions.length,
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : lang === 'en'
              ? 'Failed to parse Microsoft Word (.docx) document.'
              : 'Ntibishobotse gusoma dosiye ya Microsoft Word (.docx).',
      });
    }
  });

  // Teacher: export an exam as a permanent Microsoft Word (.docx) document
  app.get('/api/teacher/exams/:code/export-word', requireTeacher, async (req, res) => {
    const lang = getLang(req);
    try {
      const targetCode = normalizeExamCode(req.params.code);
      const store = ensureStore();
      const exam = store.exams.find((e) => e.code === targetCode);
      if (!exam) {
        res.status(404).json({
          error: lang === 'en' ? 'Exam not found.' : 'Ikizamini nticyabonetse.',
        });
        return;
      }
      const buffer = await buildExamWordBuffer(exam, lang);
      const safeName = `${exam.code}-${exam.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}`.slice(0, 60);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}.docx"`);
      res.send(buffer);
    } catch {
      res.status(500).json({
        error:
          lang === 'en'
            ? 'Failed to export exam as Word document.'
            : 'Ntibishobotse kubika ikizamini nka Word.',
      });
    }
  });

  // Teacher: update existing exam
  app.put('/api/teacher/exams/:code', requireTeacher, (req, res) => {
    const lang = getLang(req);
    try {
      const targetCode = normalizeExamCode(req.params.code);
      const store = ensureStore();
      const index = store.exams.findIndex((e) => e.code === targetCode);
      if (index === -1) {
        res.status(404).json({
          error: lang === 'en' ? 'Exam not found.' : 'Ikizamini nticyabonetse.',
        });
        return;
      }

      const existing = store.exams[index];
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : existing.title;
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : existing.subject;
      const teacherName =
        typeof req.body?.teacherName === 'string' && req.body.teacherName.trim()
          ? req.body.teacherName.trim()
          : existing.teacherName;
      const instructions =
        typeof req.body?.instructions === 'string' ? req.body.instructions.trim() : existing.instructions;
      const durationMinutes =
        req.body?.durationMinutes !== undefined
          ? Math.max(1, Math.min(300, Number(req.body.durationMinutes) || 30))
          : existing.durationMinutes;
      const rawPassMark = Number(req.body?.passMarkPercent);
      const passMarkPercent =
        req.body?.passMarkPercent !== undefined && Number.isFinite(rawPassMark)
          ? Math.max(0, Math.min(100, rawPassMark))
          : existing.passMarkPercent;
      const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : existing.isActive;
      const isPermanent =
        typeof req.body?.isPermanent === 'boolean' ? req.body.isPermanent : Boolean(existing.isPermanent);
      const allowRetake = typeof req.body?.allowRetake === 'boolean' ? req.body.allowRetake : existing.allowRetake;
      const showResultsImmediately =
        typeof req.body?.showResultsImmediately === 'boolean'
          ? req.body.showResultsImmediately
          : existing.showResultsImmediately;
      const requireCamera =
        typeof req.body?.requireCamera === 'boolean'
          ? req.body.requireCamera
          : existing.requireCamera !== false;
      const lockBrowserTab =
        typeof req.body?.lockBrowserTab === 'boolean'
          ? req.body.lockBrowserTab
          : existing.lockBrowserTab !== false;
      const rawMaxSwitches = Number(req.body?.maxTabSwitches);
      const maxTabSwitches =
        req.body?.maxTabSwitches !== undefined && Number.isFinite(rawMaxSwitches)
          ? Math.max(1, Math.min(5, Math.round(rawMaxSwitches)))
          : existing.maxTabSwitches ?? 2;
      const questions = req.body?.questions ? validateQuestions(req.body.questions, lang) : existing.questions;

      const updated: Exam = {
        ...existing,
        title,
        subject,
        teacherName,
        instructions,
        durationMinutes,
        passMarkPercent,
        isActive,
        isPermanent,
        allowRetake,
        showResultsImmediately,
        requireCamera,
        lockBrowserTab,
        maxTabSwitches,
        questions,
        updatedAt: new Date().toISOString(),
      };

      store.exams[index] = updated;
      saveStore(store);
      res.json({exam: updated});
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : lang === 'en'
              ? 'Error updating exam.'
              : 'Ikosa mu kuvugurura ikizamini.',
      });
    }
  });

  // Teacher: delete exam
  app.delete('/api/teacher/exams/:code', requireTeacher, (req, res) => {
    const lang = getLang(req);
    const targetCode = normalizeExamCode(req.params.code);
    const store = ensureStore();
    const targetExam = store.exams.find((e) => e.code === targetCode);
    if (!targetExam) {
      res.status(404).json({
        error: lang === 'en' ? 'Exam not found.' : 'Ikizamini nticyabonetse.',
      });
      return;
    }
    if (targetExam.isPermanent) {
      res.status(403).json({
        error:
          lang === 'en'
            ? 'Permanent exams are protected from deletion. Unlock Permanent status first.'
            : 'Ikizamini gihoraho ntigisibika. Banza ukureho ubudasibika.',
      });
      return;
    }
    store.exams = store.exams.filter((e) => e.code !== targetCode);
    saveStore(store);
    res.json({ok: true});
  });

  // Teacher: list all submissions
  app.get('/api/teacher/submissions', requireTeacher, (_req, res) => {
    const store = ensureStore();
    res.json({submissions: store.submissions});
  });

  // Teacher: delete a submission
  app.delete('/api/teacher/submissions/:id', requireTeacher, (req, res) => {
    const lang = getLang(req);
    const store = ensureStore();
    const nextSubs = store.submissions.filter((s) => s.id !== req.params.id);
    if (nextSubs.length === store.submissions.length) {
      res.status(404).json({
        error: lang === 'en' ? 'Submission not found.' : 'Igisubizo nticyabonetse.',
      });
      return;
    }
    store.submissions = nextSubs;
    saveStore(store);
    res.json({ok: true});
  });

  // Teacher: manually grade open-ended questions in a submission
  app.put('/api/teacher/submissions/:id/grade', requireTeacher, (req, res) => {
    const lang = getLang(req);
    const store = ensureStore();
    const subIdx = store.submissions.findIndex((s) => s.id === req.params.id);
    if (subIdx === -1) {
      res.status(404).json({
        error: lang === 'en' ? 'Submission not found.' : 'Igisubizo nticyabonetse.',
      });
      return;
    }

    const gradesInput =
      req.body?.grades && typeof req.body.grades === 'object'
        ? (req.body.grades as Record<string, unknown>)
        : {};
    const sub = store.submissions[subIdx];

    const updatedDetails = sub.details.map((d) => {
      if (Object.prototype.hasOwnProperty.call(gradesInput, d.questionId)) {
        const rawVal = Number(gradesInput[d.questionId]);
        if (Number.isFinite(rawVal)) {
          const clamped = Math.max(0, Math.min(d.maxPoints, Math.round(rawVal * 10) / 10));
          return {
            ...d,
            pointsEarned: clamped,
            isCorrect: clamped >= d.maxPoints,
            needsManualGrading: false,
          };
        }
      }
      return d;
    });

    const newScore = Math.round(updatedDetails.reduce((acc, d) => acc + d.pointsEarned, 0) * 10) / 10;
    const newPercent = sub.totalPoints > 0 ? Math.round((newScore / sub.totalPoints) * 100) : 0;
    const exam = store.exams.find((e) => e.code === sub.examCode);
    const effectivePassMark = exam
      ? getEffectivePassMark(exam, store)
      : store.defaultPassMarkPercent ?? 70;
    const newPassed = newPercent >= effectivePassMark;
    const hasPendingManualGrading = updatedDetails.some((d) => Boolean(d.needsManualGrading));

    const updatedSub: Submission = {
      ...sub,
      score: newScore,
      percentage: newPercent,
      passed: newPassed,
      hasPendingManualGrading,
      details: updatedDetails,
    };

    store.submissions[subIdx] = updatedSub;
    saveStore(store);
    res.json({submission: updatedSub});
  });

  // Teacher: change passcode
  app.post('/api/teacher/passcode', requireTeacher, (req, res) => {
    const lang = getLang(req);
    const currentPasscode = typeof req.body?.currentPasscode === 'string' ? req.body.currentPasscode.trim() : '';
    const newPasscode = typeof req.body?.newPasscode === 'string' ? req.body.newPasscode.trim() : '';
    if (newPasscode.length < 4) {
      res.status(400).json({
        error:
          lang === 'en'
            ? 'New passcode must be at least 4 characters.'
            : 'Ijambo ry’ibanga rishya rigomba kugira nibura inyuguti 4.',
      });
      return;
    }
    const store = ensureStore();
    if (!verifyPasscode(currentPasscode, store.teacherPasscodeHash)) {
      res.status(401).json({
        error:
          lang === 'en'
            ? 'Current passcode is incorrect.'
            : 'Ijambo ry’ibanga risanzwe si ryo.',
      });
      return;
    }
    store.teacherPasscodeHash = hashPasscode(newPasscode);
    saveStore(store);
    res.json({ok: true});
  });

  // Teacher: read pass/fail grading and SEO settings
  app.get('/api/teacher/settings', requireTeacher, (_req, res) => {
    const store = ensureStore();
    res.json({
      defaultPassMarkPercent: store.defaultPassMarkPercent ?? 70,
      enforceGlobalPassMark: store.enforceGlobalPassMark !== false,
      googleSiteVerification: store.googleSiteVerification || '',
      publicAppUrl: store.publicAppUrl || '',
    });
  });

  // Teacher: update pass/fail grading and SEO settings
  app.put('/api/teacher/settings', requireTeacher, (req, res) => {
    const lang = getLang(req);
    const store = ensureStore();
    const hasPassMark = req.body?.defaultPassMarkPercent !== undefined;
    let defaultPassMarkPercent = store.defaultPassMarkPercent ?? 70;
    if (hasPassMark) {
      const rawThreshold = Number(req.body.defaultPassMarkPercent);
      if (!Number.isFinite(rawThreshold) || rawThreshold < 0 || rawThreshold > 100) {
        res.status(400).json({
          error:
            lang === 'en'
              ? 'Pass mark must be between 0 and 100.'
              : 'Amanota yo gutsinda agomba kuba hagati ya 0 na 100.',
        });
        return;
      }
      defaultPassMarkPercent = Math.round(rawThreshold);
    }
    const enforceGlobalPassMark =
      typeof req.body?.enforceGlobalPassMark === 'boolean'
        ? req.body.enforceGlobalPassMark
        : store.enforceGlobalPassMark !== false;
    const googleSiteVerification =
      req.body?.googleSiteVerification !== undefined
        ? normalizeGoogleVerification(req.body.googleSiteVerification)
        : store.googleSiteVerification || '';
    const publicAppUrl =
      req.body?.publicAppUrl !== undefined
        ? normalizePublicAppUrl(req.body.publicAppUrl)
        : store.publicAppUrl || '';

    store.defaultPassMarkPercent = defaultPassMarkPercent;
    store.enforceGlobalPassMark = enforceGlobalPassMark;
    store.googleSiteVerification = googleSiteVerification;
    store.publicAppUrl = publicAppUrl;
    saveStore(store);
    res.json({
      defaultPassMarkPercent,
      enforceGlobalPassMark,
      googleSiteVerification,
      publicAppUrl,
    });
  });

  const resolvePublicBaseUrl = (req: Request): string => {
    const envUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
    if (envUrl) return envUrl;
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto =
      typeof forwardedProto === 'string' && forwardedProto.trim()
        ? forwardedProto.split(',')[0].trim()
        : req.protocol || 'https';
    const host = req.get('host') || `localhost:${PORT}`;
    return `${proto}://${host}`;
  };

  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    res.type('text/plain');
    res.send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${baseUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const today = new Date().toISOString().split('T')[0];
    res.type('application/xml');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `  <url>\n` +
        `    <loc>${baseUrl}/</loc>\n` +
        `    <lastmod>${today}</lastmod>\n` +
        `    <changefreq>daily</changefreq>\n` +
        `    <priority>1.0</priority>\n` +
        `  </url>\n` +
        `</urlset>\n`,
    );
  });

  // Google Search Console HTML file verification support (e.g. /google1234abcd.html)
  app.get(/^\/(google[a-zA-Z0-9_-]+\.html)$/, (req, res, next) => {
    const store = ensureStore();
    const requestedFile = req.path.replace(/^\/+/, '');
    if (store.googleSiteVerification && store.googleSiteVerification === requestedFile) {
      res.type('text/html').send(`google-site-verification: ${requestedFile}`);
      return;
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndexPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir, {index: false}));
    app.get('*', (req, res) => {
      try {
        const store = ensureStore();
        const baseUrl = resolvePublicBaseUrl(req);
        const canonicalUrl = `${baseUrl}/`;
        const ogImageUrl = `${baseUrl}/src/assets/images/hero_academic_desk_1797334231933.jpg`;
        let html = fs.readFileSync(distIndexPath, 'utf8');
        html = html.replace(
          /content="\/src\/assets\/images\/hero_academic_desk_1797334231933\.jpg"/g,
          `content="${ogImageUrl}"`,
        );
        const verificationMeta =
          store.googleSiteVerification && !store.googleSiteVerification.endsWith('.html')
            ? `    <meta name="google-site-verification" content="${store.googleSiteVerification}" />\n`
            : '';
        html = html.replace(
          '</head>',
          `${verificationMeta}    <link rel="canonical" href="${canonicalUrl}" />\n    <meta property="og:url" content="${canonicalUrl}" />\n  </head>`,
        );
        res.type('text/html').send(html);
      } catch {
        res.sendFile(distIndexPath);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mwalimu Protais Online Examination System running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
