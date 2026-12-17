import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  Globe,
  Link2,
  Lock,
  LogOut,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  createTeacherExam,
  deleteTeacherExam,
  deleteTeacherSubmission,
  downloadExamWordFile,
  downloadWordTemplate,
  fetchTeacherExams,
  fetchTeacherSettings,
  fetchTeacherSubmissions,
  gradeTeacherSubmission,
  importExamFromWord,
  teacherLogin,
  updateTeacherExam,
  updateTeacherPasscode,
  updateTeacherSettings,
  verifyTeacherSession,
  type SaveExamPayload,
} from '../lib/api';
import {copy} from '../lib/i18n';
import type {
  Exam,
  Language,
  MatchingPair,
  PassMarkSettings,
  Question,
  QuestionType,
  Submission,
} from '../types/exam';

interface TeacherPortalProps {
  lang: Language;
  onBackHome: () => void;
  onExamsUpdated: () => void;
}

const TOKEN_STORAGE_KEY = 'mp_teacher_token';
const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function resolveQuestionType(q: Partial<Question>): QuestionType {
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

function createEmptyQuestion(type: QuestionType = 'single'): Question {
  return {
    id: `q-${Math.random().toString(36).slice(2, 9)}`,
    type,
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    correctIndices: [0],
    allowMultiple: type === 'multiple',
    gapAnswers: [''],
    matchingPairs: [
      {id: 'p-1', left: '', right: ''},
      {id: 'p-2', left: '', right: ''},
    ],
    sampleAnswer: '',
    points: 2,
  };
}

function createEmptyExamForm(lang: Language, defaultPassMark = 70): SaveExamPayload {
  return {
    code: '',
    title: '',
    subject: '',
    teacherName: 'Mwalimu Protais',
    instructions: copy[lang].teacher.form.defaultInstructions,
    durationMinutes: 25,
    passMarkPercent: defaultPassMark,
    isActive: true,
    isPermanent: false,
    allowRetake: true,
    showResultsImmediately: true,
    requireCamera: true,
    lockBrowserTab: true,
    maxTabSwitches: 2,
    questions: [createEmptyQuestion()],
  };
}

function generateExamCode(subject: string): string {
  const prefix =
    subject
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 4) || 'EXAM';
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${num}`;
}

function parseBulkQuestions(text: string): Question[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const parsed: Question[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 3) continue;

    const prompt = lines[0].replace(/^\d+[.)]\s*/, '').trim();
    const options: string[] = [];
    const correctIndices: number[] = [];

    lines.slice(1).forEach((line) => {
      const isCorrect = line.startsWith('*');
      const cleaned = line
        .replace(/^\*\s*/, '')
        .replace(/^[A-Fa-f][.)]\s*/, '')
        .trim();
      if (cleaned) {
        if (isCorrect) {
          correctIndices.push(options.length);
        }
        options.push(cleaned);
      }
    });

    if (prompt && options.length >= 2) {
      const validIndices = correctIndices.length > 0 ? correctIndices : [0];
      parsed.push({
        id: `q-${Math.random().toString(36).slice(2, 9)}`,
        prompt,
        options,
        correctIndex: validIndices[0],
        correctIndices: validIndices,
        allowMultiple: validIndices.length > 1,
        points: 2,
      });
    }
  }
  return parsed;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export const TeacherPortal: React.FC<TeacherPortalProps> = ({
  lang,
  onBackHome,
  onExamsUpdated,
}) => {
  const t = copy[lang].teacher;

  const [token, setToken] = useState<string>(() => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(Boolean(token));

  const [passcodeInput, setPasscodeInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<'exams' | 'create' | 'results' | 'settings'>('exams');
  const [exams, setExams] = useState<Exam[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{type: 'success' | 'error'; text: string} | null>(
    null,
  );

  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copiedLinkCode, setCopiedLinkCode] = useState<string | null>(null);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [examForm, setExamForm] = useState<SaveExamPayload>(() => createEmptyExamForm(lang));
  const [savingExam, setSavingExam] = useState(false);
  const [examBankFilter, setExamBankFilter] = useState<'all' | 'permanent' | 'active'>('all');
  const [importingWord, setImportingWord] = useState(false);
  const [exportingWordCode, setExportingWordCode] = useState<string | null>(null);
  const wordFileInputRef = useRef<HTMLInputElement | null>(null);
  const examFormRef = useRef<HTMLFormElement | null>(null);

  const [showBulkBox, setShowBulkBox] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const [filterExamCode, setFilterExamCode] = useState('ALL');
  const [searchStudent, setSearchStudent] = useState('');
  const [inspectSubmission, setInspectSubmission] = useState<Submission | null>(null);
  const [manualGrades, setManualGrades] = useState<Record<string, string>>({});
  const [savingGrades, setSavingGrades] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'exam' | 'submission';
    id: string;
    label: string;
  } | null>(null);

  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [passMarkSettings, setPassMarkSettings] = useState<PassMarkSettings>({
    defaultPassMarkPercent: 70,
    enforceGlobalPassMark: true,
    googleSiteVerification: '',
    publicAppUrl: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingGoogleSeo, setSavingGoogleSeo] = useState(false);
  const [copiedSeoField, setCopiedSeoField] = useState<'url' | 'sitemap' | null>(null);

  const loadTeacherData = useCallback(
    async (activeToken: string) => {
      setDataLoading(true);
      try {
        const [exRes, subRes, settingsRes] = await Promise.all([
          fetchTeacherExams(activeToken),
          fetchTeacherSubmissions(activeToken),
          fetchTeacherSettings(activeToken),
        ]);
        setExams(exRes.exams);
        setSubmissions(subRes.submissions);
        setPassMarkSettings(settingsRes);
      } catch (err) {
        setFeedbackBanner({
          type: 'error',
          text: err instanceof Error ? err.message : t.loadErrorFallback,
        });
      } finally {
        setDataLoading(false);
      }
    },
    [t.loadErrorFallback],
  );

  useEffect(() => {
    if (!token) {
      setCheckingSession(false);
      return;
    }
    let cancelled = false;
    verifyTeacherSession(token)
      .then(() => {
        if (cancelled) return;
        setIsAuthenticated(true);
        loadTeacherData(token);
      })
      .catch(() => {
        if (cancelled) return;
        setToken('');
        setIsAuthenticated(false);
        try {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch {
          // ignore
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, loadTeacherData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await teacherLogin(passcodeInput);
      setToken(res.token);
      setIsAuthenticated(true);
      setPasscodeInput('');
      try {
        localStorage.setItem(TOKEN_STORAGE_KEY, res.token);
      } catch {
        // ignore
      }
      await loadTeacherData(res.token);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t.loginErrorFallback);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    setToken('');
    setIsAuthenticated(false);
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // fallback ignored
    }
  };

  const handleCopyLink = async (code: string) => {
    try {
      const baseOrigin =
        passMarkSettings.publicAppUrl?.trim().replace(/\/+$/, '') || window.location.origin;
      const url = `${baseOrigin}/?code=${encodeURIComponent(code)}`;
      await navigator.clipboard.writeText(url);
      setCopiedLinkCode(code);
      window.setTimeout(() => setCopiedLinkCode(null), 2000);
    } catch {
      // fallback ignored
    }
  };

  const handleToggleExamActive = async (exam: Exam) => {
    try {
      const res = await updateTeacherExam(token, exam.code, {isActive: !exam.isActive});
      setExams((prev) => prev.map((item) => (item.code === exam.code ? res.exam : item)));
      onExamsUpdated();
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.statusErrorFallback,
      });
    }
  };

  const handleToggleExamPermanent = async (exam: Exam) => {
    try {
      const res = await updateTeacherExam(token, exam.code, {
        isPermanent: !Boolean(exam.isPermanent),
      });
      setExams((prev) => prev.map((item) => (item.code === exam.code ? res.exam : item)));
      onExamsUpdated();
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.statusErrorFallback,
      });
    }
  };

  const handleExportExamWord = async (code: string) => {
    setExportingWordCode(code);
    setFeedbackBanner(null);
    try {
      await downloadExamWordFile(token, code);
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.wordImportErrorFallback,
      });
    } finally {
      setExportingWordCode(null);
    }
  };

  const handleDownloadWordTemplate = async () => {
    setFeedbackBanner(null);
    try {
      await downloadWordTemplate(token, lang);
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.wordImportErrorFallback,
      });
    }
  };

  const handleWordFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingWord(true);
    setFeedbackBanner(null);
    try {
      const res = await importExamFromWord(token, file);
      const imported = res.exam;
      const existingCodeMatch = exams.some((ex) => ex.code === imported.code);
      const safeCode = existingCodeMatch
        ? generateExamCode(imported.subject)
        : imported.code || generateExamCode(imported.subject);

      setEditingCode(null);
      setExamForm({
        code: safeCode,
        title: imported.title,
        subject: imported.subject,
        teacherName: 'Mwalimu Protais',
        instructions: imported.instructions || t.form.defaultInstructions,
        durationMinutes: imported.durationMinutes || 30,
        passMarkPercent: imported.passMarkPercent || passMarkSettings.defaultPassMarkPercent,
        isActive: true,
        isPermanent: Boolean(imported.isPermanent),
        allowRetake: true,
        showResultsImmediately: true,
        requireCamera: true,
        lockBrowserTab: true,
        maxTabSwitches: 2,
        questions: imported.questions,
      });
      setActiveTab('create');
      setFeedbackBanner({
        type: 'success',
        text: `${res.questionCount} ${t.wordImportSuccess}`,
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.wordImportErrorFallback,
      });
    } finally {
      setImportingWord(false);
    }
  };

  const startCreateExam = () => {
    setEditingCode(null);
    setExamForm(createEmptyExamForm(lang, passMarkSettings.defaultPassMarkPercent));
    setFeedbackBanner(null);
    setActiveTab('create');
  };

  const startEditExam = (exam: Exam) => {
    setEditingCode(exam.code);
    setExamForm({
      code: exam.code,
      title: exam.title,
      subject: exam.subject,
      teacherName: exam.teacherName,
      instructions: exam.instructions,
      durationMinutes: exam.durationMinutes,
      passMarkPercent: exam.passMarkPercent,
      isActive: exam.isActive,
      isPermanent: Boolean(exam.isPermanent),
      allowRetake: exam.allowRetake,
      showResultsImmediately: exam.showResultsImmediately,
      requireCamera: exam.requireCamera !== false,
      lockBrowserTab: exam.lockBrowserTab !== false,
      maxTabSwitches: exam.maxTabSwitches ?? 2,
      questions: exam.questions.map((q) => {
        const qType = resolveQuestionType(q);
        return {
          ...q,
          type: qType,
          options: q.options && q.options.length > 0 ? [...q.options] : ['', '', '', ''],
          allowMultiple: qType === 'multiple',
          correctIndices:
            Array.isArray(q.correctIndices) && q.correctIndices.length > 0
              ? [...q.correctIndices]
              : [q.correctIndex ?? 0],
          gapAnswers:
            Array.isArray(q.gapAnswers) && q.gapAnswers.length > 0 ? [...q.gapAnswers] : [''],
          matchingPairs:
            Array.isArray(q.matchingPairs) && q.matchingPairs.length >= 2
              ? q.matchingPairs.map((pair) => ({...pair}))
              : [
                  {id: 'p-1', left: '', right: ''},
                  {id: 'p-2', left: '', right: ''},
                ],
          sampleAnswer: q.sampleAnswer || '',
        };
      }),
    });
    setFeedbackBanner(null);
    setActiveTab('create');
  };

  const openInspectSubmission = (sub: Submission) => {
    const initialGrades: Record<string, string> = {};
    sub.details.forEach((d) => {
      if (d.questionType === 'open_ended' || d.needsManualGrading) {
        initialGrades[d.questionId] = String(d.pointsEarned ?? 0);
      }
    });
    setManualGrades(initialGrades);
    setInspectSubmission(sub);
  };

  const handleSaveManualGrades = async () => {
    if (!inspectSubmission) return;
    setSavingGrades(true);
    setFeedbackBanner(null);
    try {
      const parsed: Record<string, number> = {};
      for (const d of inspectSubmission.details) {
        if (d.questionType === 'open_ended' || d.needsManualGrading) {
          const val = Number(manualGrades[d.questionId]);
          parsed[d.questionId] = Number.isFinite(val)
            ? Math.max(0, Math.min(d.maxPoints, val))
            : 0;
        }
      }
      const res = await gradeTeacherSubmission(token, inspectSubmission.id, parsed);
      setSubmissions((prev) =>
        prev.map((item) => (item.id === res.submission.id ? res.submission : item)),
      );
      setInspectSubmission(res.submission);
      setFeedbackBanner({type: 'success', text: t.gradebook.gradesSavedMsg});
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.saveErrorFallback,
      });
    } finally {
      setSavingGrades(false);
    }
  };

  const saveExamWithOptions = async (forcePermanent?: boolean) => {
    if (examFormRef.current && !examFormRef.current.reportValidity()) {
      return;
    }
    const payloadToSave: SaveExamPayload = forcePermanent
      ? {...examForm, isPermanent: true}
      : examForm;
    setSavingExam(true);
    setFeedbackBanner(null);
    try {
      if (editingCode) {
        const res = await updateTeacherExam(token, editingCode, payloadToSave);
        setExams((prev) => prev.map((item) => (item.code === editingCode ? res.exam : item)));
        setFeedbackBanner({
          type: 'success',
          text: `${res.exam.title} (${res.exam.code}) ${t.examUpdatedMsg}`,
        });
      } else {
        const res = await createTeacherExam(token, payloadToSave);
        setExams((prev) => [res.exam, ...prev]);
        setFeedbackBanner({
          type: 'success',
          text: `${res.exam.title} (${res.exam.code}) ${t.examCreatedMsg}`,
        });
      }
      setEditingCode(null);
      setExamForm(createEmptyExamForm(lang, passMarkSettings.defaultPassMarkPercent));
      setActiveTab('exams');
      onExamsUpdated();
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.saveErrorFallback,
      });
    } finally {
      setSavingExam(false);
    }
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveExamWithOptions();
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      if (confirmDelete.type === 'exam') {
        await deleteTeacherExam(token, confirmDelete.id);
        setExams((prev) => prev.filter((e) => e.code !== confirmDelete.id));
        onExamsUpdated();
      } else {
        await deleteTeacherSubmission(token, confirmDelete.id);
        setSubmissions((prev) => prev.filter((s) => s.id !== confirmDelete.id));
      }
      setConfirmDelete(null);
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.deleteErrorFallback,
      });
      setConfirmDelete(null);
    }
  };

  const handleApplyBulk = () => {
    const parsed = parseBulkQuestions(bulkText);
    if (parsed.length === 0) {
      setFeedbackBanner({
        type: 'error',
        text: t.bulkErrorMsg,
      });
      return;
    }
    setExamForm((prev) => {
      const existingNonEmpty = prev.questions.filter((q) => q.prompt.trim().length > 0);
      return {
        ...prev,
        questions: [...existingNonEmpty, ...parsed],
      };
    });
    setBulkText('');
    setShowBulkBox(false);
  };

  const filteredSubmissions = useMemo(() => {
    return submissions.filter((sub) => {
      const matchesExam = filterExamCode === 'ALL' || sub.examCode === filterExamCode;
      const matchesName =
        !searchStudent.trim() ||
        sub.studentName.toLowerCase().includes(searchStudent.trim().toLowerCase());
      return matchesExam && matchesName;
    });
  }, [submissions, filterExamCode, searchStudent]);

  const gradebookStats = useMemo(() => {
    if (filteredSubmissions.length === 0) {
      return {total: 0, avgPercent: 0, passRate: 0};
    }
    const total = filteredSubmissions.length;
    const sumPercent = filteredSubmissions.reduce((acc, s) => acc + s.percentage, 0);
    const passedCount = filteredSubmissions.filter((s) => s.passed).length;
    return {
      total,
      avgPercent: Math.round(sumPercent / total),
      passRate: Math.round((passedCount / total) * 100),
    };
  }, [filteredSubmissions]);

  const handleExportCsv = () => {
    const headers = [
      'Student Name',
      'Exam Code',
      'Exam Title',
      'Score',
      'Total Points',
      'Percentage',
      'Status',
      'Time Spent (s)',
      'Submitted At',
    ];
    const escapeCell = (val: string | number) => {
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows = filteredSubmissions.map((s) =>
      [
        s.studentName,
        s.examCode,
        s.examTitle,
        s.score,
        s.totalPoints,
        `${s.percentage}%`,
        s.passed ? 'PASSED' : 'FAILED',
        s.timeSpentSeconds,
        s.submittedAt,
      ]
        .map(escapeCell)
        .join(','),
    );

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mwalimu-protais-grades-${filterExamCode.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpdatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    try {
      await updateTeacherPasscode(token, currentPasscode, newPasscode);
      setCurrentPasscode('');
      setNewPasscode('');
      setFeedbackBanner({type: 'success', text: t.settings.successMsg});
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.passcodeErrorFallback,
      });
    }
  };

  const handleUpdateGradingSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    setSavingSettings(true);
    try {
      const updated = await updateTeacherSettings(token, passMarkSettings);
      setPassMarkSettings(updated);
      setFeedbackBanner({type: 'success', text: t.settings.gradingSuccessMsg});
      onExamsUpdated();
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.settings.gradingErrorFallback,
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateGoogleVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    setSavingGoogleSeo(true);
    try {
      const updated = await updateTeacherSettings(token, passMarkSettings);
      setPassMarkSettings(updated);
      setFeedbackBanner({type: 'success', text: t.settings.googleSavedMsg});
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : t.settings.gradingErrorFallback,
      });
    } finally {
      setSavingGoogleSeo(false);
    }
  };

  const handleCopySeoValue = async (field: 'url' | 'sitemap', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedSeoField(field);
      window.setTimeout(() => setCopiedSeoField(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-slate-50 flex items-center justify-center p-6">
        <p className="text-sm text-slate-600">{t.loading}</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-gradient-to-br from-blue-50 via-white to-orange-50/40 py-14 px-4 sm:px-6 flex items-center justify-center">
        <div className="max-w-md w-full bg-white border border-blue-200 shadow-xs rounded-xl p-7 sm:p-8 space-y-6">
          <div>
            <p className="font-mono text-xs text-orange-600 font-semibold">Mwalimu Protais</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-blue-950">{t.loginTitle}</h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">{t.loginSubtitle}</p>
          </div>

          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="teacher-passcode"
                className="block text-sm font-medium text-blue-950 mb-1.5"
              >
                {t.passcodeLabel}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-orange-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="teacher-passcode"
                  type="password"
                  required
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder={t.passcodePlaceholder}
                  className="w-full h-11 pl-10 pr-4 bg-white border border-blue-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
              <p className="mt-2 text-xs text-slate-500 font-mono">{t.defaultHint}</p>
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full h-11 px-4 bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {t.loginBtn}
            </button>
          </form>

          <div className="pt-4 border-t border-blue-100 text-center">
            <button
              type="button"
              onClick={onBackHome}
              className="text-xs font-medium text-blue-900 hover:text-orange-700 hover:underline underline-offset-4 cursor-pointer"
            >
              {t.backHome}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="bg-white border border-blue-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-orange-600 font-semibold">Mwalimu Protais</p>
            <h1 className="font-display text-2xl font-bold text-blue-950">{t.loginTitle}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-blue-50 border border-blue-200 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('exams')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'exams'
                    ? 'bg-blue-900 text-white shadow-xs'
                    : 'text-blue-900 hover:text-orange-700'
                }`}
              >
                {t.tabs.exams}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeTab !== 'create') startCreateExam();
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'create'
                    ? 'bg-blue-900 text-white shadow-xs'
                    : 'text-blue-900 hover:text-orange-700'
                }`}
              >
                {editingCode ? t.editExam : t.tabs.create}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('results')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'results'
                    ? 'bg-blue-900 text-white shadow-xs'
                    : 'text-blue-900 hover:text-orange-700'
                }`}
              >
                {t.tabs.results}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'settings'
                    ? 'bg-blue-900 text-white shadow-xs'
                    : 'text-blue-900 hover:text-orange-700'
                }`}
              >
                {t.tabs.settings}
              </button>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-orange-50 hover:border-orange-300 hover:text-orange-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.logout}</span>
            </button>
          </div>
        </div>

        {feedbackBanner && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
              feedbackBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedbackBanner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
              )}
              <span>{feedbackBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="text-xs opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <input
          ref={wordFileInputRef}
          type="file"
          accept=".docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={handleWordFileSelected}
          className="sr-only"
          aria-hidden="true"
        />

        {activeTab === 'exams' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display text-lg font-semibold text-blue-950">
                  {t.tabs.exams} ({exams.length})
                </h2>
                <div
                  role="group"
                  className="inline-flex items-center gap-1 p-1 bg-blue-50 border border-blue-200 rounded-lg"
                >
                  {(
                    [
                      ['all', `${t.filterAllExams} (${exams.length})`],
                      [
                        'permanent',
                        `${t.filterPermanentExams} (${exams.filter((e) => e.isPermanent).length})`,
                      ],
                      ['active', `${t.filterActiveExams} (${exams.filter((e) => e.isActive).length})`],
                    ] as Array<['all' | 'permanent' | 'active', string]>
                  ).map(([filterKey, label]) => (
                    <button
                      key={filterKey}
                      type="button"
                      onClick={() => setExamBankFilter(filterKey)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        examBankFilter === filterKey
                          ? 'bg-blue-900 text-white'
                          : 'text-blue-900 hover:text-orange-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={importingWord}
                  onClick={() => wordFileInputRef.current?.click()}
                  className="px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{importingWord ? t.uploadingWord : t.uploadWordBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={startCreateExam}
                  className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.newExam}</span>
                </button>
              </div>
            </div>

            {dataLoading && exams.length === 0 ? (
              <div className="bg-white border border-blue-200 rounded-xl p-8 text-center text-sm text-slate-500">
                {t.loading}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {exams
                  .filter((exam) => {
                    if (examBankFilter === 'permanent') return Boolean(exam.isPermanent);
                    if (examBankFilter === 'active') return Boolean(exam.isActive);
                    return true;
                  })
                  .map((exam) => {
                    const subCount = submissions.filter((s) => s.examCode === exam.code).length;
                    return (
                      <div
                        key={exam.code}
                        className="bg-white border border-blue-200 hover:border-orange-300 transition-colors rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
                      >
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2.5 text-xs">
                            <span className="font-mono font-semibold text-orange-700">
                              {exam.code}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                exam.isActive ? 'text-emerald-700' : 'text-slate-500'
                              }`}
                            >
                              {exam.isActive ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              <span>{exam.isActive ? t.active : t.closed}</span>
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-600">{exam.subject}</span>
                            {exam.isPermanent && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span className="inline-flex items-center gap-1 font-semibold text-blue-900">
                                  <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
                                  <span>{t.permanentBadge}</span>
                                </span>
                              </>
                            )}
                          </div>

                          <h3 className="font-display text-lg font-semibold text-blue-950">
                            {exam.title}
                          </h3>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                            <span>
                              {exam.questions.length} {t.card.questionsShort}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {exam.durationMinutes} {t.card.minutesShort}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {t.card.passShort} &gt;={' '}
                              {passMarkSettings.enforceGlobalPassMark
                                ? passMarkSettings.defaultPassMarkPercent
                                : exam.passMarkPercent}
                              %
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {subCount} {t.submissionsCount}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyCode(exam.code)}
                            className="px-3 py-2 text-xs font-medium text-blue-900 bg-blue-50/70 border border-blue-200 rounded-lg hover:bg-blue-100/70 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            {copiedCode === exam.code ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                                <span>{t.copied}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{t.copyCode}</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCopyLink(exam.code)}
                            className="px-3 py-2 text-xs font-medium text-orange-900 bg-orange-50 border border-orange-200 rounded-lg hover:bg-orange-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            {copiedLinkCode === exam.code ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                                <span>{t.linkCopied}</span>
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3.5 h-3.5 text-orange-600" />
                                <span>{t.copyLink}</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={exportingWordCode === exam.code}
                            onClick={() => handleExportExamWord(exam.code)}
                            className="px-3 py-2 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 disabled:opacity-60 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5 text-blue-700" />
                            <span>{t.exportWord}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleExamPermanent(exam)}
                            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                              exam.isPermanent
                                ? 'text-blue-950 bg-blue-50 border-blue-300 hover:bg-blue-100'
                                : 'text-slate-700 bg-white border-slate-200 hover:bg-blue-50'
                            }`}
                          >
                            {exam.isPermanent ? (
                              <>
                                <Unlock className="w-3.5 h-3.5 text-blue-700" />
                                <span>{t.unlockPermanent}</span>
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="w-3.5 h-3.5 text-orange-600" />
                                <span>{t.makePermanent}</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleExamActive(exam)}
                            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                          >
                            {t.toggleStatus}
                          </button>

                          <button
                            type="button"
                            onClick={() => startEditExam(exam)}
                            className="px-3 py-2 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{t.edit}</span>
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(exam.isPermanent)}
                            title={exam.isPermanent ? t.permanentDeleteBlocked : undefined}
                            onClick={() => {
                              if (exam.isPermanent) {
                                setFeedbackBanner({type: 'error', text: t.permanentDeleteBlocked});
                                return;
                              }
                              setConfirmDelete({type: 'exam', id: exam.code, label: exam.title});
                            }}
                            className="px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t.delete}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'create' && (
          <form
            ref={examFormRef}
            onSubmit={handleSaveExam}
            className="bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-blue-100">
              <h2 className="font-display text-xl font-bold text-blue-950">
                {editingCode ? `${t.editExam}: ${editingCode}` : t.newExam}
              </h2>
              {editingCode && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCode(null);
                    setExamForm(createEmptyExamForm(lang, passMarkSettings.defaultPassMarkPercent));
                    setActiveTab('exams');
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-blue-900 border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                >
                  {t.form.cancelEdit}
                </button>
              )}
            </div>

            <div className="p-4 sm:p-5 rounded-xl bg-blue-50/50 border border-blue-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <FileText className="w-5 h-5 text-blue-800 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-blue-950">{t.wordImportTitle}</h3>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{t.wordImportHint}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadWordTemplate}
                  className="px-3.5 py-2 text-xs font-medium text-blue-900 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5 text-orange-600" />
                  <span>{t.downloadWordTemplate}</span>
                </button>
                <button
                  type="button"
                  disabled={importingWord}
                  onClick={() => wordFileInputRef.current?.click()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{importingWord ? t.uploadingWord : t.uploadWordBtn}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-medium text-blue-950 mb-1.5">
                  {t.form.title}
                </label>
                <input
                  type="text"
                  required
                  value={examForm.title}
                  onChange={(e) => setExamForm((p) => ({...p, title: e.target.value}))}
                  className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-blue-950 mb-1.5">
                  {t.form.subject}
                </label>
                <input
                  type="text"
                  required
                  value={examForm.subject}
                  onChange={(e) => setExamForm((p) => ({...p, subject: e.target.value}))}
                  className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-blue-950 mb-1.5">
                  {t.form.code}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingCode)}
                    value={examForm.code}
                    onChange={(e) =>
                      setExamForm((p) => ({
                        ...p,
                        code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                      }))
                    }
                    placeholder={t.form.codePlaceholder}
                    className="flex-1 h-11 px-3.5 bg-white disabled:bg-blue-50/50 border border-blue-200 rounded-lg font-mono text-sm uppercase tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                  {!editingCode && (
                    <button
                      type="button"
                      onClick={() =>
                        setExamForm((p) => ({...p, code: generateExamCode(p.subject)}))
                      }
                      className="px-3.5 h-11 text-xs font-semibold text-orange-900 bg-orange-50 border border-orange-200 hover:bg-orange-100 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-orange-600" />
                      <span>{t.form.generateCode}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-blue-950 mb-1.5">
                    {t.form.duration}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    required
                    value={examForm.durationMinutes}
                    onChange={(e) =>
                      setExamForm((p) => ({...p, durationMinutes: Number(e.target.value) || 15}))
                    }
                    className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-blue-950 mb-1.5">
                    {t.form.passMark}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={examForm.passMarkPercent}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const num = raw === '' ? 0 : Number(raw);
                      setExamForm((p) => ({
                        ...p,
                        passMarkPercent: Number.isFinite(num)
                          ? Math.max(0, Math.min(100, num))
                          : 70,
                      }));
                    }}
                    className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-blue-950 mb-1.5">
                  {t.form.instructions}
                </label>
                <textarea
                  rows={2}
                  value={examForm.instructions}
                  onChange={(e) => setExamForm((p) => ({...p, instructions: e.target.value}))}
                  className="w-full p-3.5 bg-white border border-blue-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-4 sm:gap-6 pt-2 text-sm text-blue-950">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={examForm.isActive}
                  onChange={(e) => setExamForm((p) => ({...p, isActive: e.target.checked}))}
                  className="w-4 h-4 accent-blue-800"
                />
                <span>{t.form.isActive}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-blue-950">
                <input
                  type="checkbox"
                  checked={Boolean(examForm.isPermanent)}
                  onChange={(e) => setExamForm((p) => ({...p, isPermanent: e.target.checked}))}
                  className="w-4 h-4 accent-orange-600"
                />
                <span>{t.form.isPermanent}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={examForm.allowRetake}
                  onChange={(e) => setExamForm((p) => ({...p, allowRetake: e.target.checked}))}
                  className="w-4 h-4 accent-blue-800"
                />
                <span>{t.form.allowRetake}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={examForm.showResultsImmediately}
                  onChange={(e) =>
                    setExamForm((p) => ({...p, showResultsImmediately: e.target.checked}))
                  }
                  className="w-4 h-4 accent-blue-800"
                />
                <span>{t.form.showResults}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-blue-950">
                <input
                  type="checkbox"
                  checked={examForm.requireCamera !== false}
                  onChange={(e) => setExamForm((p) => ({...p, requireCamera: e.target.checked}))}
                  className="w-4 h-4 accent-blue-800"
                />
                <span>{t.form.requireCamera}</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-blue-950">
                <input
                  type="checkbox"
                  checked={examForm.lockBrowserTab !== false}
                  onChange={(e) => setExamForm((p) => ({...p, lockBrowserTab: e.target.checked}))}
                  className="w-4 h-4 accent-orange-600"
                />
                <span>{t.form.lockBrowserTab}</span>
              </label>
            </div>

            {examForm.lockBrowserTab !== false && (
              <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 flex flex-wrap items-center gap-3 text-sm text-blue-950">
                <ShieldAlert className="w-4 h-4 text-orange-600 shrink-0" />
                <label htmlFor="max-tab-switches" className="font-medium">
                  {t.form.maxTabSwitchesLabel}
                </label>
                <select
                  id="max-tab-switches"
                  value={examForm.maxTabSwitches ?? 2}
                  onChange={(e) =>
                    setExamForm((p) => ({...p, maxTabSwitches: Number(e.target.value) || 2}))
                  }
                  className="h-9 px-3 bg-white border border-blue-200 rounded-lg font-mono text-sm text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="pt-6 border-t border-blue-100 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-blue-950">
                  {t.form.questionsTitle} ({examForm.questions.length})
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBulkBox((v) => !v)}
                    className="px-3.5 py-2 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {t.form.bulkImport}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExamForm((p) => ({
                        ...p,
                        questions: [...p.questions, createEmptyQuestion()],
                      }))
                    }
                    className="px-3.5 py-2 text-xs font-semibold text-orange-900 bg-orange-50 border border-orange-200 hover:bg-orange-100 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-orange-600" />
                    <span>{t.form.addQuestion}</span>
                  </button>
                </div>
              </div>

              {showBulkBox && (
                <div className="p-4 bg-blue-50/40 border border-blue-200 rounded-xl space-y-3">
                  <p className="text-xs text-slate-600">{t.form.bulkHint}</p>
                  <textarea
                    rows={6}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={t.form.bulkPlaceholder}
                    className="w-full p-3 bg-white border border-blue-200 rounded-lg font-mono text-xs text-slate-900"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBulkBox(false)}
                      className="px-3 py-1.5 text-xs text-slate-600 hover:text-blue-950 cursor-pointer"
                    >
                      {t.form.cancelEdit}
                    </button>
                    <button
                      type="button"
                      onClick={handleApplyBulk}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      {t.form.applyBulk}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-5">
                {examForm.questions.map((q, qIdx) => {
                  const qType = resolveQuestionType(q);
                  const gapAnswers = q.gapAnswers && q.gapAnswers.length > 0 ? q.gapAnswers : [''];
                  const matchingPairs: MatchingPair[] =
                    q.matchingPairs && q.matchingPairs.length >= 2
                      ? q.matchingPairs
                      : [
                          {id: 'p-1', left: '', right: ''},
                          {id: 'p-2', left: '', right: ''},
                        ];

                  const switchQuestionType = (nextType: QuestionType) => {
                    setExamForm((p) => ({
                      ...p,
                      questions: p.questions.map((item, idx) => {
                        if (idx !== qIdx) return item;
                        const existingIndices =
                          item.correctIndices && item.correctIndices.length > 0
                            ? item.correctIndices
                            : [item.correctIndex ?? 0];
                        const tfCorrect = item.correctIndex === 1 ? 1 : 0;
                        return {
                          ...item,
                          type: nextType,
                          allowMultiple: nextType === 'multiple',
                          options:
                            nextType === 'true_false'
                              ? ['True', 'False']
                              : item.options && item.options.length >= 2
                                ? item.options
                                : ['', '', '', ''],
                          correctIndex:
                            nextType === 'true_false' ? tfCorrect : existingIndices[0] ?? 0,
                          correctIndices:
                            nextType === 'true_false'
                              ? [tfCorrect]
                              : nextType === 'multiple'
                                ? existingIndices
                                : [existingIndices[0] ?? 0],
                          gapAnswers:
                            item.gapAnswers && item.gapAnswers.length > 0
                              ? item.gapAnswers
                              : [''],
                          matchingPairs:
                            item.matchingPairs && item.matchingPairs.length >= 2
                              ? item.matchingPairs
                              : [
                                  {id: 'p-1', left: '', right: ''},
                                  {id: 'p-2', left: '', right: ''},
                                ],
                          sampleAnswer: item.sampleAnswer || '',
                        };
                      }),
                    }));
                  };

                  return (
                    <div
                      key={q.id}
                      className="p-5 border border-blue-200 rounded-xl bg-blue-50/30 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="font-mono text-xs font-semibold text-orange-700">
                          {t.form.questionPrompt} {qIdx + 1}
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          <div
                            role="group"
                            aria-label={t.form.questionTypeLabel}
                            className="flex flex-wrap items-center gap-1 p-1 bg-white border border-blue-200 rounded-lg"
                          >
                            {(
                              [
                                ['single', t.form.singleChoiceType],
                                ['multiple', t.form.multiChoiceType],
                                ['true_false', t.form.trueFalseType],
                                ['fill_gaps', t.form.fillGapsType],
                                ['matching', t.form.matchingType],
                                ['open_ended', t.form.openEndedType],
                              ] as Array<[QuestionType, string]>
                            ).map(([typeKey, label]) => (
                              <button
                                key={typeKey}
                                type="button"
                                onClick={() => switchQuestionType(typeKey)}
                                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  qType === typeKey
                                    ? 'bg-blue-900 text-white'
                                    : 'text-slate-600 hover:text-blue-950'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>

                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                            <span>{t.form.points}:</span>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={q.points}
                              onChange={(e) => {
                                const pts = Math.max(1, Number(e.target.value) || 1);
                                setExamForm((p) => ({
                                  ...p,
                                  questions: p.questions.map((item, idx) =>
                                    idx === qIdx ? {...item, points: pts} : item,
                                  ),
                                }));
                              }}
                              className="w-16 h-8 px-2 bg-white border border-slate-300 rounded font-mono text-xs"
                            />
                          </label>
                          {examForm.questions.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExamForm((p) => ({
                                  ...p,
                                  questions: p.questions.filter((_, idx) => idx !== qIdx),
                                }))
                              }
                              className="text-xs text-red-700 hover:underline cursor-pointer"
                            >
                              {t.delete}
                            </button>
                          )}
                        </div>
                      </div>

                      <textarea
                        rows={
                          qType === 'single' || qType === 'multiple' || qType === 'true_false'
                            ? 2
                            : 3
                        }
                        required
                        value={q.prompt}
                        onChange={(e) => {
                          const val = e.target.value;
                          setExamForm((p) => ({
                            ...p,
                            questions: p.questions.map((item, idx) =>
                              idx === qIdx ? {...item, prompt: val} : item,
                            ),
                          }));
                        }}
                        placeholder={`${t.form.questionPrompt} ${qIdx + 1}...`}
                        className="w-full p-3 bg-white border border-slate-300 rounded-lg text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                      />

                      {qType === 'true_false' && (
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-slate-600">
                            {t.form.trueFalseLabel}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {[
                              {idx: 0, label: t.form.trueOption},
                              {idx: 1, label: t.form.falseOption},
                            ].map((opt) => {
                              const isSelected = q.correctIndex === opt.idx;
                              return (
                                <button
                                  key={opt.idx}
                                  type="button"
                                  onClick={() =>
                                    setExamForm((p) => ({
                                      ...p,
                                      questions: p.questions.map((item, i) =>
                                        i === qIdx
                                          ? {
                                              ...item,
                                              options: ['True', 'False'],
                                              correctIndex: opt.idx,
                                              correctIndices: [opt.idx],
                                            }
                                          : item,
                                      ),
                                    }))
                                  }
                                  className={`h-11 px-4 rounded-lg border text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                                    isSelected
                                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                                      : 'bg-white border-slate-300 text-slate-700 hover:bg-blue-50/50'
                                  }`}
                                >
                                  {opt.idx === 0 ? (
                                    <CheckCircle2
                                      className={`w-4 h-4 ${
                                        isSelected ? 'text-emerald-700' : 'text-slate-400'
                                      }`}
                                    />
                                  ) : (
                                    <XCircle
                                      className={`w-4 h-4 ${
                                        isSelected ? 'text-emerald-700' : 'text-slate-400'
                                      }`}
                                    />
                                  )}
                                  <span>{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {(qType === 'single' || qType === 'multiple') && (
                        <div className="space-y-2">
                          <p className="text-xs font-medium text-slate-600">
                            {qType === 'multiple' ? t.form.optionsLabelMulti : t.form.optionsLabel}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {q.options.map((opt, optIdx) => {
                              const currentCorrectList =
                                q.correctIndices && q.correctIndices.length > 0
                                  ? q.correctIndices
                                  : [q.correctIndex];
                              const isChecked =
                                qType === 'multiple'
                                  ? currentCorrectList.includes(optIdx)
                                  : q.correctIndex === optIdx;

                              return (
                                <div key={optIdx} className="flex items-center gap-2">
                                  <input
                                    type={qType === 'multiple' ? 'checkbox' : 'radio'}
                                    name={
                                      qType === 'multiple'
                                        ? `correct-${q.id}-${optIdx}`
                                        : `correct-${q.id}`
                                    }
                                    checked={isChecked}
                                    onChange={() =>
                                      setExamForm((p) => ({
                                        ...p,
                                        questions: p.questions.map((item, idx) => {
                                          if (idx !== qIdx) return item;
                                          if (qType !== 'multiple') {
                                            return {
                                              ...item,
                                              correctIndex: optIdx,
                                              correctIndices: [optIdx],
                                            };
                                          }
                                          const base =
                                            item.correctIndices && item.correctIndices.length > 0
                                              ? item.correctIndices
                                              : [item.correctIndex];
                                          const exists = base.includes(optIdx);
                                          let nextList: number[];
                                          if (exists) {
                                            nextList =
                                              base.length > 1
                                                ? base.filter((i) => i !== optIdx)
                                                : base;
                                          } else {
                                            nextList = [...base, optIdx].sort((a, b) => a - b);
                                          }
                                          return {
                                            ...item,
                                            correctIndex: nextList[0] ?? 0,
                                            correctIndices: nextList,
                                          };
                                        }),
                                      }))
                                    }
                                    aria-label={`${t.form.markCorrectAria} ${OPTION_LETTERS[optIdx]}`}
                                    className="w-4 h-4 accent-emerald-700 shrink-0 cursor-pointer"
                                  />
                                  <span className="font-mono text-xs text-slate-500 w-4 shrink-0">
                                    {OPTION_LETTERS[optIdx]}
                                  </span>
                                  <input
                                    type="text"
                                    required
                                    value={opt}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setExamForm((p) => ({
                                        ...p,
                                        questions: p.questions.map((item, idx) =>
                                          idx === qIdx
                                            ? {
                                                ...item,
                                                options: item.options.map((o, oIdx) =>
                                                  oIdx === optIdx ? val : o,
                                                ),
                                              }
                                            : item,
                                        ),
                                      }));
                                    }}
                                    placeholder={`${t.form.optionPlaceholder} ${OPTION_LETTERS[optIdx]}`}
                                    className="flex-1 h-9 px-3 bg-white border border-slate-300 rounded-lg text-base sm:text-sm text-slate-900"
                                  />
                                </div>
                              );
                            })}
                          </div>
                          {q.options.length < 6 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExamForm((p) => ({
                                  ...p,
                                  questions: p.questions.map((item, idx) =>
                                    idx === qIdx ? {...item, options: [...item.options, '']} : item,
                                  ),
                                }))
                              }
                              className="text-xs font-semibold text-orange-700 hover:text-orange-800 hover:underline cursor-pointer"
                            >
                              + {t.form.addOption}
                            </button>
                          )}
                        </div>
                      )}

                      {qType === 'fill_gaps' && (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-slate-600">{t.form.fillGapsHint}</p>
                            <button
                              type="button"
                              onClick={() => {
                                const matches = q.prompt.match(/_{2,}/g);
                                const targetCount = Math.max(1, matches ? matches.length : 1);
                                setExamForm((p) => ({
                                  ...p,
                                  questions: p.questions.map((item, idx) => {
                                    if (idx !== qIdx) return item;
                                    const current = item.gapAnswers || [''];
                                    const resized = Array.from(
                                      {length: targetCount},
                                      (_, gIdx) => current[gIdx] ?? '',
                                    );
                                    return {...item, gapAnswers: resized};
                                  }),
                                }));
                              }}
                              className="px-2.5 py-1 text-xs font-medium text-blue-900 bg-white border border-blue-200 hover:bg-blue-50 rounded-md whitespace-nowrap cursor-pointer"
                            >
                              {t.form.fillGapsSyncBtn}
                            </button>
                          </div>

                          <div className="space-y-2">
                            {gapAnswers.map((ans, gIdx) => (
                              <div key={gIdx} className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-blue-900 w-24 shrink-0">
                                  {t.form.gapLabel} {gIdx + 1}:
                                </span>
                                <input
                                  type="text"
                                  required
                                  value={ans}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setExamForm((p) => ({
                                      ...p,
                                      questions: p.questions.map((item, idx) =>
                                        idx === qIdx
                                          ? {
                                              ...item,
                                              gapAnswers: gapAnswers.map((g, i) =>
                                                i === gIdx ? val : g,
                                              ),
                                            }
                                          : item,
                                      ),
                                    }));
                                  }}
                                  placeholder={t.form.gapPlaceholder}
                                  className="flex-1 h-9 px-3 bg-white border border-slate-300 rounded-lg text-base sm:text-sm text-slate-900"
                                />
                                {gapAnswers.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExamForm((p) => ({
                                        ...p,
                                        questions: p.questions.map((item, idx) =>
                                          idx === qIdx
                                            ? {
                                                ...item,
                                                gapAnswers: gapAnswers.filter((_, i) => i !== gIdx),
                                              }
                                            : item,
                                        ),
                                      }))
                                    }
                                    className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                    aria-label={t.delete}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExamForm((p) => ({
                                ...p,
                                questions: p.questions.map((item, idx) =>
                                  idx === qIdx
                                    ? {...item, gapAnswers: [...gapAnswers, '']}
                                    : item,
                                ),
                              }))
                            }
                            className="text-xs font-semibold text-orange-700 hover:text-orange-800 hover:underline cursor-pointer"
                          >
                            + {t.form.addGap}
                          </button>
                        </div>
                      )}

                      {qType === 'matching' && (
                        <div className="space-y-3">
                          <p className="text-xs text-slate-600">{t.form.matchingHint}</p>
                          <div className="space-y-2.5">
                            {matchingPairs.map((pair, pIdx) => (
                              <div key={pair.id} className="flex items-center gap-2">
                                <span className="font-mono text-xs text-slate-500 w-5 shrink-0">
                                  {pIdx + 1}.
                                </span>
                                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    required
                                    value={pair.left}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setExamForm((p) => ({
                                        ...p,
                                        questions: p.questions.map((item, idx) =>
                                          idx === qIdx
                                            ? {
                                                ...item,
                                                matchingPairs: matchingPairs.map((mp, i) =>
                                                  i === pIdx ? {...mp, left: val} : mp,
                                                ),
                                              }
                                            : item,
                                        ),
                                      }));
                                    }}
                                    placeholder={t.form.matchLeftPlaceholder}
                                    className="h-9 px-3 bg-white border border-slate-300 rounded-lg text-base sm:text-sm text-slate-900"
                                  />
                                  <input
                                    type="text"
                                    required
                                    value={pair.right}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setExamForm((p) => ({
                                        ...p,
                                        questions: p.questions.map((item, idx) =>
                                          idx === qIdx
                                            ? {
                                                ...item,
                                                matchingPairs: matchingPairs.map((mp, i) =>
                                                  i === pIdx ? {...mp, right: val} : mp,
                                                ),
                                              }
                                            : item,
                                        ),
                                      }));
                                    }}
                                    placeholder={t.form.matchRightPlaceholder}
                                    className="h-9 px-3 bg-white border border-slate-300 rounded-lg text-base sm:text-sm text-slate-900"
                                  />
                                </div>
                                {matchingPairs.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExamForm((p) => ({
                                        ...p,
                                        questions: p.questions.map((item, idx) =>
                                          idx === qIdx
                                            ? {
                                                ...item,
                                                matchingPairs: matchingPairs.filter(
                                                  (_, i) => i !== pIdx,
                                                ),
                                              }
                                            : item,
                                        ),
                                      }))
                                    }
                                    className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                                    aria-label={t.delete}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                          {matchingPairs.length < 8 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExamForm((p) => ({
                                  ...p,
                                  questions: p.questions.map((item, idx) =>
                                    idx === qIdx
                                      ? {
                                          ...item,
                                          matchingPairs: [
                                            ...matchingPairs,
                                            {
                                              id: `p-${Math.random().toString(36).slice(2, 7)}`,
                                              left: '',
                                              right: '',
                                            },
                                          ],
                                        }
                                      : item,
                                  ),
                                }))
                              }
                              className="text-xs font-semibold text-orange-700 hover:text-orange-800 hover:underline cursor-pointer"
                            >
                              + {t.form.addPair}
                            </button>
                          )}
                        </div>
                      )}

                      {qType === 'open_ended' && (
                        <div className="space-y-3">
                          <div className="p-3 rounded-lg bg-orange-50/70 border border-orange-200 text-xs text-orange-950">
                            {t.form.openEndedHint}
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">
                              {t.form.sampleAnswerLabel}
                            </label>
                            <textarea
                              rows={3}
                              value={q.sampleAnswer || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setExamForm((p) => ({
                                  ...p,
                                  questions: p.questions.map((item, idx) =>
                                    idx === qIdx ? {...item, sampleAnswer: val} : item,
                                  ),
                                }));
                              }}
                              placeholder={t.form.sampleAnswerPlaceholder}
                              className="w-full p-3 bg-white border border-slate-300 rounded-lg text-base sm:text-sm text-slate-900"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
          </div>

          <div className="pt-4 border-t border-blue-100 flex flex-wrap items-center justify-end gap-3">
            {!examForm.isPermanent && (
              <button
                type="button"
                disabled={savingExam}
                onClick={() => saveExamWithOptions(true)}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{t.form.savePermanentBtn}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={savingExam}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {savingExam ? t.form.saving : editingCode ? t.form.updateExam : t.form.saveExam}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'results' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 border border-blue-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-blue-100">
            <div className="p-5">
              <p className="text-xs text-slate-500">{t.gradebook.totalAttempts}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-blue-950">
                {gradebookStats.total}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{t.gradebook.avgScore}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-orange-600">
                {gradebookStats.avgPercent}%
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{t.gradebook.passRate}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-blue-950">
                {gradebookStats.passRate}%
              </p>
            </div>
          </div>

          <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 flex-1">
                <select
                  value={filterExamCode}
                  onChange={(e) => setFilterExamCode(e.target.value)}
                  className="h-10 px-3 bg-white border border-blue-200 rounded-lg text-sm text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                >
                  <option value="ALL">{t.gradebook.filterAll}</option>
                  {exams.map((ex) => (
                    <option key={ex.code} value={ex.code}>
                      {ex.code} — {ex.title}
                    </option>
                  ))}
                </select>

                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search className="w-4 h-4 text-orange-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchStudent}
                    onChange={(e) => setSearchStudent(e.target.value)}
                    placeholder={t.gradebook.searchPlaceholder}
                    className="w-full h-10 pl-9 pr-3 bg-white border border-blue-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={filteredSubmissions.length === 0}
                onClick={handleExportCsv}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{t.gradebook.exportCsv}</span>
              </button>
            </div>

            {filteredSubmissions.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">
                {t.gradebook.empty}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-blue-100 text-xs text-blue-900/70">
                      <th className="py-3 pr-4 font-medium">{t.gradebook.student}</th>
                      <th className="py-3 px-4 font-medium">{t.gradebook.examCode}</th>
                      <th className="py-3 px-4 font-medium">{t.gradebook.score}</th>
                      <th className="py-3 px-4 font-medium">{t.gradebook.percent}</th>
                      <th className="py-3 px-4 font-medium">{t.gradebook.status}</th>
                      <th className="py-3 px-4 font-medium">{t.gradebook.duration}</th>
                      <th className="py-3 px-4 font-medium">{t.gradebook.date}</th>
                      <th className="py-3 pl-4 font-medium text-right">{t.gradebook.actions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50">
                    {filteredSubmissions.map((sub) => (
                      <tr key={sub.id} className="hover:bg-blue-50/40">
                        <td className="py-3.5 pr-4 font-medium text-blue-950">
                          {sub.studentName}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs font-semibold text-orange-700">
                          {sub.examCode}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-900">
                          {sub.score}/{sub.totalPoints}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums font-semibold text-blue-950">
                          {sub.percentage}%
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                sub.passed ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {sub.passed ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5" />
                              )}
                              <span>{sub.passed ? t.gradebook.passed : t.gradebook.failed}</span>
                            </span>
                            {sub.hasPendingManualGrading && (
                              <div className="flex items-center gap-1 text-[11px] font-medium text-orange-700">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>{t.gradebook.pendingReviewBadge}</span>
                              </div>
                            )}
                            {sub.proctoring &&
                              (sub.proctoring.tabSwitchCount > 0 ||
                                sub.proctoring.autoSubmittedReason) && (
                                <div className="flex items-center gap-1 text-[11px] font-medium text-red-700">
                                  <ShieldAlert className="w-3 h-3 shrink-0" />
                                  <span>
                                    {t.gradebook.tabSwitchesLabel} {sub.proctoring.tabSwitchCount}
                                  </span>
                                </div>
                              )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600">
                          {formatDuration(sub.timeSpentSeconds)}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500">
                          {new Date(sub.submittedAt).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 pl-4 text-right whitespace-nowrap space-x-2">
                          {sub.details.length > 0 && (
                            <button
                              type="button"
                              onClick={() => openInspectSubmission(sub)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:text-orange-700 hover:underline cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{t.gradebook.viewDetails}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({
                                type: 'submission',
                                id: sub.id,
                                label: `${sub.studentName} (${sub.examCode})`,
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <form
            onSubmit={handleUpdateGradingSettings}
            className="bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-5"
          >
            <h2 className="font-display text-lg font-bold text-blue-950">
              {t.settings.gradingHeading}
            </h2>

            <div>
              <label className="block text-sm font-medium text-blue-950 mb-1.5">
                {t.settings.passMarkLabel}
              </label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={passMarkSettings.defaultPassMarkPercent}
                onChange={(e) => {
                  const num = e.target.value === '' ? 0 : Number(e.target.value);
                  setPassMarkSettings((prev) => ({
                    ...prev,
                    defaultPassMarkPercent: Number.isFinite(num)
                      ? Math.max(0, Math.min(100, Math.round(num)))
                      : 70,
                  }));
                }}
                className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg font-mono text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                <p className="font-mono font-semibold">
                  &gt;= {passMarkSettings.defaultPassMarkPercent}%
                </p>
                <p className="mt-0.5 font-medium">{t.settings.passedRuleLabel}</p>
              </div>
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900">
                <p className="font-mono font-semibold">
                  &lt; {passMarkSettings.defaultPassMarkPercent}%
                </p>
                <p className="mt-0.5 font-medium">{t.settings.failedRuleLabel}</p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 text-sm text-blue-950 cursor-pointer">
              <input
                type="checkbox"
                checked={passMarkSettings.enforceGlobalPassMark}
                onChange={(e) =>
                  setPassMarkSettings((prev) => ({
                    ...prev,
                    enforceGlobalPassMark: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-blue-800"
              />
              <span>{t.settings.enforceGlobalLabel}</span>
            </label>

            <div>
              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {t.settings.saveGradingBtn}
              </button>
            </div>
          </form>

          <form
            onSubmit={handleUpdatePasscode}
            className="bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-5"
          >
            <h2 className="font-display text-lg font-bold text-blue-950">
              {t.settings.heading}
            </h2>
            <div>
              <label className="block text-sm font-medium text-blue-950 mb-1.5">
                {t.settings.currentLabel}
              </label>
              <input
                type="password"
                required
                value={currentPasscode}
                onChange={(e) => setCurrentPasscode(e.target.value)}
                className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-blue-950 mb-1.5">
                {t.settings.newLabel}
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
            >
              {t.settings.saveBtn}
            </button>
          </form>

          <form
            onSubmit={handleUpdateGoogleVerification}
            className="lg:col-span-2 bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <h2 className="font-display text-lg font-bold text-blue-950 flex items-center gap-2">
                  <Globe className="w-5 h-5 text-orange-600 shrink-0" />
                  <span>{t.settings.googleHeading}</span>
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">{t.settings.googleDesc}</p>
              </div>
              <a
                href="https://search.google.com/search-console"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <span>{t.settings.openGoogleConsole}</span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200 space-y-1.5">
                <p className="text-xs font-semibold text-blue-950">{t.settings.websiteUrlLabel}</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-xs text-blue-900 break-all">
                    {passMarkSettings.publicAppUrl?.trim() ||
                      (typeof window !== 'undefined' ? window.location.origin : '')}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopySeoValue(
                        'url',
                        passMarkSettings.publicAppUrl?.trim() ||
                          (typeof window !== 'undefined' ? window.location.origin : ''),
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-md hover:bg-blue-100/70 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedSeoField === 'url' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedSeoField === 'url' ? t.settings.copiedBtn : t.settings.copyBtn}
                    </span>
                  </button>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200 space-y-1.5">
                <p className="text-xs font-semibold text-blue-950">{t.settings.sitemapUrlLabel}</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-xs text-blue-900 break-all">
                    {`${
                      passMarkSettings.publicAppUrl?.trim().replace(/\/+$/, '') ||
                      (typeof window !== 'undefined' ? window.location.origin : '')
                    }/sitemap.xml`}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopySeoValue(
                        'sitemap',
                        `${
                          passMarkSettings.publicAppUrl?.trim().replace(/\/+$/, '') ||
                          (typeof window !== 'undefined' ? window.location.origin : '')
                        }/sitemap.xml`,
                      )
                    }
                    className="px-2.5 py-1 text-xs font-medium text-blue-900 bg-white border border-blue-200 rounded-md hover:bg-blue-100/70 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedSeoField === 'sitemap' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedSeoField === 'sitemap' ? t.settings.copiedBtn : t.settings.copyBtn}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <ol className="space-y-1 text-xs sm:text-sm text-slate-700 bg-slate-50 border border-blue-100 rounded-lg p-4">
              <li>{t.settings.googleStep1}</li>
              <li>{t.settings.googleStep2}</li>
              <li>{t.settings.googleStep3}</li>
              <li>{t.settings.googleStep4}</li>
            </ol>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-blue-950 mb-1.5">
                  {t.settings.publicAppUrlLabel}
                </label>
                <input
                  type="url"
                  value={passMarkSettings.publicAppUrl || ''}
                  onChange={(e) =>
                    setPassMarkSettings((prev) => ({
                      ...prev,
                      publicAppUrl: e.target.value,
                    }))
                  }
                  placeholder={t.settings.publicAppUrlPlaceholder}
                  className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-blue-950 mb-1.5">
                  {t.settings.verificationLabel}
                </label>
                <input
                  type="text"
                  value={passMarkSettings.googleSiteVerification || ''}
                  onChange={(e) =>
                    setPassMarkSettings((prev) => ({
                      ...prev,
                      googleSiteVerification: e.target.value,
                    }))
                  }
                  placeholder={t.settings.verificationPlaceholder}
                  className="w-full h-11 px-3.5 bg-white border border-blue-200 rounded-lg font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
              </div>
            </div>

            <div>
              <button
                type="submit"
                disabled={savingGoogleSeo}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {t.settings.saveGoogleBtn}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>

    {confirmDelete && (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 bg-blue-950/50 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div className="bg-white border border-blue-200 rounded-xl max-w-md w-full p-6 space-y-4">
          <h3 className="font-display text-lg font-bold text-blue-950">{t.deleteConfirm}</h3>
          <p className="text-sm text-slate-600">{confirmDelete.label}</p>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="px-4 py-2 text-sm font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
            >
              {t.form.cancelEdit}
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="px-4 py-2 text-sm font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
            >
              {t.delete}
            </button>
          </div>
        </div>
      </div>
    )}

    {inspectSubmission && (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 bg-blue-950/50 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div className="bg-white border border-blue-200 rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-blue-100">
            <div>
              <p className="font-mono text-xs font-semibold text-orange-700">
                {inspectSubmission.examCode}
              </p>
              <h3 className="font-display text-lg font-bold text-blue-950">
                {inspectSubmission.studentName} — {inspectSubmission.score}/
                {inspectSubmission.totalPoints} ({inspectSubmission.percentage}%)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setInspectSubmission(null)}
              className="p-1.5 text-slate-500 hover:text-blue-950 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {inspectSubmission.proctoring && (
            <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-sm font-semibold text-blue-950 flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-orange-600" />
                  <span>{t.gradebook.proctoringReportTitle}</span>
                </h4>
                {inspectSubmission.proctoring.autoSubmittedReason && (
                  <span className="font-semibold text-red-700 inline-flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{t.gradebook.autoSubmittedTag}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <p className="text-slate-500">{t.gradebook.cameraStatusLabel}</p>
                  <p
                    className={`mt-0.5 font-semibold ${
                      inspectSubmission.proctoring.cameraActive
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {inspectSubmission.proctoring.cameraActive
                      ? t.gradebook.cameraVerified
                      : t.gradebook.cameraNotActive}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <p className="text-slate-500">{t.gradebook.tabSwitchesLabel}</p>
                  <p className="mt-0.5 font-mono font-semibold text-blue-950">
                    {inspectSubmission.proctoring.tabSwitchCount}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <p className="text-slate-500">{t.gradebook.fullscreenExitsLabel}</p>
                  <p className="mt-0.5 font-mono font-semibold text-blue-950">
                    {inspectSubmission.proctoring.fullscreenExitCount}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <p className="text-slate-500">{t.gradebook.copyAttemptsLabel}</p>
                  <p className="mt-0.5 font-mono font-semibold text-blue-950">
                    {inspectSubmission.proctoring.copyAttemptCount}
                  </p>
                </div>
              </div>

              {inspectSubmission.proctoring.snapshots.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-medium text-blue-950">{t.gradebook.snapshotsLabel}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {inspectSubmission.proctoring.snapshots.map((snap, sIdx) => (
                      <img
                        key={sIdx}
                        src={snap}
                        alt={`Proctoring snapshot ${sIdx + 1}`}
                        className="w-full aspect-[4/3] object-cover rounded-lg border border-blue-200 bg-slate-900"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="divide-y divide-blue-100 text-sm">
            {inspectSubmission.details.map((d, idx) => {
              const dType: QuestionType =
                d.questionType || (d.allowMultiple ? 'multiple' : 'single');

              if (dType === 'fill_gaps') {
                const expectedGaps = d.gapAnswers || [];
                const studentGaps = d.studentGapAnswers || [];
                return (
                  <div key={d.questionId} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-blue-950">
                        {idx + 1}. {d.prompt}
                      </p>
                      <span className="font-mono text-xs font-semibold text-blue-900 shrink-0 tabular-nums">
                        {d.pointsEarned}/{d.maxPoints}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs sm:text-sm">
                      {expectedGaps.map((exp, gIdx) => (
                        <div key={gIdx} className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs text-slate-500">
                            {t.form.gapLabel} {gIdx + 1}:
                          </span>
                          <span className="font-medium text-blue-950">
                            {studentGaps[gIdx] || t.gradebook.noneLabel}
                          </span>
                          <span className="text-emerald-700">
                            ({t.gradebook.correctLabel} {exp})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }

              if (dType === 'matching') {
                const pairs = d.matchingPairs || [];
                const studentMatches = d.studentMatches || [];
                return (
                  <div key={d.questionId} className="py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-blue-950">
                        {idx + 1}. {d.prompt}
                      </p>
                      <span className="font-mono text-xs font-semibold text-blue-900 shrink-0 tabular-nums">
                        {d.pointsEarned}/{d.maxPoints}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs sm:text-sm">
                      {pairs.map((pair, pIdx) => {
                        const chosen = studentMatches[pIdx] || '';
                        const ok =
                          chosen.trim().toLowerCase() === pair.right.trim().toLowerCase();
                        return (
                          <div key={pair.id} className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-blue-950">{pair.left}</span>
                            <span className="text-slate-400">→</span>
                            <span className={ok ? 'text-emerald-700 font-medium' : 'text-red-700'}>
                              {chosen || t.gradebook.noneLabel}
                            </span>
                            {!ok && (
                              <span className="text-emerald-700">
                                ({t.gradebook.correctLabel} {pair.right})
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              if (dType === 'open_ended') {
                return (
                  <div key={d.questionId} className="py-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-medium text-blue-950">
                        {idx + 1}. {d.prompt}
                      </p>
                      <span className="font-mono text-xs font-semibold text-orange-700 shrink-0 tabular-nums">
                        {d.pointsEarned}/{d.maxPoints}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-50 border border-blue-100 text-slate-800 whitespace-pre-wrap">
                      {d.openEndedText || (
                        <span className="italic text-slate-400">{t.gradebook.noneLabel}</span>
                      )}
                    </div>
                    {d.sampleAnswer && (
                      <p className="text-xs text-slate-600">
                        <strong className="text-blue-950">{t.form.sampleAnswerLabel}:</strong>{' '}
                        {d.sampleAnswer}
                      </p>
                    )}
                    <div className="flex items-center gap-2.5 pt-1">
                      <label className="text-xs font-medium text-blue-950">
                        {t.gradebook.awardedPointsLabel}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={d.maxPoints}
                        step={0.5}
                        value={manualGrades[d.questionId] ?? String(d.pointsEarned ?? 0)}
                        onChange={(e) =>
                          setManualGrades((prev) => ({
                            ...prev,
                            [d.questionId]: e.target.value,
                          }))
                        }
                        className="w-24 h-8 px-2.5 bg-white border border-blue-200 rounded-md font-mono text-xs text-slate-900"
                      />
                      <span className="font-mono text-xs text-slate-500">/ {d.maxPoints}</span>
                    </div>
                  </div>
                );
              }

              const selectedList =
                Array.isArray(d.selectedIndices) && d.selectedIndices.length > 0
                  ? d.selectedIndices
                  : d.selectedIndex !== null
                    ? [d.selectedIndex]
                    : [];
              const correctList =
                Array.isArray(d.correctIndices) && d.correctIndices.length > 0
                  ? d.correctIndices
                  : [d.correctIndex];
              const formatChoiceLabel = (i: number) =>
                dType === 'true_false'
                  ? i === 0
                    ? t.gradebook.trueOption
                    : t.gradebook.falseOption
                  : `${OPTION_LETTERS[i]}. ${d.options[i] ?? ''}`;

              return (
                <div key={d.questionId} className="py-3.5 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium text-blue-950">
                      {idx + 1}. {d.prompt}
                    </p>
                    <span className="font-mono text-xs font-semibold text-blue-900 shrink-0 tabular-nums">
                      {d.pointsEarned}/{d.maxPoints}
                    </span>
                  </div>
                  <p className={d.isCorrect ? 'text-emerald-700' : 'text-red-700'}>
                    {t.gradebook.selectedLabel}{' '}
                    {selectedList.length > 0
                      ? selectedList.map(formatChoiceLabel).join(', ')
                      : t.gradebook.noneLabel}
                  </p>
                  {!d.isCorrect && (
                    <p className="text-emerald-700">
                      {t.gradebook.correctLabel}{' '}
                      {correctList.map(formatChoiceLabel).join(', ')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {inspectSubmission.details.some(
            (d) => d.questionType === 'open_ended' || d.needsManualGrading,
          ) && (
            <div className="pt-4 border-t border-blue-100 flex justify-end gap-3">
              <button
                type="button"
                disabled={savingGrades}
                onClick={handleSaveManualGrades}
                className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {savingGrades ? t.gradebook.savingGradesBtn : t.gradebook.saveGradesBtn}
              </button>
            </div>
          )}
        </div>
      </div>
    )}
  </div>
  );
};
