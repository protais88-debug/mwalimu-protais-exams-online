import type {
  EnterExamResponse,
  Exam,
  PassMarkSettings,
  ProctoringSummary,
  PublicExamSummary,
  Question,
  StudentAnswerValue,
  Submission,
} from '../types/exam';

function getPreferredLang(): 'rw' | 'en' {
  try {
    return localStorage.getItem('mp_lang') === 'en' ? 'en' : 'rw';
  } catch {
    return 'rw';
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Lang': getPreferredLang(),
      ...(options?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as {error?: string} & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchPublicExams(): Promise<{exams: PublicExamSummary[]}> {
  return requestJson('/api/exams/public');
}

export function enterExam(studentName: string, examCode: string): Promise<EnterExamResponse> {
  return requestJson('/api/exams/enter', {
    method: 'POST',
    body: JSON.stringify({studentName, examCode}),
  });
}

export function submitExamAnswers(payload: {
  studentName: string;
  examCode: string;
  answers: Record<string, StudentAnswerValue>;
  timeSpentSeconds: number;
  proctoring?: ProctoringSummary;
}): Promise<{submission: Submission; showResultsImmediately: boolean; passMarkPercent: number}> {
  return requestJson('/api/submissions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function teacherLogin(passcode: string): Promise<{token: string}> {
  return requestJson('/api/teacher/auth', {
    method: 'POST',
    body: JSON.stringify({passcode}),
  });
}

export function verifyTeacherSession(token: string): Promise<{authenticated: boolean}> {
  return requestJson('/api/teacher/me', {
    headers: {Authorization: `Bearer ${token}`},
  });
}

export function fetchTeacherExams(token: string): Promise<{exams: Exam[]}> {
  return requestJson('/api/teacher/exams', {
    headers: {Authorization: `Bearer ${token}`},
  });
}

export interface SaveExamPayload {
  code: string;
  title: string;
  subject: string;
  teacherName: string;
  instructions: string;
  durationMinutes: number;
  passMarkPercent: number;
  isActive: boolean;
  isPermanent?: boolean;
  allowRetake: boolean;
  showResultsImmediately: boolean;
  requireCamera?: boolean;
  lockBrowserTab?: boolean;
  maxTabSwitches?: number;
  questions: Question[];
}

export interface ImportedWordExam {
  title: string;
  subject: string;
  code: string;
  instructions: string;
  durationMinutes: number;
  passMarkPercent: number;
  isPermanent: boolean;
  questions: Question[];
}

export function createTeacherExam(token: string, payload: SaveExamPayload): Promise<{exam: Exam}> {
  return requestJson('/api/teacher/exams', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`},
    body: JSON.stringify(payload),
  });
}

export function updateTeacherExam(
  token: string,
  code: string,
  payload: Partial<SaveExamPayload>,
): Promise<{exam: Exam}> {
  return requestJson(`/api/teacher/exams/${encodeURIComponent(code)}`, {
    method: 'PUT',
    headers: {Authorization: `Bearer ${token}`},
    body: JSON.stringify(payload),
  });
}

export function deleteTeacherExam(token: string, code: string): Promise<{ok: boolean}> {
  return requestJson(`/api/teacher/exams/${encodeURIComponent(code)}`, {
    method: 'DELETE',
    headers: {Authorization: `Bearer ${token}`},
  });
}

export function fetchTeacherSubmissions(token: string): Promise<{submissions: Submission[]}> {
  return requestJson('/api/teacher/submissions', {
    headers: {Authorization: `Bearer ${token}`},
  });
}

export function deleteTeacherSubmission(token: string, id: string): Promise<{ok: boolean}> {
  return requestJson(`/api/teacher/submissions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {Authorization: `Bearer ${token}`},
  });
}

export function gradeTeacherSubmission(
  token: string,
  id: string,
  grades: Record<string, number>,
): Promise<{submission: Submission}> {
  return requestJson(`/api/teacher/submissions/${encodeURIComponent(id)}/grade`, {
    method: 'PUT',
    headers: {Authorization: `Bearer ${token}`},
    body: JSON.stringify({grades}),
  });
}

export function updateTeacherPasscode(
  token: string,
  currentPasscode: string,
  newPasscode: string,
): Promise<{ok: boolean}> {
  return requestJson('/api/teacher/passcode', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`},
    body: JSON.stringify({currentPasscode, newPasscode}),
  });
}

export function fetchTeacherSettings(token: string): Promise<PassMarkSettings> {
  return requestJson('/api/teacher/settings', {
    headers: {Authorization: `Bearer ${token}`},
  });
}

export function updateTeacherSettings(
  token: string,
  payload: PassMarkSettings,
): Promise<PassMarkSettings> {
  return requestJson('/api/teacher/settings', {
    method: 'PUT',
    headers: {Authorization: `Bearer ${token}`},
    body: JSON.stringify(payload),
  });
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function importExamFromWord(
  token: string,
  file: File,
): Promise<{exam: ImportedWordExam; questionCount: number}> {
  const buffer = await file.arrayBuffer();
  const fileBase64 = arrayBufferToBase64(buffer);
  return requestJson('/api/teacher/exams/import-word', {
    method: 'POST',
    headers: {Authorization: `Bearer ${token}`},
    body: JSON.stringify({fileName: file.name, fileBase64}),
  });
}

async function downloadBinaryFile(url: string, token: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Lang': getPreferredLang(),
    },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as {error?: string};
    throw new Error(data.error || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackName;
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export function downloadExamWordFile(token: string, code: string): Promise<void> {
  return downloadBinaryFile(
    `/api/teacher/exams/${encodeURIComponent(code)}/export-word`,
    token,
    `${code}.docx`,
  );
}

export function downloadWordTemplate(token: string, lang: 'rw' | 'en'): Promise<void> {
  return downloadBinaryFile(
    `/api/teacher/exams/word-template?lang=${encodeURIComponent(lang)}`,
    token,
    'Mwalimu-Protais-Exam-Template.docx',
  );
}
