'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Calendar, MapPin } from 'lucide-react';
import { EVENTS } from '@/lib/events';
import { useLanguage } from '@/hooks/useLanguage';

function openEvents() {
  const now = Date.now();
  return Object.values(EVENTS)
    .filter((event) => now < new Date(event.closesAt).getTime())
    .sort((a, b) => new Date(a.closesAt) - new Date(b.closesAt));
}

// Banner at the top of the homepage for each paid event in lib/events.js whose
// bookings are still open. It disappears by itself once bookings close.
export default function UpcomingEvents() {
  const { language } = useLanguage();
  const isZh = language === 'zh';
  // Shown straight away in the page's HTML, then re-checked in the browser
  // so an event that has closed since the site was built is taken away.
  const [events, setEvents] = useState(openEvents);

  useEffect(() => {
    setEvents(openEvents());
  }, []);

  if (events.length === 0) return null;

  return (
    <section className="px-4 sm:px-6 pt-4">
      <div className="max-w-4xl mx-auto space-y-4">
        {events.map((event) => (
          <Link
            key={event.slug}
            href={`/events/${event.slug}`}
            className="group flex items-center gap-4 sm:gap-6 p-3 sm:p-4 rounded-2xl border border-glow-cyan/40
                       bg-gradient-to-r from-glow-cyan/10 via-card/70 to-glow-purple/10 backdrop-blur-sm
                       hover:border-glow-cyan/70 transition-all duration-300 hover:shadow-lg hover:shadow-glow-cyan/20"
          >
            <img
              src={event.poster}
              alt={event.title}
              className="w-20 h-28 sm:w-24 sm:h-32 shrink-0 object-cover rounded-xl border border-border/40"
            />
            <div className="flex-1 min-w-0 text-left">
              <div className="text-[11px] sm:text-xs uppercase tracking-widest text-glow-cyan">
                {isZh ? '近期活动' : 'Upcoming Event'}
              </div>
              <h2 className="font-display text-xl sm:text-2xl text-glow-subtle leading-tight mt-1">
                {event.title}
                {isZh && event.zhName ? ` · ${event.zhName}` : ''}
              </h2>
              <div className="mt-2 space-y-1 text-xs sm:text-sm text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 shrink-0 text-glow-cyan" />
                  <span>
                    {isZh && event.zhDateLabel
                      ? `${event.zhDateLabel} ${event.zhTimeLabel || ''}`
                      : `${event.dateLabel} · ${event.timeLabel}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 shrink-0 text-glow-cyan" />
                  <span>{event.location}</span>
                </div>
              </div>
            </div>
            <span
              className="hidden sm:inline-flex shrink-0 items-center gap-2 px-5 py-2.5 rounded-full
                         bg-glow-cyan/15 border border-glow-cyan/40 text-glow-cyan
                         group-hover:bg-glow-cyan/25 transition-colors"
            >
              {isZh ? '立即报名' : 'Book now'}
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </span>
            <ArrowRight className="sm:hidden w-5 h-5 shrink-0 text-glow-cyan" />
          </Link>
        ))}
      </div>
    </section>
  );
}
