'use client';

import { useEffect, useState } from 'react';
import { CheckCircle, Loader2, Ticket } from 'lucide-react';
import { useLanguage } from '@/hooks/useLanguage';

// Class dates are stored as midnight UTC of the class day, so format in UTC
const fmtDate = (d) =>
  new Date(d).toLocaleDateString('en-NZ', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

/** Student dashboard: remaining classes, attended classes and packs bought. */
export default function MyClassesCard() {
  const { language } = useLanguage();
  const zh = language === 'zh';
  const t = (en, cn) => (zh ? cn : en);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    fetch('/api/me/classes')
      .then((r) => r.json().then((j) => (r.ok ? j : Promise.reject(new Error(j.error)))))
      .then(setData)
      .catch((err) => setError(err.message || 'Could not load your classes'));
  }, []);

  if (error) return null; // e.g. an admin without a student record: just leave the card out
  if (!data) {
    return (
      <div className="p-6 rounded-3xl border border-glow-cyan/20 bg-card/60 flex justify-center">
        <Loader2 className="w-5 h-5 text-glow-cyan animate-spin" />
      </div>
    );
  }

  const credits = data.classCredits;
  const list = showAll ? data.attended : data.attended.slice(0, 8);

  return (
    <div className="p-6 rounded-3xl border border-glow-cyan/20 bg-card/60 backdrop-blur-sm">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Ticket className="w-4 h-4 text-glow-cyan" /> {t('Classes remaining', '剩余课时')}
          </p>
          <p className="mt-1 font-display text-5xl font-light text-glow-subtle">
            {credits}
            <span className="ml-2 text-lg text-muted-foreground">{t(credits === 1 ? 'class' : 'classes', '节')}</span>
          </p>
          {credits === 0 && (
            <p className="mt-1 text-sm text-amber-300">
              {t('You have no classes left on your pack. Talk to Yuki to top up.', '课包已用完，可以联系 Yuki 续课。')}
            </p>
          )}
          {credits > 0 && credits <= 2 && (
            <p className="mt-1 text-sm text-amber-300">{t('Running low: time to top up soon.', '课时快用完了，可以考虑续课。')}</p>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {t(`${data.attended.length} classes attended`, `已上课 ${data.attended.length} 次`)}
        </p>
      </div>

      <div className="mt-5">
        <p className="text-sm font-medium text-foreground mb-2">{t('Class history', '上课记录')}</p>
        {data.attended.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('No classes recorded yet.', '还没有上课记录。')}</p>
        ) : (
          <ul className="divide-y divide-glow-cyan/10">
            {list.map((a) => (
              <li key={a.id} className="py-2.5 flex items-start justify-between gap-3 text-sm">
                <span className="flex items-start gap-2">
                  <CheckCircle className="w-4 h-4 mt-0.5 text-glow-cyan flex-shrink-0" />
                  <span>
                    <span className="text-foreground">{fmtDate(a.classDate)}</span>
                    <span className="text-muted-foreground"> · {a.classTime}</span>
                    <span className="block text-xs text-muted-foreground">{a.className}</span>
                  </span>
                </span>
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  {a.usedCredit ? t('1 class used', '用了 1 节') : t('Single class', '单次课')}
                </span>
              </li>
            ))}
          </ul>
        )}
        {data.attended.length > 8 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm text-glow-cyan hover:underline">
            {showAll ? t('Show less', '收起') : t(`Show all ${data.attended.length}`, `查看全部 ${data.attended.length} 条`)}
          </button>
        )}
      </div>

      {data.packs.length > 0 && (
        <div className="mt-5">
          <p className="text-sm font-medium text-foreground mb-2">{t('Class packs bought', '购买的课包')}</p>
          <ul className="text-sm text-muted-foreground space-y-1">
            {data.packs.map((p) => (
              <li key={p.id}>
                {t(`${p.classes}-class pack`, `${p.classes} 节课包`)}
                {' · '}
                {p.paidAt ? fmtDate(p.paidAt) : t(`date not recorded${p.year ? ` (${p.year})` : ''}`, `日期未记录${p.year ? `（${p.year}）` : ''}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
