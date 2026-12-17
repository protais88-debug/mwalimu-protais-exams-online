import React from 'react';
import {CheckCircle2, Clock, Home, Printer, ShieldAlert, XCircle} from 'lucide-react';
import {copy} from '../lib/i18n';
import type {Language, QuestionType, Submission} from '../types/exam';

interface ResultViewProps {
  lang: Language;
  submission: Submission;
  showResultsImmediately: boolean;
  passMarkPercent?: number;
  alreadySubmitted?: boolean;
  onReturnHome: () => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export const ResultView: React.FC<ResultViewProps> = ({
  lang,
  submission,
  showResultsImmediately,
  passMarkPercent,
  alreadySubmitted,
  onReturnHome,
}) => {
  const t = copy[lang].result;

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-slate-50 py-10">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-blue-100">
            <div>
              <p className="text-xs font-mono uppercase tracking-wider font-semibold text-orange-700">
                Mwalimu Protais · {submission.examCode}
              </p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-blue-950">
                {t.heading}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {submission.studentName} · {submission.examTitle}
              </p>
            </div>

            <div
              className={`px-4 py-2 rounded-lg border inline-flex items-center gap-2 font-semibold text-sm ${
                submission.passed
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {submission.passed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              ) : (
                <XCircle className="w-4 h-4 text-red-700" />
              )}
              <span>{submission.passed ? t.passedLabel : t.failedLabel}</span>
            </div>
          </div>

          {alreadySubmitted && (
            <div className="p-4 rounded-lg bg-orange-50 border border-orange-200 text-sm text-orange-950">
              {t.alreadySubmittedNote}
            </div>
          )}

          {submission.hasPendingManualGrading && (
            <div className="p-4 rounded-lg bg-orange-50 border border-orange-200 text-sm text-orange-950 flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
              <span>{t.pendingNotice}</span>
            </div>
          )}

          {submission.proctoring?.autoSubmittedReason && (
            <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-900 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
              <span>{t.autoSubmittedNotice}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 border border-blue-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-blue-100">
            <div className="p-5">
              <p className="text-xs text-slate-500">{t.scoreLabel}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-blue-950">
                {submission.score} / {submission.totalPoints}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{t.percentLabel}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-orange-600">
                {submission.percentage}%
              </p>
              {typeof passMarkPercent === 'number' && (
                <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                  {t.passMarkLabel} &gt;= {passMarkPercent}%
                </p>
              )}
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">{t.timeLabel}</p>
              <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-blue-950">
                {formatDuration(submission.timeSpentSeconds)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 no-print">
            <button
              type="button"
              onClick={onReturnHome}
              className="px-4 py-2.5 text-sm font-medium text-blue-900 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Home className="w-4 h-4 text-orange-600" />
              <span>{t.homeBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-900 hover:bg-blue-800 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{t.printBtn}</span>
            </button>
          </div>
        </div>

        {showResultsImmediately && submission.details.length > 0 ? (
          <div className="bg-white border border-blue-200 rounded-xl p-6 sm:p-8 space-y-6">
            <h2 className="font-display text-xl font-bold text-blue-950">{t.reviewHeading}</h2>
            <div className="divide-y divide-blue-100">
              {submission.details.map((item, idx) => {
                const qType: QuestionType =
                  item.questionType || (item.allowMultiple ? 'multiple' : 'single');
                const isPending = Boolean(item.needsManualGrading);

                const selectedList =
                  Array.isArray(item.selectedIndices) && item.selectedIndices.length > 0
                    ? item.selectedIndices
                    : item.selectedIndex !== null
                      ? [item.selectedIndex]
                      : [];
                const correctList =
                  Array.isArray(item.correctIndices) && item.correctIndices.length > 0
                    ? item.correctIndices
                    : [item.correctIndex];

                return (
                  <div key={item.questionId} className="py-5 first:pt-0 last:pb-0 space-y-2.5">
                    <div className="flex items-start justify-between gap-4">
                      <p className="font-medium text-blue-950 text-base">
                        <span className="font-mono text-sm font-semibold text-orange-600 mr-2">
                          {idx + 1}.
                        </span>
                        {item.prompt}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap ${
                          isPending
                            ? 'text-orange-700'
                            : item.isCorrect
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }`}
                      >
                        {isPending ? (
                          <Clock className="w-4 h-4" />
                        ) : item.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <XCircle className="w-4 h-4" />
                        )}
                        <span>
                          {isPending ? t.pendingTag : item.isCorrect ? t.correctTag : t.wrongTag} (
                          {item.pointsEarned}/{item.maxPoints})
                        </span>
                      </span>
                    </div>

                    {qType === 'fill_gaps' && (
                      <div className="text-sm space-y-1.5 pl-6">
                        {(item.gapAnswers || []).map((expected, gIdx) => {
                          const given = item.studentGapAnswers?.[gIdx] || '';
                          return (
                            <div key={gIdx} className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs text-slate-500">
                                [{gIdx + 1}]
                              </span>
                              <span className="text-slate-600">{t.yourAnswer}</span>
                              {given ? (
                                <span className="font-medium text-blue-950">{given}</span>
                              ) : (
                                <span className="italic text-slate-400">{t.notAnswered}</span>
                              )}
                              <span className="text-emerald-700 font-medium">
                                ({t.correctAnswer} {expected})
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {qType === 'matching' && (
                      <div className="text-sm space-y-1.5 pl-6">
                        {(item.matchingPairs || []).map((pair, pIdx) => {
                          const given = item.studentMatches?.[pIdx] || '';
                          const ok = given.trim().toLowerCase() === pair.right.trim().toLowerCase();
                          return (
                            <div key={pair.id} className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-blue-950">{pair.left}</span>
                              <span className="text-slate-400">→</span>
                              {given ? (
                                <span className={ok ? 'text-emerald-700 font-medium' : 'text-red-700'}>
                                  {given}
                                </span>
                              ) : (
                                <span className="italic text-slate-400">{t.notAnswered}</span>
                              )}
                              {!ok && (
                                <span className="text-emerald-700 font-medium">
                                  ({t.correctAnswer} {pair.right})
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {qType === 'open_ended' && (
                      <div className="text-sm space-y-2 pl-6">
                        <div>
                          <span className="text-slate-500 block mb-1">{t.yourAnswer}</span>
                          <div className="p-3 rounded-lg bg-slate-50 border border-blue-100 text-slate-800 whitespace-pre-wrap">
                            {item.openEndedText || (
                              <span className="italic text-slate-400">{t.notAnswered}</span>
                            )}
                          </div>
                        </div>
                        {item.sampleAnswer && (
                          <p className="text-emerald-800">
                            <span className="text-emerald-700 mr-1.5">{t.modelAnswerLabel}</span>
                            <span className="font-medium">{item.sampleAnswer}</span>
                          </p>
                        )}
                      </div>
                    )}

                    {(qType === 'single' || qType === 'multiple' || qType === 'true_false') && (
                      <div className="text-sm space-y-1 pl-6">
                        <p className="text-slate-700">
                          <span className="text-slate-500 mr-1.5">{t.yourAnswer}</span>
                          {selectedList.length > 0 ? (
                            <span className="font-medium">
                              {selectedList
                                .map((i) =>
                                  qType === 'true_false'
                                    ? i === 0
                                      ? t.trueOption
                                      : t.falseOption
                                    : `${OPTION_LETTERS[i]}. ${item.options[i] ?? ''}`,
                                )
                                .join(', ')}
                            </span>
                          ) : (
                            <span className="italic text-slate-400">{t.notAnswered}</span>
                          )}
                        </p>
                        {!item.isCorrect && (
                          <p className="text-emerald-800">
                            <span className="text-emerald-700 mr-1.5">{t.correctAnswer}</span>
                            <span className="font-semibold">
                              {correctList
                                .map((i) =>
                                  qType === 'true_false'
                                    ? i === 0
                                      ? t.trueOption
                                      : t.falseOption
                                    : `${OPTION_LETTERS[i]}. ${item.options[i] ?? ''}`,
                                )
                                .join(', ')}
                            </span>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-blue-200 rounded-xl p-6 text-sm text-slate-600">
            {t.hiddenResults}
          </div>
        )}
      </div>
    </div>
  );
};
