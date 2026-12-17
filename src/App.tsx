/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {useCallback, useEffect, useState} from 'react';
import {AvailableExamsSection} from './components/AvailableExamsSection';
import {ExamRoom} from './components/ExamRoom';
import {Header} from './components/Header';
import {HowToUseSection} from './components/HowToUseSection';
import {ResultView} from './components/ResultView';
import {StudentLoginHero} from './components/StudentLoginHero';
import {TeacherPortal} from './components/TeacherPortal';
import {enterExam, fetchPublicExams} from './lib/api';
import {copy} from './lib/i18n';
import type {Language, PublicExamSummary, StudentExamPaper, Submission} from './types/exam';

type AppMode = 'landing' | 'exam' | 'result' | 'teacher';

const LANG_STORAGE_KEY = 'mp_lang';

function getInitialLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'rw') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'rw';
}

function getInitialExamCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    return code ? code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') : '';
  } catch {
    return '';
  }
}

export default function App() {
  const [lang, setLang] = useState<Language>(getInitialLanguage);
  const [mode, setMode] = useState<AppMode>('landing');

  const [studentName, setStudentName] = useState('');
  const [examCode, setExamCode] = useState(getInitialExamCode);
  const [enterLoading, setEnterLoading] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);

  const [activeExams, setActiveExams] = useState<PublicExamSummary[]>([]);
  const [currentExam, setCurrentExam] = useState<StudentExamPaper | null>(null);

  const [resultState, setResultState] = useState<{
    submission: Submission;
    showResultsImmediately: boolean;
    passMarkPercent?: number;
    alreadySubmitted?: boolean;
  } | null>(null);

  const handleChangeLang = useCallback((nextLang: Language) => {
    setLang(nextLang);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage access errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    try {
      const origin = window.location.origin;
      const canonicalUrl = `${origin}${window.location.pathname}`;
      const ogImageUrl = `${origin}/src/assets/images/hero_academic_desk_1797334231933.jpg`;

      let canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.rel = 'canonical';
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.href = canonicalUrl;

      const setMetaContent = (selector: string, attrName: 'property' | 'name', attrVal: string, content: string) => {
        let tag = document.querySelector<HTMLMetaElement>(selector);
        if (!tag) {
          tag = document.createElement('meta');
          tag.setAttribute(attrName, attrVal);
          document.head.appendChild(tag);
        }
        tag.content = content;
      };

      setMetaContent('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
      setMetaContent('meta[property="og:image"]', 'property', 'og:image', ogImageUrl);
      setMetaContent('meta[name="twitter:image"]', 'name', 'twitter:image', ogImageUrl);

      const ldScript = document.getElementById('ld-json-schema');
      if (ldScript?.textContent) {
        const parsed = JSON.parse(ldScript.textContent) as {
          '@graph'?: Array<Record<string, unknown>>;
        };
        if (Array.isArray(parsed['@graph'])) {
          parsed['@graph'] = parsed['@graph'].map((node) => ({
            ...node,
            url: canonicalUrl,
          }));
          ldScript.textContent = JSON.stringify(parsed);
        }
      }
    } catch {
      // ignore DOM metadata errors
    }
  }, []);

  const loadPublicExams = useCallback(async () => {
    try {
      const res = await fetchPublicExams();
      setActiveExams(res.exams);
    } catch {
      // keep existing list if offline
    }
  }, []);

  useEffect(() => {
    loadPublicExams();
  }, [loadPublicExams]);

  const handleNavigateLanding = (sectionId?: string) => {
    setMode('landing');
    setEnterError(null);
    if (sectionId) {
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({behavior: 'smooth'});
      }, 60);
    } else {
      window.scrollTo({top: 0, behavior: 'smooth'});
    }
  };

  const t = copy[lang];

  const handleEnterExam = async () => {
    setEnterError(null);
    setEnterLoading(true);
    try {
      const res = await enterExam(studentName, examCode);
      if (res.status === 'already_submitted' && res.previousSubmission) {
        setResultState({
          submission: res.previousSubmission,
          showResultsImmediately: res.previousSubmission.details.length > 0,
          alreadySubmitted: true,
        });
        setMode('result');
        window.scrollTo({top: 0, behavior: 'smooth'});
        return;
      }
      if (res.exam) {
        setCurrentExam(res.exam);
        setMode('exam');
        window.scrollTo({top: 0, behavior: 'smooth'});
      }
    } catch (err) {
      setEnterError(err instanceof Error ? err.message : t.hero.enterErrorFallback);
    } finally {
      setEnterLoading(false);
    }
  };

  const handleSelectExamCode = (code: string) => {
    setExamCode(code);
    setEnterError(null);
    document.getElementById('student-login')?.scrollIntoView({behavior: 'smooth'});
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Header
        lang={lang}
        onChangeLang={handleChangeLang}
        mode={mode}
        onNavigateLanding={handleNavigateLanding}
        onOpenTeacher={() => {
          setMode('teacher');
          window.scrollTo({top: 0, behavior: 'smooth'});
        }}
      />

      <main className="flex-1">
        {mode === 'landing' && (
          <>
            <StudentLoginHero
              lang={lang}
              studentName={studentName}
              examCode={examCode}
              onStudentNameChange={setStudentName}
              onExamCodeChange={setExamCode}
              onEnterExam={handleEnterExam}
              onOpenTeacher={() => {
                setMode('teacher');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              isLoading={enterLoading}
              error={enterError}
              activeExams={activeExams}
            />
            <AvailableExamsSection
              lang={lang}
              exams={activeExams}
              onSelectCode={handleSelectExamCode}
            />
            <HowToUseSection lang={lang} />
          </>
        )}

        {mode === 'exam' && currentExam && (
          <ExamRoom
            lang={lang}
            studentName={studentName.trim()}
            exam={currentExam}
            onComplete={(submission, showResultsImmediately, passMarkPercent) => {
              setResultState({
                submission,
                showResultsImmediately,
                passMarkPercent,
                alreadySubmitted: false,
              });
              setCurrentExam(null);
              setMode('result');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            onExit={() => {
              setCurrentExam(null);
              setMode('landing');
            }}
          />
        )}

        {mode === 'result' && resultState && (
          <ResultView
            lang={lang}
            submission={resultState.submission}
            showResultsImmediately={resultState.showResultsImmediately}
            passMarkPercent={resultState.passMarkPercent}
            alreadySubmitted={resultState.alreadySubmitted}
            onReturnHome={() => {
              setResultState(null);
              setMode('landing');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
          />
        )}

        {mode === 'teacher' && (
          <TeacherPortal
            lang={lang}
            onBackHome={() => handleNavigateLanding('student-login')}
            onExamsUpdated={loadPublicExams}
          />
        )}
      </main>

      <footer className="bg-blue-950 text-blue-100 border-t-4 border-orange-500 py-7">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <p className="text-blue-100">{t.footer.note}</p>
          <p className="font-mono text-orange-400 font-semibold">
            © {new Date().getFullYear()} Mwalimu Protais
          </p>
        </div>
      </footer>
    </div>
  );
}
