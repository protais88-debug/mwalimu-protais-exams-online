import React from 'react';
import {ArrowUpRight} from 'lucide-react';
import {copy} from '../lib/i18n';
import type {Language, PublicExamSummary} from '../types/exam';

interface AvailableExamsSectionProps {
  lang: Language;
  exams: PublicExamSummary[];
  onSelectCode: (code: string) => void;
}

export const AvailableExamsSection: React.FC<AvailableExamsSectionProps> = ({
  lang,
  exams,
  onSelectCode,
}) => {
  const t = copy[lang];

  return (
    <section id="active-exams" className="py-14 bg-white border-b border-blue-100">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="max-w-2xl mb-8">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-blue-950">
            {t.available.heading}
          </h2>
          <p className="mt-2 text-sm sm:text-base text-slate-600">{t.available.subheading}</p>
        </div>

        {exams.length === 0 ? (
          <div className="border border-blue-200 bg-blue-50/30 rounded-xl p-8 text-center text-sm text-slate-600">
            {t.available.empty}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {exams.map((exam) => (
              <div
                key={exam.code}
                className="border border-blue-200 hover:border-orange-400 transition-colors rounded-xl p-6 bg-gradient-to-br from-white to-blue-50/40 flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-4 mb-2">
                    <span className="font-mono text-sm font-semibold text-orange-700">
                      {exam.code}
                    </span>
                    <span className="text-xs text-blue-900/70 font-mono tabular-nums">
                      {t.available.passMark} &gt;= {exam.passMarkPercent}%
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-semibold text-blue-950 leading-snug">
                    {exam.title}
                  </h3>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span>{exam.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {exam.questionCount} {t.available.questions}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {exam.durationMinutes} {t.available.minutes}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {exam.totalPoints} {t.available.points}
                    </span>
                  </div>
                </div>

                <div className="pt-4 border-t border-blue-100 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-500">{exam.teacherName}</span>
                  <button
                    type="button"
                    onClick={() => onSelectCode(exam.code)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-blue-900 bg-white border border-blue-300 rounded-lg hover:bg-orange-50 hover:border-orange-400 hover:text-orange-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>{t.available.useCode}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
