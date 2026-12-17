import React from 'react';
import {Languages, Lock, User} from 'lucide-react';
import {copy} from '../lib/i18n';
import type {Language} from '../types/exam';

interface HeaderProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  mode: 'landing' | 'exam' | 'result' | 'teacher';
  onNavigateLanding: (sectionId?: string) => void;
  onOpenTeacher: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  lang,
  onChangeLang,
  mode,
  onNavigateLanding,
  onOpenTeacher,
}) => {
  const t = copy[lang];
  const isTeacherMode = mode === 'teacher';

  return (
    <header className="sticky top-0 z-30 bg-blue-950 text-blue-100 border-b-4 border-orange-500 shadow-xs">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 md:py-0 md:h-16 flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5 md:gap-6">
        <div className="flex items-center justify-between w-full md:w-auto gap-3">
          <button
            type="button"
            onClick={() => onNavigateLanding()}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-white hover:text-orange-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded"
          >
            {t.brand}
          </button>

          <div
            role="group"
            aria-label={t.language.label}
            className="md:hidden inline-flex items-center gap-0.5 p-1 bg-blue-900/70 border border-blue-700/70 rounded-lg shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangeLang('rw')}
              aria-pressed={lang === 'rw'}
              aria-label={t.language.rwFull}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'rw'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-blue-100 hover:text-orange-300'
              }`}
            >
              {t.language.rwShort}
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              aria-pressed={lang === 'en'}
              aria-label={t.language.enFull}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'en'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-blue-100 hover:text-orange-300'
              }`}
            >
              {t.language.enShort}
            </button>
          </div>
        </div>

        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-blue-100">
          <button
            type="button"
            onClick={() => onNavigateLanding('active-exams')}
            className="hover:text-orange-400 hover:underline decoration-orange-400 underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.nav.exams}
          </button>
          <button
            type="button"
            onClick={() => onNavigateLanding('how-to-use')}
            className="hover:text-orange-400 hover:underline decoration-orange-400 underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.nav.guide}
          </button>
        </nav>

        <div className="flex items-center justify-between md:justify-end gap-2 sm:gap-2.5 w-full md:w-auto shrink-0">
          <div
            role="group"
            aria-label={t.language.label}
            className="hidden md:inline-flex items-center gap-0.5 p-1 bg-blue-900/70 border border-blue-700/70 rounded-lg shrink-0"
          >
            <Languages className="w-3.5 h-3.5 text-orange-400 ml-1.5 mr-1 shrink-0" />
            <button
              type="button"
              onClick={() => onChangeLang('rw')}
              aria-pressed={lang === 'rw'}
              aria-label={t.language.rwFull}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'rw'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-blue-100 hover:text-orange-300'
              }`}
            >
              {t.language.rwFull}
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              aria-pressed={lang === 'en'}
              aria-label={t.language.enFull}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                lang === 'en'
                  ? 'bg-blue-600 text-white shadow-xs font-semibold'
                  : 'text-blue-100 hover:text-orange-300'
              }`}
            >
              {t.language.enFull}
            </button>
          </div>

          <div className="grid grid-cols-2 md:flex items-center gap-2 w-full md:w-auto">
            <button
              type="button"
              onClick={() => onNavigateLanding('student-login')}
              aria-current={!isTeacherMode ? 'page' : undefined}
              className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2 focus-visible:ring-offset-blue-950 ${
                !isTeacherMode
                  ? 'bg-blue-600 text-white border-blue-400 font-semibold ring-2 ring-orange-400/60 hover:bg-blue-500'
                  : 'bg-blue-600 text-white border-blue-500 hover:bg-blue-500'
              }`}
            >
              <User className="w-3.5 h-3.5 shrink-0" />
              <span>{t.ctaStudent}</span>
            </button>

            <button
              type="button"
              onClick={onOpenTeacher}
              aria-current={isTeacherMode ? 'page' : undefined}
              className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2 focus-visible:ring-offset-blue-950 ${
                isTeacherMode
                  ? 'bg-blue-800 text-white border-blue-500 font-semibold ring-2 ring-orange-400/60 hover:bg-blue-700'
                  : 'bg-blue-800 text-white border-blue-600 hover:bg-blue-700'
              }`}
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{t.ctaTeacher}</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
