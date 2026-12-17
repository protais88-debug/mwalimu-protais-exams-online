import React, {useState} from 'react';
import {AlertCircle, ArrowRight, BookOpen, KeyRound, Lock, Smartphone, User} from 'lucide-react';
import {copy} from '../lib/i18n';
import type {Language, PublicExamSummary} from '../types/exam';

interface StudentLoginHeroProps {
  lang: Language;
  studentName: string;
  examCode: string;
  onStudentNameChange: (name: string) => void;
  onExamCodeChange: (code: string) => void;
  onEnterExam: () => void;
  onOpenTeacher: () => void;
  isLoading: boolean;
  error: string | null;
  activeExams: PublicExamSummary[];
}

export const StudentLoginHero: React.FC<StudentLoginHeroProps> = ({
  lang,
  studentName,
  examCode,
  onStudentNameChange,
  onExamCodeChange,
  onEnterExam,
  onOpenTeacher,
  isLoading,
  error,
  activeExams,
}) => {
  const t = copy[lang];
  const [imgFailed, setImgFailed] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onEnterExam();
  };

  return (
    <section
      id="student-login"
      className="pt-8 pb-12 sm:pt-12 sm:pb-16 border-b border-blue-200 bg-gradient-to-br from-blue-50 via-white to-orange-50/50"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm font-semibold text-orange-600">{t.hero.kicker}</p>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => document.getElementById('student-name-input')?.focus()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 border border-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <User className="w-3.5 h-3.5" />
              <span>{t.ctaStudent}</span>
            </button>
            <button
              type="button"
              onClick={onOpenTeacher}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-900 border border-blue-900 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{t.ctaTeacher}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-6">
            <div>
              <h1
                className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-blue-950 leading-[1.12]"
                style={{textWrap: 'balance'}}
              >
                {t.hero.title}
              </h1>
              <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
                {t.hero.subtitle}
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="bg-white border border-blue-200 shadow-xs rounded-xl p-6 sm:p-7 space-y-5"
            >
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-blue-100">
                <h2 className="font-display text-lg font-semibold text-blue-950">
                  {t.hero.formTitle}
                </h2>
                <span className="font-mono text-xs font-semibold text-orange-600">
                  {t.stats.entryMethodValue}
                </span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="student-name-input"
                    className="block text-sm font-medium text-blue-950 mb-1.5"
                  >
                    {t.hero.nameLabel}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-orange-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="student-name-input"
                      type="text"
                      required
                      value={studentName}
                      onChange={(e) => onStudentNameChange(e.target.value)}
                      placeholder={t.hero.namePlaceholder}
                      className="w-full h-11 pl-10 pr-4 bg-white border border-blue-200 rounded-lg text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="exam-code-input"
                    className="block text-sm font-medium text-blue-950 mb-1.5"
                  >
                    {t.hero.codeLabel}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-orange-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="exam-code-input"
                      type="text"
                      required
                      value={examCode}
                      onChange={(e) => onExamCodeChange(e.target.value.toUpperCase())}
                      placeholder={t.hero.codePlaceholder}
                      className="w-full h-11 pl-10 pr-4 bg-white border border-blue-200 rounded-lg font-mono text-base sm:text-sm uppercase tracking-wider text-slate-900 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 transition-colors"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 px-5 bg-orange-700 hover:bg-orange-800 disabled:bg-orange-700/60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-700 focus-visible:ring-offset-2"
              >
                <span>{isLoading ? t.hero.enteringButton : t.hero.submitButton}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="flex items-center gap-2 text-xs text-blue-950 bg-blue-50/70 border border-blue-200/80 rounded-lg px-3 py-2">
                <Smartphone className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                <span>{t.hero.noAccountBadge}</span>
              </p>

              {activeExams.length > 0 && (
                <div className="pt-2 border-t border-blue-100 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600">
                  <span>{t.hero.sampleHint}</span>
                  {activeExams.slice(0, 3).map((ex) => (
                    <button
                      key={ex.code}
                      type="button"
                      onClick={() => onExamCodeChange(ex.code)}
                      className="font-mono font-semibold text-blue-800 hover:text-orange-700 hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      {ex.code}
                    </button>
                  ))}
                </div>
              )}
            </form>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-xl overflow-hidden border-2 border-blue-200 bg-blue-50">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/hero_academic_desk_1797334231933.jpg"
                  alt="Mwalimu Protais Online Examination Desk"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-blue-900 to-blue-950 flex flex-col items-center justify-center p-8 text-center text-white">
                  <BookOpen className="w-12 h-12 mb-3 text-orange-400" />
                  <p className="font-display text-xl font-semibold">Mwalimu Protais</p>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-blue-950/90 via-blue-950/35 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-6 text-white">
                <p className="font-mono text-xs font-semibold text-orange-400 mb-1">
                  {t.hero.roomBadge}
                </p>
                <p className="text-sm sm:text-base font-medium leading-snug max-w-md">
                  {t.hero.imageCaption}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 border border-blue-200 bg-white rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-blue-100 overflow-hidden">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">{t.stats.activeExams}</p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-blue-900">
              {activeExams.length}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">{t.stats.entryMethod}</p>
            <p className="mt-1.5 font-display text-xl font-semibold text-orange-600">
              {t.stats.entryMethodValue}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">{t.stats.instantGrading}</p>
            <p className="mt-1.5 font-display text-xl font-semibold text-blue-900">
              {t.stats.instantGradingValue}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">{t.stats.exportSupport}</p>
            <p className="mt-1.5 font-mono tabular-nums text-xl font-semibold text-orange-600">
              {t.stats.exportSupportValue}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
