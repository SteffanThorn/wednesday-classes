'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import FloatingParticles from '@/components/FloatingParticle';
import { Check, ChevronRight, Copy, ExternalLink, Loader2, Ticket } from 'lucide-react';

const money = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

// Form to reserve places for someone who hasn't paid yet
function ReserveForm({ slug, onDone }) {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const input = 'mt-1 w-full px-3 py-2 rounded-lg bg-background/60 border border-glow-cyan/20 text-sm text-foreground focus:outline-none focus:border-glow-cyan/50';

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/admin/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, name, quantity, email, phone, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || '保存失败 / Could not save');
      setName(''); setQuantity(1); setEmail(''); setPhone(''); setNote('');
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-6 items-end">
      <label className="sm:col-span-2 text-xs text-muted-foreground">姓名 *
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={input} placeholder="e.g. Deb" />
      </label>
      <label className="text-xs text-muted-foreground">人数 *
        <input type="number" min={1} max={10} value={quantity} onChange={(e) => setQuantity(e.target.value)} className={input} />
      </label>
      <label className="sm:col-span-3 text-xs text-muted-foreground">备注（可选）
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={input} placeholder="例如：当天付现金" />
      </label>
      <label className="sm:col-span-3 text-xs text-muted-foreground">邮箱（可选）
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} className={input} />
      </label>
      <label className="sm:col-span-2 text-xs text-muted-foreground">电话（可选）
        <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} className={input} />
      </label>
      <button type="submit" disabled={saving || !name.trim()} className="px-3 py-2 rounded-lg bg-glow-cyan/20 border border-glow-cyan/40 text-glow-cyan text-sm hover:bg-glow-cyan/30 disabled:opacity-50">
        {saving ? '保存中…' : '添加预留'}
      </button>
      {error && <p className="sm:col-span-6 text-xs text-red-400">{error}</p>}
    </form>
  );
}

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

  const markPaid = async (r) => {
    const answer = window.prompt(`${r.name} 已经付款（现金或转账）？\n确认收到的金额（NZD）：`, String(r.amount));
    if (answer === null) return;
    const res = await fetch(`/api/admin/events/${r.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'markPaid', amount: answer }),
    });
    if (!res.ok) window.alert((await res.json().catch(() => ({}))).error || '操作失败');
    load();
  };

  const cancelReservation = async (r) => {
    if (!window.confirm(`取消 ${r.name} 的预留（${r.quantity} 个名额）？名额会放回去。`)) return;
    const res = await fetch(`/api/admin/events/${r.id}`, { method: 'DELETE' });
    if (!res.ok) window.alert((await res.json().catch(() => ({}))).error || '操作失败');
    load();
  };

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
            <p className="text-muted-foreground mt-1 text-sm">已付款的报名，以及你帮学员预留、还没付款的名额。</p>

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

                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-glow-cyan/30 bg-glow-cyan/10 p-4 text-glow-cyan">
                      <p className="text-xs">已付款人数</p>
                      <p className="text-3xl font-light mt-1">{ev.people}</p>
                    </div>
                    <div className="rounded-xl border border-glow-purple/30 bg-glow-purple/10 p-4 text-glow-subtle">
                      <p className="text-xs">预留·未付款</p>
                      <p className="text-3xl font-light mt-1">{ev.reservedPeople}</p>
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

                  <div className="mt-6 rounded-xl border border-glow-purple/30 p-4">
                    <h3 className="text-sm font-medium text-glow-subtle">预留名额（未付款）</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      预留的名额算进总名额，别人订不走。她们在网站上付款后（名字、邮箱或电话对得上），预留会自动取消。
                      付现金或转账的，收到钱后点「标记已付款」；不来了就「取消预留」，名额会放回去。
                    </p>
                    {ev.reservations.length > 0 && (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-glow-purple/20 text-left text-glow-subtle">
                              <th className="px-3 py-2 font-medium">姓名</th>
                              <th className="px-3 py-2 font-medium">人数</th>
                              <th className="px-3 py-2 font-medium">应付</th>
                              <th className="px-3 py-2 font-medium">联系方式</th>
                              <th className="px-3 py-2 font-medium">备注</th>
                              <th className="px-3 py-2 font-medium"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {ev.reservations.map((r) => (
                              <tr key={r.id} className="border-b border-glow-purple/10">
                                <td className="px-3 py-2 text-foreground">{r.name}</td>
                                <td className="px-3 py-2">{r.quantity}</td>
                                <td className="px-3 py-2">{money(r.amount)}</td>
                                <td className="px-3 py-2 text-xs text-muted-foreground break-all">{[r.email, r.phone].filter(Boolean).join(' · ') || '-'}</td>
                                <td className="px-3 py-2 text-xs text-muted-foreground">{r.note || '-'}</td>
                                <td className="px-3 py-2 whitespace-nowrap text-right">
                                  <button type="button" onClick={() => markPaid(r)} className="px-2 py-1 rounded border border-green-400/40 text-green-300 text-xs hover:bg-green-500/10">标记已付款</button>
                                  <button type="button" onClick={() => cancelReservation(r)} className="ml-2 px-2 py-1 rounded border border-red-400/40 text-red-300 text-xs hover:bg-red-500/10">取消预留</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <ReserveForm slug={ev.slug} onDone={load} />
                  </div>

                  <h3 className="mt-6 text-sm font-medium text-glow-cyan">已付款</h3>
                  <div className="mt-2 overflow-x-auto">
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
                              <td className="px-3 py-2 whitespace-nowrap">{money(b.amount)}{b.paidOffline && <span className="ml-1 text-xs text-muted-foreground">（现金/转账）</span>}</td>
                              <td className="px-3 py-2 text-xs break-all">{b.email ? <a href={`mailto:${b.email}`} className="text-glow-cyan hover:underline">{b.email}</a> : '-'}</td>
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
