import React, {useState} from 'react';
import {GraduationCap} from 'lucide-react';
import {copy} from '../lib/i18n';
import type {Language} from '../types/exam';

interface HowToUseSectionProps {
  lang: Language;
}

export const HowToUseSection: React.FC<HowToUseSectionProps> = ({lang}) => {
  const t = copy[lang];
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <section id="how-to-use" className="py-14 bg-blue-50/50 border-b border-blue-100">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-5">
            <div className="h-72 lg:h-full min-h-[300px] rounded-xl overflow-hidden border-2 border-orange-200 bg-white">
              {!imgFailed ? (
                <img
                  src="/src/assets/images/teacher_lecture_preparation_1797334230392.jpg"
                  alt="Exam preparation desk"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-blue-50 flex flex-col items-center justify-center p-8 text-blue-950">
                  <GraduationCap className="w-12 h-12 mb-3 text-orange-600" />
                  <p className="font-display font-semibold">{t.guide.heading}</p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 flex flex-col justify-center">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-blue-950">
              {t.guide.heading}
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 mb-8">{t.guide.subheading}</p>

            <div className="divide-y divide-blue-100 border border-blue-200 bg-white rounded-xl px-6">
              {t.guide.steps.map((step) => (
                <div key={step.num} className="py-5 flex items-start gap-4">
                  <span className="font-mono tabular-nums text-sm font-bold text-orange-600 pt-0.5 shrink-0">
                    {step.num}
                  </span>
                  <div>
                    <h3 className="font-display text-base font-semibold text-blue-950">
                      {step.title}
                    </h3>
                    <p className="mt-1 text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
