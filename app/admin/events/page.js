'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import FloatingParticles from '@/components/FloatingParticle';
import { Check, ChevronRight, Copy, ExternalLink, Loader2, Ticket } from 'lucide-react';

export default function AdminEventsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [events, setEvents] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [origin, setOrigin] = useState('https://www.innerlight.co.nz');

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/auth/signin');
    else if (status === 'authenticated' && session?.user?.role !== 'admin') router.push('/dashboard');
  }, [status, session, router]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/events');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load');
      setEvents(json.events);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated' && session?.user?.role === 'admin') {
      setOrigin(window.location.origin);
      load();
    }
  }, [status, session, load]);

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      window.prompt('复制这个链接 / Copy this link:', text);
    }
  };

  if (status === 'loading' || !session?.user || session.user.role !== 'admin') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-glow-cyan animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen relative overflow-hidden">
      <FloatingParticles />
      <div className="relative z-10">
        <Header />
        <section className="px-4 sm:px-6 pt-6 pb-16">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center gap-2 mb-6 text-sm">
              <Link href="/admin" className="text-muted-foreground hover:text-glow-cyan">管理后台</Link>
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
              <span className="text-glow-cyan">活动报名</span>
            </div>
            <h1 className="font-display text-3xl md:text-4xl font-light text-glow-subtle flex items-center gap-3">
              <Ticket className="w-7 h-7 text-glow-cyan" /> 活动报名 / Event Bookings
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">只显示已经付款成功的报名。</p>

            {error && <p className="mt-4 text-sm text-red-400">{error}</p>}
            {!events && !error && (
              <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 text-glow-cyan animate-spin" /></div>
            )}

            {events?.map((ev) => {
              const url = `${origin}/events/${ev.slug}`;
              return (
                <div key={ev.slug} className="mt-6 rounded-2xl border border-glow-cyan/20 bg-card/60 p-5">
                  <h2 className="text-xl text-foreground">{ev.title}: {ev.subtitle}</h2>
                  <p className="text-sm text-muted-foreground">{ev.dateLabel}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">付款链接：</span>
                    <code className="text-xs text-foreground break-all">{url}</code>
                    <button type="button" onClick={() => copy(url)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-glow-cyan/30 text-glow-cyan text-xs hover:bg-glow-cyan/10">
                      {copied === url ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied === url ? '已复制' : '复制'}
                    </button>
                    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded border border-glow-cyan/20 text-muted-foreground text-xs hover:text-glow-cyan">
                      <ExternalLink className="w-3 h-3" /> 打开
                    </a>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-glow-cyan/30 bg-glow-cyan/10 p-4 text-glow-cyan">
                      <p className="text-xs">已报名人数</p>
                      <p className="text-3xl font-light mt-1">{ev.people}</p>
                    </div>
                    <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-amber-200">
                      <p className="text-xs">剩余名额</p>
                      <p className="text-3xl font-light mt-1">{ev.placesLeft} / {ev.capacity}</p>
                    </div>
                    <div className="rounded-xl border border-green-400/30 bg-green-500/10 p-4 text-green-300">
                      <p className="text-xs">已收款（NZD）</p>
                      <p className="text-3xl font-light mt-1">${Number(ev.revenue).toFixed(2).replace(/\.00$/, '')}</p>
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    {ev.bookings.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">还没有付款报名 / No paid bookings yet</p>
                    ) : (
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-glow-cyan/20 text-left text-glow-cyan">
                            <th className="px-3 py-2 font-medium">姓名</th>
                            <th className="px-3 py-2 font-medium">人数</th>
                            <th className="px-3 py-2 font-medium">同行者</th>
                            <th className="px-3 py-2 font-medium">金额</th>
                            <th className="px-3 py-2 font-medium">邮箱</th>
                            <th className="px-3 py-2 font-medium">电话</th>
                            <th className="px-3 py-2 font-medium whitespace-nowrap">付款时间</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ev.bookings.map((b) => (
                            <tr key={b.id} className="border-b border-glow-cyan/10">
                              <td className="px-3 py-2 text-foreground">{b.name}</td>
                              <td className="px-3 py-2">{b.quantity}</td>
                              <td className="px-3 py-2 text-muted-foreground">{b.guestNames || '-'}</td>
                              <td className="px-3 py-2">${Number(b.amount).toFixed(2).replace(/\.00$/, '')}</td>
                              <td className="px-3 py-2 text-xs break-all"><a href={`mailto:${b.email}`} className="text-glow-cyan hover:underline">{b.email}</a></td>
                              <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{b.phone || '-'}</td>
                              <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">
                                {b.paidAt ? new Date(b.paidAt).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
