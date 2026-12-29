'use client';

import { useEffect, useState } from 'react';
import { CalendarOff } from 'lucide-react';
import { getUpcomingClassBreak } from '@/lib/class-schedule';
import { useLanguage } from '@/hooks/useLanguage';

const formatDay = (iso, zh) => {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return zh
    ? `${m}月${d}日`
    : date.toLocaleDateString('en-NZ', { day: 'numeric', month: 'long' });
};

// Tells students about a class break (lib/class-schedule.js CLASS_BREAKS).
// Shows from now until the break ends, then disappears by itself.
export default function ClassBreakNotice({ language: languageProp, className = '' }) {
  const { language: siteLanguage } = useLanguage();
  const zh = (languageProp || siteLanguage) === 'zh';
  const [brk, setBrk] = useState(null);

  useEffect(() => {
    setBrk(getUpcomingClassBreak());
  }, []);

  if (!brk) return null;

  return (
    <div className={`flex items-start gap-3 p-4 rounded-2xl border border-amber-400/30 bg-amber-500/10 text-sm ${className}`}>
      <CalendarOff className="w-5 h-5 shrink-0 text-amber-300 mt-0.5" />
      <p className="text-amber-100/90 leading-relaxed">
        {zh
          ? `${formatDay(brk.from, true)}至${formatDay(brk.to, true)}节日休息，暂停所有课程，${brk.resumeLabelZh}起恢复上课。`
          : `Classes are on a holiday break from ${formatDay(brk.from, false)} to ${formatDay(brk.to, false)}, and start again on ${brk.resumeLabelEn}.`}
      </p>
    </div>
  );
}
