import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  AlignLeft,
  Camera,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Link2,
  Lock,
  LogOut,
  Maximize2,
  Send,
  ShieldAlert,
  Square,
  Type,
  XCircle,
} from 'lucide-react';
import {submitExamAnswers} from '../lib/api';
import {copy} from '../lib/i18n';
import type {
  Language,
  ProctoringSummary,
  ProctoringViolation,
  QuestionType,
  StudentAnswerValue,
  StudentExamPaper,
  StudentQuestion,
  Submission,
} from '../types/exam';

interface ExamRoomProps {
  lang: Language;
  studentName: string;
  exam: StudentExamPaper;
  onComplete: (
    submission: Submission,
    showResultsImmediately: boolean,
    passMarkPercent: number,
  ) => void;
  onExit: () => void;
}

interface DraftState {
  answers: Record<string, StudentAnswerValue>;
  flagged: string[];
  startedAtMs: number;
  hasStarted?: boolean;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function resolveStudentQType(q: StudentQuestion): QuestionType {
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

function isQuestionAnswered(q: StudentQuestion, val: StudentAnswerValue | undefined): boolean {
  const qType = resolveStudentQType(q);
  if (qType === 'fill_gaps' || qType === 'matching') {
    return Array.isArray(val) && val.some((v) => String(v ?? '').trim().length > 0);
  }
  if (qType === 'open_ended') {
    return typeof val === 'string' && val.trim().length > 0;
  }
  return Array.isArray(val) && val.length > 0;
}

function formatGapPrompt(prompt: string): string {
  let idx = 0;
  return prompt.replace(/_{2,}/g, () => {
    idx += 1;
    return `[${idx}] _____`;
  });
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function normalizeDraftAnswers(raw: unknown): Record<string, StudentAnswerValue> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, StudentAnswerValue> = {};
  for (const [qId, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === 'string') {
      if (val.length > 0) result[qId] = val;
    } else if (Array.isArray(val)) {
      if (val.some((v) => typeof v === 'string')) {
        result[qId] = val.map((v) => (typeof v === 'string' ? v : String(v ?? '')));
      } else {
        const cleaned = Array.from(
          new Set(val.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0)),
        );
        if (cleaned.length > 0) result[qId] = cleaned;
      }
    } else if (typeof val === 'number' && Number.isInteger(val) && val >= 0) {
      result[qId] = [val];
    }
  }
  return result;
}

function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamRoom: React.FC<ExamRoomProps> = ({
  lang,
  studentName,
  exam,
  onComplete,
  onExit,
}) => {
  const t = copy[lang].examRoom;
  const draftKey = `mp_exam_draft_${exam.code}_${studentName.trim().toLowerCase()}`;

  const requireCamera = exam.requireCamera !== false;
  const lockBrowserTab = exam.lockBrowserTab !== false;
  const maxTabSwitches = Math.max(1, Math.min(5, exam.maxTabSwitches ?? 2));
  const needsGate = requireCamera || lockBrowserTab;

  const [initialDraft] = useState<DraftState>(() => {
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          answers?: unknown;
          flagged?: unknown;
          startedAtMs?: unknown;
          hasStarted?: unknown;
        };
        if (parsed && typeof parsed.startedAtMs === 'number') {
          return {
            answers: normalizeDraftAnswers(parsed.answers),
            flagged: Array.isArray(parsed.flagged) ? parsed.flagged.map(String) : [],
            startedAtMs: parsed.startedAtMs,
            hasStarted: Boolean(parsed.hasStarted),
          };
        }
      }
    } catch {
      // ignore storage errors
    }
    return {
      answers: {},
      flagged: [],
      startedAtMs: Date.now(),
      hasStarted: !needsGate,
    };
  });

  const [examStarted, setExamStarted] = useState<boolean>(!needsGate);
  const startedAtMsRef = useRef<number>(
    initialDraft.hasStarted ? initialDraft.startedAtMs : Date.now(),
  );

  const [answers, setAnswers] = useState<Record<string, StudentAnswerValue>>(initialDraft.answers);
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set(initialDraft.flagged));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const totalDurationSeconds = exam.durationMinutes * 60;
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (!initialDraft.hasStarted && needsGate) return totalDurationSeconds;
    const elapsed = Math.floor((Date.now() - initialDraft.startedAtMs) / 1000);
    return Math.max(0, totalDurationSeconds - elapsed);
  });

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>(
    requireCamera ? 'starting' : 'idle',
  );
  const [cameraLost, setCameraLost] = useState(false);
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [violationOverlay, setViolationOverlay] = useState<'tab' | 'fullscreen' | null>(null);
  const [copyToast, setCopyToast] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraActiveRef = useRef(false);
  const enteredFullscreenRef = useRef(false);
  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const tabSwitchCountRef = useRef(0);
  const fullscreenExitCountRef = useRef(0);
  const copyAttemptCountRef = useRef(0);
  const violationsRef = useRef<ProctoringViolation[]>([]);
  const snapshotsRef = useRef<string[]>([]);
  const autoSubmittedReasonRef = useRef<string | undefined>(undefined);
  const lastViolationAtRef = useRef(0);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    cameraActiveRef.current = false;
  }, []);

  const attachStreamToVideo = useCallback(() => {
    if (videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      videoRef.current.play().catch(() => {
        // autoplay handled by browser muted/playsInline
      });
    }
  }, []);

  const captureSnapshot = useCallback(() => {
    if (snapshotsRef.current.length >= 4) return;
    const video = videoRef.current;
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, 240, 180);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.5);
      if (dataUrl.startsWith('data:image/jpeg;base64,')) {
        snapshotsRef.current.push(dataUrl);
      }
    } catch {
      // ignore canvas errors
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (!requireCamera) return true;
    setCameraStatus('starting');
    stopCameraStream();
    try {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw new Error('Camera unavailable');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: 'user', width: {ideal: 320}, height: {ideal: 240}},
        audio: false,
      });
      streamRef.current = stream;
      cameraActiveRef.current = true;
      setCameraStatus('active');
      setCameraLost(false);
      window.setTimeout(attachStreamToVideo, 50);
      return true;
    } catch {
      cameraActiveRef.current = false;
      setCameraStatus('error');
      return false;
    }
  }, [attachStreamToVideo, requireCamera, stopCameraStream]);

  useEffect(() => {
    if (requireCamera) {
      startCamera();
    }
    return () => {
      stopCameraStream();
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }, [requireCamera, startCamera, stopCameraStream]);

  useEffect(() => {
    attachStreamToVideo();
  }, [attachStreamToVideo, examStarted, cameraStatus]);

  useEffect(() => {
    if (!examStarted) return;
    try {
      const payload: DraftState = {
        answers,
        flagged: Array.from(flagged),
        startedAtMs: startedAtMsRef.current,
        hasStarted: true,
      };
      localStorage.setItem(draftKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota
    }
  }, [answers, draftKey, examStarted, flagged]);

  const performSubmit = useCallback(async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    setViolationOverlay(null);

    if (cameraActiveRef.current && snapshotsRef.current.length < 4) {
      captureSnapshot();
    }

    const timeSpentSeconds = Math.min(
      totalDurationSeconds,
      Math.max(1, Math.floor((Date.now() - startedAtMsRef.current) / 1000)),
    );

    const proctoring: ProctoringSummary = {
      cameraRequired: requireCamera,
      cameraActive: cameraActiveRef.current,
      tabLockEnabled: lockBrowserTab,
      tabSwitchCount: tabSwitchCountRef.current,
      fullscreenExitCount: fullscreenExitCountRef.current,
      copyAttemptCount: copyAttemptCountRef.current,
      autoSubmittedReason: autoSubmittedReasonRef.current,
      violations: violationsRef.current,
      snapshots: snapshotsRef.current,
    };

    try {
      const result = await submitExamAnswers({
        studentName,
        examCode: exam.code,
        answers: answersRef.current,
        timeSpentSeconds,
        proctoring,
      });
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      stopCameraStream();
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      onComplete(result.submission, result.showResultsImmediately, result.passMarkPercent);
    } catch (err) {
      submittedRef.current = false;
      setIsSubmitting(false);
      setSubmitError(err instanceof Error ? err.message : t.submitErrorFallback);
    }
  }, [
    captureSnapshot,
    draftKey,
    exam.code,
    lockBrowserTab,
    onComplete,
    requireCamera,
    stopCameraStream,
    studentName,
    t.submitErrorFallback,
    totalDurationSeconds,
  ]);

  const handleConfirmStartExam = async () => {
    if (requireCamera && cameraStatus !== 'active') {
      const ok = await startCamera();
      if (!ok) return;
    }
    if (!initialDraft.hasStarted) {
      startedAtMsRef.current = Date.now();
    }
    if (lockBrowserTab && document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
      } catch {
        // Some mobile browsers (e.g. iOS Safari) do not support Fullscreen API
      }
    }
    setExamStarted(true);
    window.setTimeout(() => {
      attachStreamToVideo();
      captureSnapshot();
    }, 300);
  };

  useEffect(() => {
    if (!examStarted) return;
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtMsRef.current) / 1000);
      const remaining = Math.max(0, totalDurationSeconds - elapsed);
      setSecondsLeft(remaining);
      if (remaining <= 0 && !submittedRef.current) {
        window.clearInterval(timer);
        performSubmit();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [examStarted, performSubmit, totalDurationSeconds]);

  // Monitor mid-exam camera health
  useEffect(() => {
    if (!examStarted || !requireCamera) return;
    const checker = window.setInterval(() => {
      if (submittedRef.current) return;
      const track = streamRef.current?.getVideoTracks()[0];
      const live = Boolean(track && track.readyState === 'live' && track.enabled);
      if (!live) {
        cameraActiveRef.current = false;
        setCameraLost((prev) => {
          if (!prev) {
            violationsRef.current.push({
              type: 'camera_lost',
              timestamp: new Date().toISOString(),
            });
          }
          return true;
        });
      }
    }, 3000);
    return () => window.clearInterval(checker);
  }, [examStarted, requireCamera]);

  // Strict tab-switch, window-blur, fullscreen, and copy/paste lockdown
  useEffect(() => {
    if (!examStarted || !lockBrowserTab) return;

    const recordViolation = (type: 'tab_switch' | 'window_blur' | 'fullscreen_exit') => {
      if (submittedRef.current) return;
      const now = Date.now();
      if (now - lastViolationAtRef.current < 600) return;
      lastViolationAtRef.current = now;

      captureSnapshot();
      violationsRef.current.push({type, timestamp: new Date().toISOString()});

      if (type === 'fullscreen_exit') {
        fullscreenExitCountRef.current += 1;
      }
      tabSwitchCountRef.current += 1;
      const count = tabSwitchCountRef.current;
      setTabSwitchCount(count);

      if (count >= maxTabSwitches) {
        autoSubmittedReasonRef.current = t.autoSubmitReasonText;
        performSubmit();
      } else {
        setViolationOverlay(type === 'fullscreen_exit' ? 'fullscreen' : 'tab');
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        recordViolation('tab_switch');
      }
    };

    const handleWindowBlur = () => {
      window.setTimeout(() => {
        if (submittedRef.current) return;
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'SELECT') return;
        if (!document.hasFocus()) {
          recordViolation('window_blur');
        }
      }, 150);
    };

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && enteredFullscreenRef.current && !submittedRef.current) {
        recordViolation('fullscreen_exit');
      }
    };

    const blockClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
      copyAttemptCountRef.current += 1;
      violationsRef.current.push({type: 'copy_attempt', timestamp: new Date().toISOString()});
      setCopyToast(true);
      window.setTimeout(() => setCopyToast(false), 2500);
    };

    const blockShortcutKeys = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (
        e.key === 'F12' ||
        (mod && ['c', 'v', 'x', 'u', 's', 'p', 't', 'n', 'w'].includes(key)) ||
        (mod && e.shiftKey && ['i', 'j', 'c'].includes(key))
      ) {
        e.preventDefault();
        if (mod && ['c', 'v', 'x'].includes(key)) {
          copyAttemptCountRef.current += 1;
          setCopyToast(true);
          window.setTimeout(() => setCopyToast(false), 2500);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('copy', blockClipboard);
    document.addEventListener('cut', blockClipboard);
    document.addEventListener('paste', blockClipboard);
    window.addEventListener('keydown', blockShortcutKeys);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('copy', blockClipboard);
      document.removeEventListener('cut', blockClipboard);
      document.removeEventListener('paste', blockClipboard);
      window.removeEventListener('keydown', blockShortcutKeys);
    };
  }, [captureSnapshot, examStarted, lockBrowserTab, maxTabSwitches, performSubmit, t.autoSubmitReasonText]);

  const currentQuestion = exam.questions[currentIndex];
  const answeredCount = exam.questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length;
  const unansweredCount = exam.questions.length - answeredCount;
  const isLowTime = secondsLeft <= 300;

  const selectOption = useCallback(
    (questionId: string, optIdx: number, allowMultiple: boolean) => {
      setAnswers((prev) => {
        const rawCurrent = prev[questionId];
        const current = Array.isArray(rawCurrent)
          ? rawCurrent.filter((v): v is number => typeof v === 'number')
          : [];
        if (!allowMultiple) {
          return {...prev, [questionId]: [optIdx]};
        }
        const exists = current.includes(optIdx);
        const next = exists
          ? current.filter((i) => i !== optIdx)
          : [...current, optIdx].sort((a, b) => a - b);
        if (next.length === 0) {
          const copyMap = {...prev};
          delete copyMap[questionId];
          return copyMap;
        }
        return {...prev, [questionId]: next};
      });
    },
    [],
  );

  const setArraySlotAnswer = useCallback(
    (questionId: string, slotIndex: number, totalSlots: number, value: string) => {
      setAnswers((prev) => {
        const existing = Array.isArray(prev[questionId])
          ? (prev[questionId] as unknown[]).map((v) => String(v ?? ''))
          : [];
        const next = Array.from({length: totalSlots}, (_, idx) =>
          idx === slotIndex ? value : existing[idx] ?? '',
        );
        return {...prev, [questionId]: next};
      });
    },
    [],
  );

  const setOpenEndedAnswer = useCallback((questionId: string, value: string) => {
    setAnswers((prev) => ({...prev, [questionId]: value}));
  }, []);

  useEffect(() => {
    if (!examStarted) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showConfirmModal || violationOverlay || cameraLost) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        return;
      }
      if (e.key === 'ArrowRight') {
        setCurrentIndex((prev) => Math.min(exam.questions.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      } else if (currentQuestion) {
        const qType = resolveStudentQType(currentQuestion);
        if (qType === 'true_false') {
          const lower = e.key.toLowerCase();
          if (e.key === '1' || lower === 'a' || lower === 't') {
            selectOption(currentQuestion.id, 0, false);
          } else if (e.key === '2' || lower === 'b' || lower === 'f') {
            selectOption(currentQuestion.id, 1, false);
          }
          return;
        }
        if (qType !== 'single' && qType !== 'multiple') return;
        const numIdx = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
        const letterIdx = ['a', 'b', 'c', 'd', 'e', 'f'].indexOf(e.key.toLowerCase());
        const idx = numIdx !== -1 ? numIdx : letterIdx;
        if (idx !== -1 && idx < currentQuestion.options.length) {
          selectOption(currentQuestion.id, idx, qType === 'multiple');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    cameraLost,
    currentQuestion,
    exam.questions.length,
    examStarted,
    selectOption,
    showConfirmModal,
    violationOverlay,
  ]);

  const toggleFlag = (questionId: string) => {
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) {
        next.delete(questionId);
      } else {
        next.add(questionId);
      }
      return next;
    });
  };

  const handleReturnFromViolation = async () => {
    if (lockBrowserTab && document.documentElement.requestFullscreen) {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
          enteredFullscreenRef.current = true;
        }
      } catch {
        // ignore fullscreen rejection on unsupported browsers
      }
    }
    setViolationOverlay(null);
  };

  const handleExitExam = () => {
    stopCameraStream();
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    onExit();
  };

  if (!examStarted) {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-slate-50 py-8 sm:py-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-blue-100">
              <div>
                <p className="font-mono text-xs font-semibold text-orange-700">
                  {exam.code} · {exam.subject}
                </p>
                <h1 className="mt-1 font-display text-xl sm:text-2xl font-bold text-blue-950">
                  {t.proctoringTitle}
                </h1>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {t.proctoringDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={handleExitExam}
                className="px-3 py-2 text-xs font-medium text-blue-900 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t.exitExam}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              <div className="md:col-span-7 space-y-3 text-sm text-slate-700">
                {requireCamera && (
                  <div className="p-3.5 rounded-lg bg-blue-50/70 border border-blue-200 flex items-start gap-2.5">
                    <Camera className="w-4 h-4 text-blue-800 shrink-0 mt-0.5" />
                    <span>{t.cameraRule}</span>
                  </div>
                )}
                {lockBrowserTab && (
                  <>
                    <div className="p-3.5 rounded-lg bg-orange-50/70 border border-orange-200 flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-orange-700 shrink-0 mt-0.5" />
                      <span>{t.tabLockRule}</span>
                    </div>
                    <div className="p-3.5 rounded-lg bg-red-50/70 border border-red-200 flex items-start gap-2.5 text-red-900">
                      <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                      <span>
                        {t.autoSubmitRule} <strong>{maxTabSwitches}</strong>{' '}
                        {t.autoSubmitRuleSuffix}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {requireCamera && (
                <div className="md:col-span-5 space-y-3">
                  <p className="text-xs font-semibold text-blue-950">{t.cameraPreviewLabel}</p>
                  <div className="relative aspect-[4/3] rounded-xl overflow-hidden bg-blue-950 border-2 border-blue-300 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`w-full h-full object-cover scale-x-[-1] ${
                        cameraStatus === 'active' ? 'block' : 'hidden'
                      }`}
                    />
                    {cameraStatus !== 'active' && (
                      <div className="p-4 text-center text-xs text-blue-100 space-y-2">
                        <Camera className="w-8 h-8 mx-auto text-orange-400" />
                        <p>
                          {cameraStatus === 'starting' ? t.cameraStarting : t.cameraBlocked}
                        </p>
                      </div>
                    )}
                  </div>
                  {cameraStatus === 'active' ? (
                    <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{t.cameraReady}</span>
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="w-full py-2 px-3 text-xs font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>{t.enableCameraBtn}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-blue-100 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                {t.student}: <strong className="text-blue-950">{studentName}</strong> ·{' '}
                {exam.title}
              </span>
              <button
                type="button"
                disabled={requireCamera && cameraStatus !== 'active'}
                onClick={handleConfirmStartExam}
                className="px-6 py-3 text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Maximize2 className="w-4 h-4" />
                <span>{t.startProctoredBtn}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!currentQuestion) {
    return null;
  }

  const currentQType = resolveStudentQType(currentQuestion);
  const rawCurrentAnswer = answers[currentQuestion.id];
  const currentSelected = Array.isArray(rawCurrentAnswer)
    ? rawCurrentAnswer.filter((v): v is number => typeof v === 'number')
    : [];
  const currentTextArray = Array.isArray(rawCurrentAnswer)
    ? rawCurrentAnswer.map((v) => String(v ?? ''))
    : [];
  const currentOpenText = typeof rawCurrentAnswer === 'string' ? rawCurrentAnswer : '';
  const isMulti = currentQType === 'multiple';

  return (
    <div
      onContextMenu={lockBrowserTab ? (e) => e.preventDefault() : undefined}
      className={`min-h-[calc(100vh-4rem)] bg-slate-50 py-5 sm:py-8 ${
        lockBrowserTab ? 'select-none' : ''
      }`}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-5 sm:space-y-6">
        <div className="bg-white border border-blue-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-orange-700">{exam.code}</span>
              <span aria-hidden="true">·</span>
              <span>{exam.subject}</span>
              <span aria-hidden="true">·</span>
              <span>
                {t.student}: <strong className="text-blue-950">{studentName}</strong>
              </span>
              {lockBrowserTab && tabSwitchCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-red-700">
                    {tabSwitchCount}/{maxTabSwitches}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1 font-display text-lg sm:text-xl font-bold text-blue-950">
              {exam.title}
            </h1>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            <div
              className={`px-3 sm:px-3.5 py-2 rounded-lg border flex items-center gap-2.5 ${
                isLowTime
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-blue-50 border-blue-200 text-blue-950'
              }`}
            >
              <Clock className={`w-4 h-4 ${isLowTime ? 'text-red-600' : 'text-orange-600'}`} />
              <div>
                <p className="text-[11px] leading-none text-slate-600">
                  {isLowTime ? t.timeWarning : t.timeLeft}
                </p>
                <p className="font-mono tabular-nums text-base font-semibold mt-0.5">
                  {formatSeconds(secondsLeft)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleExitExam}
              className="px-3 py-2 text-xs font-medium text-blue-900 hover:text-orange-800 border border-blue-200 rounded-lg hover:bg-orange-50 hover:border-orange-300 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.exitExam}</span>
            </button>
          </div>
        </div>

        {copyToast && (
          <div
            role="status"
            className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{t.copyBlockedToast}</span>
          </div>
        )}

        {exam.instructions && (
          <div className="bg-orange-50/70 border border-orange-200 rounded-xl px-4 sm:px-5 py-3.5 text-sm text-orange-950">
            {exam.instructions}
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="flex items-center gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white border border-blue-200 rounded-xl p-5 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-blue-100">
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                <span className="font-mono tabular-nums font-semibold text-blue-950">
                  {t.questionOf} {currentIndex + 1} / {exam.questions.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-orange-700">
                  {currentQuestion.points} {t.pointsLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={() => toggleFlag(currentQuestion.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  flagged.has(currentQuestion.id)
                    ? 'bg-orange-50 border-orange-300 text-orange-900'
                    : 'bg-white border-blue-200 text-blue-900 hover:bg-blue-50'
                }`}
              >
                <Flag
                  className={`w-3.5 h-3.5 ${
                    flagged.has(currentQuestion.id) ? 'text-orange-600' : 'text-blue-700'
                  }`}
                />
                <span>{flagged.has(currentQuestion.id) ? t.unflagged : t.flag}</span>
              </button>
            </div>

            <div className="py-5 sm:py-6">
              <div className="mb-3">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border ${
                    currentQType === 'multiple' || currentQType === 'fill_gaps' || currentQType === 'open_ended'
                      ? 'bg-blue-50 text-blue-900 border-blue-200'
                      : 'bg-orange-50 text-orange-900 border-orange-200'
                  }`}
                >
                  {currentQType === 'multiple' && <CheckSquare className="w-3.5 h-3.5 text-blue-800" />}
                  {(currentQType === 'single' || currentQType === 'true_false') && (
                    <Check className="w-3.5 h-3.5 text-orange-700" />
                  )}
                  {currentQType === 'fill_gaps' && <Type className="w-3.5 h-3.5 text-blue-800" />}
                  {currentQType === 'matching' && <Link2 className="w-3.5 h-3.5 text-orange-700" />}
                  {currentQType === 'open_ended' && <AlignLeft className="w-3.5 h-3.5 text-blue-800" />}
                  <span>
                    {currentQType === 'single' && t.singleChoiceHint}
                    {currentQType === 'multiple' && t.multiChoiceHint}
                    {currentQType === 'true_false' && t.trueFalseHint}
                    {currentQType === 'fill_gaps' && t.fillGapsHint}
                    {currentQType === 'matching' && t.matchingHint}
                    {currentQType === 'open_ended' && t.openEndedHint}
                  </span>
                </span>
              </div>

              <h2 className="font-display text-lg sm:text-xl font-semibold text-blue-950 leading-relaxed whitespace-pre-line">
                {currentQType === 'fill_gaps'
                  ? formatGapPrompt(currentQuestion.prompt)
                  : currentQuestion.prompt}
              </h2>

              {currentQType === 'true_false' && (
                <div className="mt-5 sm:mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {[
                    {idx: 0, label: t.trueOption},
                    {idx: 1, label: t.falseOption},
                  ].map((opt) => {
                    const isSelected = currentSelected.includes(opt.idx);
                    return (
                      <button
                        key={opt.idx}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => selectOption(currentQuestion.id, opt.idx, false)}
                        className={`min-h-[60px] px-5 py-4 rounded-xl border transition-colors flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${
                          isSelected
                            ? 'border-blue-700 bg-blue-50/80 text-blue-950'
                            : 'border-blue-200/80 bg-white hover:bg-orange-50/40 hover:border-orange-300 text-slate-700'
                        }`}
                      >
                        <span className="inline-flex items-center gap-3 text-base font-semibold">
                          {opt.idx === 0 ? (
                            <CheckCircle2
                              className={`w-5 h-5 ${
                                isSelected ? 'text-blue-700' : 'text-slate-400'
                              }`}
                            />
                          ) : (
                            <XCircle
                              className={`w-5 h-5 ${
                                isSelected ? 'text-blue-700' : 'text-slate-400'
                              }`}
                            />
                          )}
                          <span>{opt.label}</span>
                        </span>
                        {isSelected && <Check className="w-4 h-4 text-blue-700 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {(currentQType === 'single' || currentQType === 'multiple') && (
                <div className="mt-5 sm:mt-6 space-y-3">
                  {currentQuestion.options.map((optionText, optIdx) => {
                    const isSelected = currentSelected.includes(optIdx);
                    const letter = OPTION_LETTERS[optIdx] || String(optIdx + 1);
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        role={isMulti ? 'checkbox' : 'radio'}
                        aria-checked={isSelected}
                        onClick={() => selectOption(currentQuestion.id, optIdx, isMulti)}
                        className={`w-full min-h-[52px] text-left p-3.5 sm:p-4 rounded-xl border transition-colors flex items-start gap-3.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 ${
                          isSelected
                            ? 'border-blue-700 bg-blue-50/80 text-blue-950'
                            : 'border-blue-200/80 bg-white hover:bg-orange-50/40 hover:border-orange-300 text-slate-700'
                        }`}
                      >
                        {isMulti ? (
                          <span className="mt-0.5 shrink-0 text-blue-700">
                            {isSelected ? (
                              <CheckSquare className="w-5 h-5" />
                            ) : (
                              <Square className="w-5 h-5 text-slate-400" />
                            )}
                          </span>
                        ) : (
                          <span
                            className={`w-7 h-7 rounded-md font-mono text-xs font-semibold flex items-center justify-center shrink-0 border ${
                              isSelected
                                ? 'bg-blue-700 text-white border-blue-700'
                                : 'bg-blue-50/70 text-blue-900 border-blue-200'
                            }`}
                          >
                            {letter}
                          </span>
                        )}

                        <span className="text-sm sm:text-base leading-relaxed pt-0.5 flex-1">
                          {isMulti && (
                            <span className="font-mono text-xs font-semibold text-orange-700 mr-2">
                              {letter}.
                            </span>
                          )}
                          {optionText}
                        </span>

                        {!isMulti && isSelected && (
                          <Check className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQType === 'fill_gaps' && (
                <div className="mt-5 sm:mt-6 space-y-3">
                  {Array.from({length: Math.max(1, currentQuestion.gapCount || 1)}).map(
                    (_, gapIdx) => (
                      <div
                        key={gapIdx}
                        className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/30 flex flex-col sm:flex-row sm:items-center gap-2.5"
                      >
                        <label
                          htmlFor={`gap-${currentQuestion.id}-${gapIdx}`}
                          className="font-mono text-xs font-semibold text-blue-900 w-24 shrink-0"
                        >
                          {t.gapLabel} {gapIdx + 1}:
                        </label>
                        <input
                          id={`gap-${currentQuestion.id}-${gapIdx}`}
                          type="text"
                          value={currentTextArray[gapIdx] || ''}
                          onChange={(e) =>
                            setArraySlotAnswer(
                              currentQuestion.id,
                              gapIdx,
                              Math.max(1, currentQuestion.gapCount || 1),
                              e.target.value,
                            )
                          }
                          placeholder={t.gapPlaceholder}
                          className="flex-1 h-10 px-3.5 bg-white border border-blue-200 rounded-lg text-base sm:text-sm text-slate-900 select-text focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        />
                      </div>
                    ),
                  )}
                </div>
              )}

              {currentQType === 'matching' && (
                <div className="mt-5 sm:mt-6 space-y-3">
                  {(currentQuestion.matchingLeft || []).map((leftText, mIdx) => {
                    const totalLeft = (currentQuestion.matchingLeft || []).length;
                    const rightOptions = currentQuestion.matchingRightOptions || [];
                    return (
                      <div
                        key={mIdx}
                        className="p-3.5 rounded-xl border border-blue-200 bg-blue-50/30 grid grid-cols-1 sm:grid-cols-2 gap-3 items-center"
                      >
                        <div className="flex items-start gap-2 text-sm font-medium text-blue-950">
                          <span className="font-mono text-xs font-semibold text-orange-700 mt-0.5">
                            {mIdx + 1}.
                          </span>
                          <span>{leftText}</span>
                        </div>
                        <select
                          aria-label={`${leftText}`}
                          value={currentTextArray[mIdx] || ''}
                          onChange={(e) =>
                            setArraySlotAnswer(
                              currentQuestion.id,
                              mIdx,
                              totalLeft,
                              e.target.value,
                            )
                          }
                          className="h-10 px-3 bg-white border border-blue-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                        >
                          <option value="">{t.matchSelectPlaceholder}</option>
                          {rightOptions.map((opt, rIdx) => (
                            <option key={rIdx} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}

              {currentQType === 'open_ended' && (
                <div className="mt-5 sm:mt-6 space-y-2">
                  <textarea
                    rows={7}
                    value={currentOpenText}
                    onChange={(e) => setOpenEndedAnswer(currentQuestion.id, e.target.value)}
                    placeholder={t.openEndedPlaceholder}
                    className="w-full p-4 bg-white border border-blue-200 rounded-xl text-base sm:text-sm text-slate-900 leading-relaxed select-text focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                  />
                  <div className="flex justify-end">
                    <span className="font-mono tabular-nums text-xs text-slate-500">
                      {countWords(currentOpenText)} {t.wordsLabel}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-5 border-t border-blue-100 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                className="px-3.5 sm:px-4 py-2.5 text-sm font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>{t.previous}</span>
              </button>

              {currentIndex < exam.questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIndex((prev) => Math.min(exam.questions.length - 1, prev + 1))
                  }
                  className="px-4 sm:px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <span>{t.next}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(true)}
                  className="px-4 sm:px-5 py-2.5 text-sm font-semibold text-white bg-orange-700 rounded-lg hover:bg-orange-800 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>{t.finish}</span>
                </button>
              )}
            </div>
          </div>

          <aside className="lg:col-span-4 space-y-5">
            {requireCamera && (
              <div className="bg-white border border-blue-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-blue-950 flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-orange-600" />
                    <span>{t.cameraLiveBadge}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700">
                    <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                    LIVE
                  </span>
                </div>
                <div className="aspect-[4/3] w-full rounded-lg overflow-hidden bg-blue-950 border border-blue-200">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                </div>
              </div>
            )}

            <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-blue-100">
                <h3 className="font-display text-sm font-semibold text-blue-950">
                  {t.navigatorTitle}
                </h3>
                <span className="font-mono tabular-nums text-xs font-semibold text-orange-700">
                  {answeredCount}/{exam.questions.length}
                </span>
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-8 lg:grid-cols-5 gap-2">
                {exam.questions.map((q, idx) => {
                  const isCurrent = idx === currentIndex;
                  const isAnswered = isQuestionAnswered(q, answers[q.id]);
                  const isFlagged = flagged.has(q.id);

                  let btnClass = 'bg-slate-50 text-blue-950 border-blue-200 hover:bg-blue-50';
                  if (isAnswered) {
                    btnClass = 'bg-blue-800 text-white border-blue-800';
                  }
                  if (isFlagged && !isAnswered) {
                    btnClass = 'bg-orange-50 text-orange-900 border-orange-400';
                  }
                  if (isCurrent) {
                    btnClass += ' ring-2 ring-orange-500 ring-offset-2';
                  }

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={`h-10 rounded-lg border font-mono tabular-nums text-xs font-semibold transition-colors relative cursor-pointer ${btnClass}`}
                    >
                      {idx + 1}
                      {isFlagged && (
                        <Flag className="w-2.5 h-2.5 text-orange-500 absolute top-1 right-1" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 pt-3 border-t border-blue-100 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded bg-blue-800 inline-block shrink-0" />
                  <span>{t.legendAnswered}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded bg-slate-50 border border-blue-200 inline-block shrink-0" />
                  <span>{t.legendUnanswered}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Flag className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                  <span>{t.legendFlagged}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowConfirmModal(true)}
                className="w-full h-11 px-4 bg-orange-700 hover:bg-orange-800 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{t.finish}</span>
              </button>
            </div>
          </aside>
        </div>
      </div>

      {violationOverlay && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-blue-950/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border-2 border-red-300 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-red-700">
              <ShieldAlert className="w-6 h-6 shrink-0" />
              <h2 className="font-display text-lg font-bold">{t.violationTitle}</h2>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">
              {violationOverlay === 'fullscreen' ? t.violationFullscreenDesc : t.violationTabDesc}
            </p>
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 space-y-1">
              <p className="font-mono font-semibold">
                {t.violationCountLabel} {tabSwitchCount} / {maxTabSwitches}
              </p>
              <p>{t.violationFinalWarning}</p>
            </div>
            <button
              type="button"
              onClick={handleReturnFromViolation}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
              <span>{t.returnToExamBtn}</span>
            </button>
          </div>
        </div>
      )}

      {cameraLost && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-blue-950/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border-2 border-orange-300 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-orange-700">
              <Camera className="w-6 h-6 shrink-0" />
              <h2 className="font-display text-lg font-bold">{t.cameraLostTitle}</h2>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{t.cameraLostDesc}</p>
            <button
              type="button"
              onClick={startCamera}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>{t.enableCameraBtn}</span>
            </button>
          </div>
        </div>
      )}

      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-blue-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white border border-blue-200 rounded-xl max-w-md w-full p-6 space-y-5">
            <h2 className="font-display text-xl font-bold text-blue-950">{t.confirmTitle}</h2>

            <div className="border border-blue-200 rounded-lg divide-y divide-blue-100 text-sm">
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-slate-600">{t.confirmAnswered}</span>
                <span className="font-mono tabular-nums font-semibold text-blue-950">
                  {answeredCount} / {exam.questions.length}
                </span>
              </div>
              <div className="px-4 py-3 flex items-center justify-between">
                <span className="text-slate-600">{t.confirmUnanswered}</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    unansweredCount > 0 ? 'text-orange-700' : 'text-emerald-700'
                  }`}
                >
                  {unansweredCount}
                </span>
              </div>
            </div>

            <p className="text-sm text-slate-600">{t.confirmWarning}</p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 text-sm font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={performSubmit}
                className="px-5 py-2 text-sm font-semibold text-white bg-orange-700 hover:bg-orange-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {isSubmitting ? t.submitting : t.confirmSubmit}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
