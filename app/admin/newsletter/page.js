'use client';

import { Suspense, useState, useEffect, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Header from '@/components/Header';
import FloatingParticles from '@/components/FloatingParticle';
import { compressImage } from '@/lib/compress-image';
import SendResultPanel from '@/components/SendResultPanel';
import { useLanguage } from '@/hooks/useLanguage';
import { stripHtmlToPlainText } from '@/lib/html-sanitize';
import {
  Loader2,
  Mail,
  Send,
  Save,
  ChevronLeft,
  CheckCircle2,
  Clock,
  Circle,
  Plus,
  Trash2,
  FlaskConical,
  AlertCircle,
  X,
  Pencil,
  Paperclip,
  Video,
  ImagePlus,
} from 'lucide-react';

export const dynamic = 'force-dynamic';

const MAX_ATTACHMENTS = 5;
// All images and files in one email together. Vercel rejects requests over 4.5MB,
// and files grow by a third when encoded for upload.
const MAX_TOTAL_UPLOAD = 3 * 1024 * 1024; // 3MB
const SEND_CONFIRM_PHRASE = 'SEND';

// Same list the server shows inside the email body; anything else is sent as a file
function isEmailImage(file) {
  return ['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'].includes(file?.type);
}

// "（已跳过 2 位已退订的人）" when a send left out people who unsubscribed
function unsubscribedNote(data) {
  const n = Number(data?.skippedUnsubscribed || 0);
  return n > 0 ? `（已跳过 ${n} 位已退订的人）` : '';
}

// ─── Status helpers ───────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  if (status === 'sent') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs
        bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 font-medium">
        <CheckCircle2 className="w-3 h-3" />
        已发送
      </span>
    );
  }
  if (status === 'draft') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs
        bg-amber-500/15 text-amber-400 border border-amber-500/25 font-medium">
        <Clock className="w-3 h-3" />
        草稿
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs
      bg-white/5 text-muted-foreground border border-white/10">
      <Circle className="w-3 h-3" />
      未开始
    </span>
  );
}

function formatDate(dateString) {
  if (!dateString) return '';
  return new Date(dateString).toLocaleDateString('en-NZ', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// ─── Main Component ───────────────────────────────────────────────────────────

function NewsletterAdminPageContent() {
  const COMPANY_TEST_EMAILS = ['innerlightyuki@gmail.com', 'nzsteffan@gmail.com'];
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { language } = useLanguage();
  const isZh = language === 'zh';

  const [weeks, setWeeks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedWeek, setSelectedWeek] = useState(null);

  // Form state
  const [form, setForm] = useState({
    subject: '',
    mainContent: '',
    practiceHighlights: [''],
    instructorNote: '',
  });

  // UI state
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [sendingAllWeeks, setSendingAllWeeks] = useState(false);
  const [confirmSendAllWeeks, setConfirmSendAllWeeks] = useState(false);
  const [confirmSendAllWeeksInput, setConfirmSendAllWeeksInput] = useState('');
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customSendingTest, setCustomSendingTest] = useState(false);
  const [customSendingAll, setCustomSendingAll] = useState(false);
  const [customSendingSelected, setCustomSendingSelected] = useState(false);
  const [customConfirmSendType, setCustomConfirmSendType] = useState(null); // 'all' | 'selected' | null
  const [customConfirmInput, setCustomConfirmInput] = useState('');
  const [customRecipientsLoading, setCustomRecipientsLoading] = useState(false);
  const [customRecipients, setCustomRecipients] = useState([]);
  const [customRecipientsGroups, setCustomRecipientsGroups] = useState({ activeCustomers: [], futureCustomers: [] });
  const [customSelectedEmails, setCustomSelectedEmails] = useState([]);
  const [customRecipientSearch, setCustomRecipientSearch] = useState('');
  const [customForm, setCustomForm] = useState({
    subject: '',
    content: '',
    attachments: [],
    videoUrl: '',
  });
  // 'letter' (plain personal letter, default) or 'designed'; remembered on this device
  const [emailStyle, setEmailStyle] = useState(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('newsletterEmailStyle') === 'designed'
        ? 'designed'
        : 'letter';
    } catch {
      return 'letter';
    }
  });
  const chooseEmailStyle = (value) => {
    setEmailStyle(value);
    try {
      window.localStorage.setItem('newsletterEmailStyle', value);
    } catch {
      // not saved; the choice still applies until the page is reloaded
    }
  };
  const [toast, setToast] = useState(null); // { type: 'success'|'error', message }
  const [sendResult, setSendResult] = useState(null); // { logId, kind, sent, total, failures[] } — see SendResultPanel
  const [confirmSend, setConfirmSend] = useState(false);
  const [confirmSendInput, setConfirmSendInput] = useState('');
  const [confirmSendSelected, setConfirmSendSelected] = useState(false);
  const [confirmSendSelectedInput, setConfirmSendSelectedInput] = useState('');
  const [sendingSelectedWeek, setSendingSelectedWeek] = useState(false);
  const [showWeekRecipientPicker, setShowWeekRecipientPicker] = useState(false);
  const formRef = useRef(null);
  const customFileInputRef = useRef(null);

  // ── Auth guard ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (status === 'unauthenticated') router.push('/auth/signin');
    if (status === 'authenticated' && session?.user?.role !== 'admin') router.push('/dashboard');
  }, [status, session, router]);

  // ── Load weeks data ────────────────────────────────────────────────────────
  useEffect(() => {
    fetchWeeks();
  }, []);

  // ── Share-a-blog-post entry point (from /admin/articles "Share with Students") ──────
  useEffect(() => {
    const shareArticleId = searchParams.get('shareArticleId');
    if (!shareArticleId || status !== 'authenticated' || session?.user?.role !== 'admin') return;

    (async () => {
      try {
        const res = await fetch('/api/admin/articles');
        if (res.ok) {
          const articles = await res.json();
          const article = articles.find((a) => String(a.id) === String(shareArticleId));
          if (article) {
            openCustomComposerWithArticle(article);
          }
        }
      } catch (err) {
        console.error('Failed to load article to share:', err);
      } finally {
        router.replace('/admin/newsletter');
      }
    })();
  }, [searchParams, status, session]);

  async function fetchWeeks() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/newsletter');
      const data = await res.json();
      if (data.success) setWeeks(data.weeks);
    } catch (err) {
      showToast('error', '加载失败，请刷新页面');
    } finally {
      setLoading(false);
    }
  }

  // ── Week selection ─────────────────────────────────────────────────────────
  function handleSelectWeek(week) {
    setSelectedWeek(week);
    setConfirmSend(false);
    setConfirmSendInput('');
    setConfirmSendSelected(false);
    setConfirmSendSelectedInput('');
    setShowWeekRecipientPicker(false);
    if (week.campaign) {
      setForm({
        subject: week.campaign.subject || '',
        mainContent: week.campaign.mainContent || '',
        practiceHighlights:
          week.campaign.practiceHighlights?.length > 0
            ? week.campaign.practiceHighlights
            : [''],
        instructorNote: week.campaign.instructorNote || '',
      });
    } else {
      setForm({
        subject: '',
        mainContent: '',
        practiceHighlights: [''],
        instructorNote: '',
      });
    }
    // Scroll to form
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  function handleBack() {
    setSelectedWeek(null);
    setConfirmSend(false);
    setConfirmSendInput('');
    setConfirmSendSelected(false);
    setConfirmSendSelectedInput('');
    setShowWeekRecipientPicker(false);
  }

  // ── Practice highlights helpers ────────────────────────────────────────────
  function updateHighlight(index, value) {
    setForm((prev) => {
      const updated = [...prev.practiceHighlights];
      updated[index] = value;
      return { ...prev, practiceHighlights: updated };
    });
  }

  function addHighlight() {
    if (form.practiceHighlights.length >= 6) return;
    setForm((prev) => ({ ...prev, practiceHighlights: [...prev.practiceHighlights, ''] }));
  }

  function removeHighlight(index) {
    setForm((prev) => {
      const updated = prev.practiceHighlights.filter((_, i) => i !== index);
      return { ...prev, practiceHighlights: updated.length > 0 ? updated : [''] };
    });
  }

  // ── Toast ──────────────────────────────────────────────────────────────────
  function showToast(type, message) {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  }

  // Persistent send confirmation. Feeds SendResultPanel, which polls the send
  // log so delivered / bounced counts fill in over the next few minutes.
  function showSendResult(data, kind, fallbackTotal = 0) {
    if (!data) return;
    setSendResult({
      logId: data.logId || null,
      kind,
      sent: Number(data.sent || 0),
      total: Number(data.total || fallbackTotal || data.sent || 0),
      failures: Array.isArray(data.failures) ? data.failures : [],
    });
    // Bring it into view.
    setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 50);
  }

  function openCustomComposer() {
    setCustomForm({
      subject: '',
      content: '',
      attachments: [],
      videoUrl: '',
    });
    setCustomConfirmSendType(null);
    setCustomConfirmInput('');
    setCustomSelectedEmails([]);
    setCustomRecipientSearch('');
    setCustomModalOpen(true);
    fetchCustomRecipients();
  }

  // Opens the composer pre-filled with a blog article's title/content, so admin can pick
  // which students to share a just-published post with (triggered by the "Share with
  // Students" button on /admin/articles, which links here with ?shareArticleId=<id>).
  function openCustomComposerWithArticle(article) {
    const title = isZh ? (article.title?.zh || article.title?.en) : (article.title?.en || article.title?.zh);
    // The share composer is plain text (see the email builder), so the blog post's rich
    // HTML content is flattened here - formatting is preserved on the actual blog page,
    // which this email links to below.
    const rawBody = isZh ? (article.content?.zh || article.content?.en) : (article.content?.en || article.content?.zh);
    const body = stripHtmlToPlainText(rawBody);
    const readMoreUrl = `https://www.innerlight.co.nz/blog/${article.id}`;
    const readMoreLine = isZh
      ? `阅读完整文章：${readMoreUrl}`
      : `Read the full post: ${readMoreUrl}`;

    setCustomForm({
      subject: title || '',
      content: `${body || ''}\n\n${readMoreLine}`,
      attachments: [],
      videoUrl: '',
    });
    setCustomConfirmSendType(null);
    setCustomConfirmInput('');
    setCustomSelectedEmails([]);
    setCustomRecipientSearch('');
    setCustomModalOpen(true);
    fetchCustomRecipients();
  }

  function closeCustomComposer() {
    setCustomModalOpen(false);
    setCustomConfirmSendType(null);
    setCustomConfirmInput('');
  }

  async function fetchCustomRecipients() {
    setCustomRecipientsLoading(true);
    try {
      // 并行获取现有客户和未来客户
      const [activeRes, futureRes] = await Promise.all([
        fetch('/api/admin/customers'),
        fetch('/api/admin/future-customers'),
      ]);

      if (!activeRes.ok || !futureRes.ok) {
        throw new Error('Failed to load customers');
      }

      const activeData = await activeRes.json();
      const futureData = await futureRes.json();

      if (!activeData?.success || !futureData?.success) {
        throw new Error(activeData?.error || futureData?.error || 'Failed to load customers');
      }

      // 处理现有客户
      const activeMap = new Map();
      (activeData.customers || []).forEach((customer) => {
        const email = String(customer?.userEmail || '').trim().toLowerCase();
        if (!email) return;
        if (!activeMap.has(email)) {
          activeMap.set(email, {
            email,
            name: String(customer?.userName || 'Student').trim() || 'Student',
            type: 'active',
          });
        }
      });

      const activeSorted = Array.from(activeMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'en'));
      const activeValid = activeSorted.filter((item) => {
        const email = String(item.email || '').trim().toLowerCase();
        if (!email || email.includes('placeholder.local') || email.includes('*')) return false;
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
      });

      // 处理未来客户
      const futureMap = new Map();
      (futureData.customers || []).forEach((customer) => {
        const email = String(customer?.email || '').trim().toLowerCase();
        if (!email) return;
        if (!futureMap.has(email)) {
          futureMap.set(email, {
            email,
            name: String(customer?.name || 'Prospect').trim() || 'Prospect',
            type: 'future',
          });
        }
      });

      const futureSorted = Array.from(futureMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'en'));
      const futureValid = futureSorted.filter((item) => {
        const email = String(item.email || '').trim().toLowerCase();
        if (!email || email.includes('placeholder.local') || email.includes('*')) return false;
        // Already an existing customer: show them only in that group, not twice.
        if (activeMap.has(email)) return false;
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
      });

      // 保存分类的数据
      setCustomRecipientsGroups({
        activeCustomers: activeValid,
        futureCustomers: futureValid,
      });

      // 同时保存组合的列表用于向后兼容
      setCustomRecipients([...activeValid, ...futureValid]);
    } catch (err) {
      showToast('error', '客户列表加载失败，请稍后重试');
      setCustomRecipients([]);
      setCustomRecipientsGroups({ activeCustomers: [], futureCustomers: [] });
    } finally {
      setCustomRecipientsLoading(false);
    }
  }

  function toggleCustomRecipient(email) {
    setCustomSelectedEmails((prev) =>
      prev.includes(email) ? prev.filter((item) => item !== email) : [...prev, email]
    );
  }

  // Select everyone the most recent send of this kind ('custom' or 'weekly')
  // didn't reach, so the same email can be sent again to just them.
  // Addresses Resend has suppressed (bounced / marked spam) are left out.
  async function selectLastFailedRecipients(kind) {
    try {
      const listRes = await fetch('/api/admin/send-logs?limit=20');
      const list = await listRes.json();
      const last = (list.items || []).find((item) => item.kind === kind);
      if (!last) {
        showToast('error', '没有找到上一次的发送记录');
        return;
      }
      const detailRes = await fetch(`/api/admin/send-logs/${last.id}`);
      const detail = await detailRes.json();
      const failed = (detail.log?.recipients || [])
        .filter((r) => r.status === 'failed' && !String(r.error || '').startsWith('Suppressed'))
        .map((r) => String(r.email).toLowerCase());
      if (failed.length === 0) {
        showToast('success', `上一次发送（${last.subject}）没有需要补发的人`);
        return;
      }
      setCustomSelectedEmails([...new Set(failed)]);
      showToast('success', `已选中上次没收到的 ${failed.length} 位（${last.subject}），确认内容后点“发送给已选择客户”`);
    } catch {
      showToast('error', '读取发送记录失败，请重试');
    }
  }

  function toggleSelectAllFilteredRecipients(filteredRecipients) {
    const filteredEmails = filteredRecipients.map((item) => item.email);
    const allSelected = filteredEmails.length > 0 && filteredEmails.every((email) => customSelectedEmails.includes(email));

    if (allSelected) {
      setCustomSelectedEmails((prev) => prev.filter((email) => !filteredEmails.includes(email)));
      return;
    }

    setCustomSelectedEmails((prev) => [...new Set([...prev, ...filteredEmails])]);
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result !== 'string') {
          reject(new Error('文件读取失败'));
          return;
        }
        const base64 = result.split(',')[1];
        if (!base64) {
          reject(new Error('文件编码失败'));
          return;
        }
        resolve(base64);
      };
      reader.onerror = () => reject(new Error('文件读取失败'));
      reader.readAsDataURL(file);
    });
  }

  // Used by both the image picker and the general file picker.
  // Images are shrunk first; everything together must fit in one upload.
  async function handleCustomAddFiles(event) {
    const input = event.target;
    const fileList = Array.from(input.files || []);
    if (fileList.length === 0) return;

    try {
      const remainingSlots = MAX_ATTACHMENTS - customForm.attachments.length;
      if (remainingSlots <= 0) {
        showToast('error', `图片和文件一共最多 ${MAX_ATTACHMENTS} 个`);
        return;
      }

      const prepared = [];
      let total = customForm.attachments.reduce((sum, f) => sum + (f.size || 0), 0);

      for (const original of fileList.slice(0, remainingSlots)) {
        const isImage = original.type.startsWith('image/') || /\.(heic|heif)$/i.test(original.name);
        let file = original;
        if (isImage) {
          try {
            file = await compressImage(original);
          } catch {
            showToast('error', `无法读取图片 ${original.name}，请换成 JPG 或 PNG 再上传`);
            return;
          }
        }

        total += file.size;
        if (total > MAX_TOTAL_UPLOAD) {
          showToast('error', `${original.name} 加上已有的图片和文件超过 3MB，请减少数量或换小一点的文件`);
          return;
        }

        prepared.push({
          filename: file.name,
          content: await readFileAsBase64(file),
          type: file.type || 'application/octet-stream',
          size: file.size,
        });
      }

      setCustomForm((prev) => ({
        ...prev,
        attachments: [...prev.attachments, ...prepared],
      }));

      if (fileList.length > remainingSlots) {
        showToast('error', `一共最多 ${MAX_ATTACHMENTS} 个，只添加了前 ${remainingSlots} 个`);
      }
    } catch {
      showToast('error', '读取文件失败，请重试');
    } finally {
      input.value = '';
    }
  }

  function removeCustomAttachment(index) {
    setCustomForm((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((_, i) => i !== index),
    }));
  }

  async function handleCustomSendTest() {
    if (!customForm.subject.trim() || !customForm.content.trim()) {
      showToast('error', '请先填写主题和正文');
      return;
    }

    setCustomSendingTest(true);
    try {
      const res = await fetch('/api/admin/newsletter/custom-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailStyle,
          subject: customForm.subject,
          content: customForm.content,
          testEmail: COMPANY_TEST_EMAILS,
          attachments: customForm.attachments,
          videoUrl: customForm.videoUrl,
        }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        showToast('success', `测试邮件已发送到 ${COMPANY_TEST_EMAILS.join('、')} ✓`);
      } else {
        showToast('error', data.error || '测试发送失败');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setCustomSendingTest(false);
    }
  }

  async function handleCustomSendAll() {
    if (!customForm.subject.trim() || !customForm.content.trim()) {
      showToast('error', '请先填写主题和正文');
      return;
    }

    setCustomSendingAll(true);
    setCustomConfirmSendType(null);
    setCustomConfirmInput('');

    try {
      const res = await fetch('/api/admin/newsletter/custom-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailStyle,
          subject: customForm.subject,
          content: customForm.content,
          attachments: customForm.attachments,
          videoUrl: customForm.videoUrl,
          confirmPhrase: SEND_CONFIRM_PHRASE,
        }),
      });

      const data = await res.json();
      if (res.ok || data.logId) {
        showSendResult(data, 'custom');
        setCustomModalOpen(false);
      }
      if (res.ok && data.success) {
        showToast('success', `自定义邮件已发送给 ${data.sent} 位学生${unsubscribedNote(data)}`);
      } else if (res.ok && data.partialSuccess) {
        showToast('error', `部分发送成功：${data.sent}/${data.total}，详见发送结果`);
      } else {
        showToast('error', data.error || '发送失败，请重试');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setCustomSendingAll(false);
    }
  }

  async function handleCustomSendSelected() {
    if (!customForm.subject.trim() || !customForm.content.trim()) {
      showToast('error', '请先填写主题和正文');
      return;
    }

    if (customSelectedEmails.length === 0) {
      showToast('error', '请先选择至少 1 位客户');
      return;
    }

    setCustomSendingSelected(true);
    setCustomConfirmSendType(null);
    setCustomConfirmInput('');

    try {
      const res = await fetch('/api/admin/newsletter/custom-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailStyle,
          subject: customForm.subject,
          content: customForm.content,
          attachments: customForm.attachments,
          videoUrl: customForm.videoUrl,
          selectedRecipients: customSelectedEmails,
          confirmPhrase: SEND_CONFIRM_PHRASE,
        }),
      });

      const data = await res.json();
      if (res.ok || data.logId) {
        showSendResult(data, 'custom', customSelectedEmails.length);
        setCustomModalOpen(false);
      }
      if (res.ok && data.success) {
        showToast('success', `自定义邮件已发送给已选择客户（${data.sent} 位）${unsubscribedNote(data)}`);
      } else if (res.ok && data.partialSuccess) {
        showToast('error', `部分发送成功：${data.sent}/${data.total}，详见发送结果`);
      } else {
        showToast('error', data.error || '发送失败，请重试');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setCustomSendingSelected(false);
    }
  }

  function promptCustomSendSelected() {
    if (!customForm.subject.trim() || !customForm.content.trim()) {
      showToast('error', '请先填写主题和正文');
      return;
    }
    if (customSelectedEmails.length === 0) {
      showToast('error', '请先选择至少 1 位客户');
      return;
    }
    setCustomConfirmSendType('selected');
    setCustomConfirmInput('');
  }

  function promptCustomSendAll() {
    if (!customForm.subject.trim() || !customForm.content.trim()) {
      showToast('error', '请先填写主题和正文');
      return;
    }
    setCustomConfirmSendType('all');
    setCustomConfirmInput('');
  }

  // ── Save draft ─────────────────────────────────────────────────────────────
  async function handleSave() {
    if (!form.subject.trim() || !form.mainContent.trim()) {
      showToast('error', '主题和正文内容为必填项');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weekNumber: selectedWeek.week,
          subject: form.subject,
          mainContent: form.mainContent,
          practiceHighlights: form.practiceHighlights.filter((h) => h.trim()),
          instructorNote: form.instructorNote,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('success', '草稿已保存 ✓');
        fetchWeeks(); // refresh status
      } else {
        showToast('error', data.error || '保存失败');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setSaving(false);
    }
  }

  // ── Send test email ────────────────────────────────────────────────────────
  async function handleSendTest() {
    if (!form.subject.trim() || !form.mainContent.trim()) {
      showToast('error', '请先保存草稿再发送测试邮件');
      return;
    }
    // Save first, then send test
    setSendingTest(true);
    try {
      // Save draft first
      await fetch('/api/admin/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weekNumber: selectedWeek.week,
          subject: form.subject,
          mainContent: form.mainContent,
          practiceHighlights: form.practiceHighlights.filter((h) => h.trim()),
          instructorNote: form.instructorNote,
        }),
      });

      // Send test email to admin
      const res = await fetch('/api/admin/newsletter/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailStyle,
          weekNumber: selectedWeek.week,
          testEmail: COMPANY_TEST_EMAILS,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast('success', `测试邮件已发送到 ${COMPANY_TEST_EMAILS.join('、')} ✓`);
      } else {
        showToast('error', data.error || '测试发送失败，请检查发件邮箱域名配置');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setSendingTest(false);
    }
  }

  // ── Send to all students ───────────────────────────────────────────────────
  async function handleSendAll() {
    setSending(true);
    setConfirmSend(false);
    setConfirmSendInput('');
    try {
      // Save draft first
      await fetch('/api/admin/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weekNumber: selectedWeek.week,
          subject: form.subject,
          mainContent: form.mainContent,
          practiceHighlights: form.practiceHighlights.filter((h) => h.trim()),
          instructorNote: form.instructorNote,
        }),
      });

      const res = await fetch('/api/admin/newsletter/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailStyle,
          weekNumber: selectedWeek.week,
          confirmPhrase: SEND_CONFIRM_PHRASE,
        }),
      });
      const data = await res.json();
      if (res.ok || data.logId) showSendResult(data, 'weekly');
      if (res.ok && data.success) {
        showToast('success', `✓ 已成功发送给 ${data.sent} 位学生！${unsubscribedNote(data)}`);
        fetchWeeks();
        setSelectedWeek((prev) => ({ ...prev, campaign: { ...prev.campaign, status: 'sent' } }));
      } else if (res.ok && data.partialSuccess) {
        showToast('error', `部分发送成功：${data.sent}/${data.total}，详见发送结果`);
        fetchWeeks();
      } else {
        showToast('error', data.error || '发送失败，请重试');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setSending(false);
    }
  }

  function toggleWeekRecipientPicker() {
    const nextOpen = !showWeekRecipientPicker;
    setShowWeekRecipientPicker(nextOpen);
    if (nextOpen && customRecipients.length === 0 && !customRecipientsLoading) {
      fetchCustomRecipients();
    }
  }

  function promptSendSelectedForWeek() {
    if (!form.subject.trim() || !form.mainContent.trim()) {
      showToast('error', '请先填写邮件主题和正文内容');
      return;
    }
    if (customSelectedEmails.length === 0) {
      showToast('error', '请先选择至少 1 位客户');
      return;
    }
    setConfirmSend(false);
    setConfirmSendInput('');
    setConfirmSendSelected(true);
  }

  async function handleSendSelectedForWeek() {
    if (!selectedWeek?.week) return;

    setSendingSelectedWeek(true);
    setConfirmSendSelected(false);
    setConfirmSendSelectedInput('');

    try {
      // Save draft first
      await fetch('/api/admin/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          weekNumber: selectedWeek.week,
          subject: form.subject,
          mainContent: form.mainContent,
          practiceHighlights: form.practiceHighlights.filter((h) => h.trim()),
          instructorNote: form.instructorNote,
        }),
      });

      const res = await fetch('/api/admin/newsletter/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emailStyle,
          weekNumber: selectedWeek.week,
          selectedRecipients: customSelectedEmails,
          confirmPhrase: SEND_CONFIRM_PHRASE,
        }),
      });
      const data = await res.json();
      if (res.ok || data.logId) showSendResult(data, 'weekly', customSelectedEmails.length);
      if (res.ok && data.success) {
        showToast('success', `✓ 已发送给已选择客户（${data.sent} 位）${unsubscribedNote(data)}`);
      } else if (res.ok && data.partialSuccess) {
        showToast('error', `部分发送成功：${data.sent}/${data.total}，详见发送结果`);
      } else {
        showToast('error', data.error || '发送失败，请重试');
      }
    } catch (err) {
      showToast('error', '网络错误，请重试');
    } finally {
      setSendingSelectedWeek(false);
    }
  }

  // ── Send all draft weeks to all students ─────────────────────────────────
  async function handleSendAllDraftWeeks() {
    const draftWeeks = weeks
      .filter((week) => week?.campaign?.status === 'draft')
      .sort((a, b) => a.week - b.week);

    if (draftWeeks.length === 0) {
      showToast('error', '目前没有可发送的草稿周');
      setConfirmSendAllWeeks(false);
      return;
    }

    setSendingAllWeeks(true);
    setConfirmSendAllWeeks(false);
    setConfirmSendAllWeeksInput('');

    const successWeeks = [];
    const failedWeeks = [];
    const partialWeeks = [];

    try {
      for (const week of draftWeeks) {
        try {
          const res = await fetch('/api/admin/newsletter/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              emailStyle,
              weekNumber: week.week,
              confirmPhrase: SEND_CONFIRM_PHRASE,
            }),
          });

          const data = await res.json();

          if (res.ok && data.success) {
            successWeeks.push(`Week ${week.week}`);
          } else if (res.ok && data.partialSuccess) {
            partialWeeks.push(`Week ${week.week} (${data.sent}/${data.total})`);
          } else {
            failedWeeks.push(`Week ${week.week}`);
          }
        } catch (err) {
          failedWeeks.push(`Week ${week.week}`);
        }
      }

      await fetchWeeks();

      if (failedWeeks.length === 0 && partialWeeks.length === 0) {
        showToast('success', `✅ 已完成群发：${successWeeks.length} 个草稿周全部发送成功`);
        return;
      }

      const summary = [
        successWeeks.length > 0 ? `成功 ${successWeeks.length}` : null,
        partialWeeks.length > 0 ? `部分成功 ${partialWeeks.length}` : null,
        failedWeeks.length > 0 ? `失败 ${failedWeeks.length}` : null,
      ]
        .filter(Boolean)
        .join(' · ');

      showToast('error', `群发已完成（${summary}）`);
    } finally {
      setSendingAllWeeks(false);
    }
  }

  async function handleClearAllNewsletterContent() {
    setClearingAll(true);
    setConfirmClearAll(false);

    try {
      const res = await fetch('/api/admin/newsletter', {
        method: 'DELETE',
      });
      const data = await res.json();

      if (!res.ok || !data?.success) {
        showToast('error', data?.error || '清空失败，请重试');
        return;
      }

      setSelectedWeek(null);
      setForm({
        subject: '',
        mainContent: '',
        practiceHighlights: [''],
        instructorNote: '',
      });
      await fetchWeeks();
      showToast('success', '✅ 已清空所有邮件内容，可重新整理');
    } catch (err) {
      showToast('error', '网络错误，清空失败');
    } finally {
      setClearingAll(false);
    }
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  if (status === 'loading' || loading) {
    return (
      <div className="min-h-screen relative overflow-hidden">
        <FloatingParticles />
        <div className="relative z-10">
          <Header />
          <div className="flex items-center justify-center min-h-[60vh]">
            <Loader2 className="w-8 h-8 text-glow-cyan animate-spin" />
          </div>
        </div>
      </div>
    );
  }

  if (!session?.user || session.user.role !== 'admin') return null;

  const isSent = selectedWeek?.campaign?.status === 'sent';
  
  // 过滤分类的客户列表
  const filteredActiveCustomers = customRecipientsGroups.activeCustomers.filter((item) => {
    if (!customRecipientSearch.trim()) return true;
    const keyword = customRecipientSearch.trim().toLowerCase();
    return item.name.toLowerCase().includes(keyword) || item.email.toLowerCase().includes(keyword);
  });

  const filteredFutureCustomers = customRecipientsGroups.futureCustomers.filter((item) => {
    if (!customRecipientSearch.trim()) return true;
    const keyword = customRecipientSearch.trim().toLowerCase();
    return item.name.toLowerCase().includes(keyword) || item.email.toLowerCase().includes(keyword);
  });

  const filteredCustomRecipients = [...filteredActiveCustomers, ...filteredFutureCustomers];

  const allFilteredSelected =
    filteredCustomRecipients.length > 0 &&
    filteredCustomRecipients.every((item) => customSelectedEmails.includes(item.email));

  return (
    <div className="min-h-screen relative overflow-hidden">
      <FloatingParticles />

      {/* Toast notification */}
      {toast && (
        <div className={`fixed top-5 right-5 z-50 flex items-center gap-3 px-5 py-3.5
          rounded-2xl shadow-lg border text-sm font-medium transition-all duration-300
          ${toast.type === 'success'
            ? 'bg-emerald-950/90 border-emerald-500/30 text-emerald-300'
            : 'bg-red-950/90 border-red-500/30 text-red-300'}`}>
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          {toast.message}
          <button onClick={() => setToast(null)} className="ml-1 hover:opacity-70">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="relative z-10">
        <Header />

        <section className="px-6 pt-8 pb-16">
          <div className="max-w-5xl mx-auto">

            {/* Page header */}
            <div className="mb-8 flex items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                {selectedWeek && (
                  <button
                    onClick={handleBack}
                    className="p-2 rounded-xl border border-white/10 hover:border-glow-cyan/30
                      text-muted-foreground hover:text-glow-cyan transition-all">
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <Mail className="w-5 h-5 text-glow-cyan" />
                    <h1 className="font-display text-3xl md:text-4xl font-light text-glow-subtle">
                      Newsletter
                    </h1>
                  </div>
                  <p className="text-muted-foreground text-sm">
                    {selectedWeek
                      ? `编辑 Week ${selectedWeek.week} · ${isZh ? selectedWeek.bodyFocusZh : selectedWeek.bodyFocus}`
                      : '12周课程邮件系统 — 四月开始发送'}
                  </p>
                  {/* Applies to every send on this page (weekly and custom, test and real) */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted-foreground">邮件样式 / Email style:</span>
                    {[
                      { value: 'letter', label: '简洁信件风格（推荐，更容易进主要收件箱）' },
                      { value: 'designed', label: '设计版模板' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => chooseEmailStyle(opt.value)}
                        className={`px-3 py-1.5 rounded-lg border transition-colors ${
                          emailStyle === opt.value
                            ? 'bg-glow-cyan/20 border-glow-cyan text-glow-cyan'
                            : 'border-glow-cyan/20 text-muted-foreground hover:border-glow-cyan/40'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {!selectedWeek && (
                  <button
                      onClick={() => {
                        setConfirmSendAllWeeks(true);
                        setConfirmSendAllWeeksInput('');
                      }}
                    disabled={sendingAllWeeks}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium
                      border border-emerald-400/30 text-emerald-400 hover:bg-emerald-400/10 transition-all
                      disabled:opacity-50"
                  >
                    {sendingAllWeeks ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {sendingAllWeeks ? '群发中...' : '发送所有草稿周'}
                  </button>
                )}

                {!selectedWeek && (
                  <button
                    onClick={() => setConfirmClearAll(true)}
                    disabled={clearingAll}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium
                      border border-red-400/30 text-red-300 hover:bg-red-500/10 transition-all
                      disabled:opacity-50"
                  >
                    {clearingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    {clearingAll ? '清空中...' : '清空全部内容'}
                  </button>
                )}

                <a
                  href="/admin/send-logs"
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium
                    border border-white/10 text-muted-foreground hover:text-foreground hover:border-white/20 transition-all"
                >
                  <Clock className="w-4 h-4" />
                  发送记录
                </a>

                <button
                  onClick={openCustomComposer}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium
                    border border-glow-cyan/30 text-glow-cyan hover:bg-glow-cyan/10 transition-all"
                >
                  <Pencil className="w-4 h-4" />
                  写邮件
                </button>
              </div>
            </div>

            {sendResult && (
              <SendResultPanel result={sendResult} onClose={() => setSendResult(null)} />
            )}

            {!selectedWeek && confirmSendAllWeeks && (
              <div className="mb-6 p-4 rounded-xl border border-red-500/25 bg-red-950/15">
                <p className="text-sm text-red-300 mb-3 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  确认要一次性发送所有“草稿”状态的周邮件给全部学生吗？
                </p>
                <p className="text-xs text-muted-foreground mb-2">
                  二次确认：请输入 {SEND_CONFIRM_PHRASE}
                </p>
                <input
                  type="text"
                  value={confirmSendAllWeeksInput}
                  onChange={(e) => setConfirmSendAllWeeksInput(e.target.value)}
                  placeholder={`请输入 ${SEND_CONFIRM_PHRASE}`}
                  className="mb-3 w-full max-w-xs px-3 py-2 rounded-lg border border-white/10 bg-card/50 text-sm focus:outline-none focus:border-red-400/40"
                />
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleSendAllDraftWeeks}
                    disabled={sendingAllWeeks || confirmSendAllWeeksInput.trim() !== SEND_CONFIRM_PHRASE}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                      bg-red-600 hover:bg-red-500 text-white disabled:opacity-50"
                  >
                    {sendingAllWeeks ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    {sendingAllWeeks ? '发送中...' : '确认群发'}
                  </button>
                  <button
                    onClick={() => {
                      setConfirmSendAllWeeks(false);
                      setConfirmSendAllWeeksInput('');
                    }}
                    className="px-4 py-2 rounded-xl text-sm text-muted-foreground border border-white/10 hover:border-white/20"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {!selectedWeek && confirmClearAll && (
              <div className="mb-6 p-4 rounded-xl border border-red-500/25 bg-red-950/15">
                <p className="text-sm text-red-300 mb-3 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  确认清空此页面全部课程与邮件内容吗？此操作不可撤回。
                </p>
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleClearAllNewsletterContent}
                    disabled={clearingAll}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                      bg-red-600 hover:bg-red-500 text-white disabled:opacity-50"
                  >
                    {clearingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    {clearingAll ? '清空中...' : '确认清空'}
                  </button>
                  <button
                    onClick={() => setConfirmClearAll(false)}
                    className="px-4 py-2 rounded-xl text-sm text-muted-foreground border border-white/10 hover:border-white/20"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {customModalOpen && (
              <div className="fixed inset-0 z-40 overflow-y-auto p-4 bg-black/60 backdrop-blur-sm">
                <div className="w-full max-w-2xl my-6 mx-auto rounded-2xl border border-white/10 bg-card/95 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
                  <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
                    <div>
                      <h2 className="text-lg font-medium text-foreground">自定义邮件</h2>
                      <p className="text-xs text-muted-foreground mt-1">
                        节假日通知 / 放假提醒 / 庆祝邮件（可发送给已选择客户或全部客户）
                      </p>
                    </div>
                    <button
                      onClick={closeCustomComposer}
                      className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/5"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4 overflow-y-auto min-h-0">
                    <div>
                      <label className="block text-sm font-medium text-foreground/80 mb-2">
                        邮件主题 <span className="text-red-400">*</span>
                      </label>
                      <p className="text-xs text-muted-foreground mb-2">
                        可用变量：/name/（全名）、/firstName/（名字）、/remainingClasses/（剩余课程）或关键词“剩余课程”
                      </p>
                      <input
                        type="text"
                        value={customForm.subject}
                        onChange={(e) => setCustomForm((p) => ({ ...p, subject: e.target.value }))}
                        placeholder="例如：Easter Holiday Schedule Update 🌸"
                        className="w-full px-4 py-3 rounded-xl border border-white/10 bg-card/50
                          text-foreground placeholder:text-muted-foreground/50 text-sm
                          focus:outline-none focus:border-glow-cyan/40"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-foreground/80 mb-2">
                        邮件正文 <span className="text-red-400">*</span>
                      </label>
                      <p className="text-xs text-muted-foreground mb-2">
                        支持个性化变量：/name/、/firstName/、/first name/、/remainingClasses/（或关键词“剩余课程”）。也可直接写 "Hi Yuki,"，发送时会自动替换为每位客户的名字。
                      </p>
                      <textarea
                        value={customForm.content}
                        onChange={(e) => setCustomForm((p) => ({ ...p, content: e.target.value }))}
                        rows={10}
                        placeholder="输入你要发给客户的内容。空行会自动分段。"
                        className="w-full px-4 py-3 rounded-xl border border-white/10 bg-card/50
                          text-foreground placeholder:text-muted-foreground/40 text-sm leading-relaxed
                          focus:outline-none focus:border-glow-cyan/40 resize-none"
                      />
                    </div>

                    <div>
                      <label className="flex items-center gap-2 text-sm font-medium text-foreground/80 mb-2">
                        <Video className="w-4 h-4 text-glow-cyan" />
                        练习视频链接（可选）
                      </label>
                      <p className="text-xs text-muted-foreground mb-2">
                        粘贴 YouTube / Vimeo / Google Drive 等视频分享链接，邮件中会自动显示一个「观看练习视频」按钮（YouTube 链接还会显示视频缩略图）。
                      </p>
                      <input
                        type="url"
                        value={customForm.videoUrl}
                        onChange={(e) => setCustomForm((p) => ({ ...p, videoUrl: e.target.value }))}
                        placeholder="https://youtu.be/..."
                        className="w-full px-4 py-3 rounded-xl border border-white/10 bg-card/50
                          text-foreground placeholder:text-muted-foreground/40 text-sm
                          focus:outline-none focus:border-glow-cyan/40"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="custom-image-input"
                        className="flex items-center gap-2 text-sm font-medium text-foreground/80 mb-2"
                      >
                        <ImagePlus className="w-4 h-4 text-glow-cyan" />
                        上传图片（可选）
                      </label>
                      <p className="text-xs text-muted-foreground mb-2">
                        图片会显示在邮件正文下方，大图会自动压缩。图片和文件一共最多 {MAX_ATTACHMENTS} 个，合计不超过 3MB。
                      </p>
                      <input
                        id="custom-image-input"
                        type="file"
                        multiple
                        accept="image/*"
                        className="hidden"
                        onChange={handleCustomAddFiles}
                      />
                      <div className="flex flex-wrap gap-3">
                        {customForm.attachments.map((file, index) =>
                          isEmailImage(file) ? (
                            <div
                              key={`${file.filename}-${index}`}
                              className="relative w-28 rounded-xl overflow-hidden border border-white/10 bg-black/20"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`data:${file.type};base64,${file.content}`}
                                alt={file.filename}
                                className="w-28 h-28 object-cover"
                              />
                              <p className="px-2 py-1 text-[11px] text-muted-foreground truncate">{formatBytes(file.size)}</p>
                              <button
                                type="button"
                                onClick={() => removeCustomAttachment(index)}
                                aria-label={`删除图片 ${file.filename}`}
                                className="absolute top-1 right-1 p-1.5 rounded-full bg-black/70 text-white hover:bg-red-500"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : null
                        )}
                        {customForm.attachments.length < MAX_ATTACHMENTS && (
                          <label
                            htmlFor="custom-image-input"
                            className="w-28 h-28 rounded-xl border border-dashed border-glow-cyan/40 text-glow-cyan
                              flex flex-col items-center justify-center gap-1 text-xs cursor-pointer hover:bg-glow-cyan/10 transition-colors"
                          >
                            <ImagePlus className="w-6 h-6" />
                            添加图片
                          </label>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <p className="text-sm text-foreground/90">
                          选择客户发送（可选）
                          <span className="text-xs text-muted-foreground ml-2">
                            已选 {customSelectedEmails.length} 位
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() => selectLastFailedRecipients('custom')}
                          className="px-3 py-1.5 rounded-lg border border-amber-400/40 text-amber-300 text-xs hover:bg-amber-400/10 transition-colors"
                        >
                          只选上次没收到的人
                        </button>
                      </div>

                      <input
                        type="text"
                        value={customRecipientSearch}
                        onChange={(e) => setCustomRecipientSearch(e.target.value)}
                        placeholder="搜索客户姓名或邮箱"
                        className="w-full px-3 py-2.5 rounded-lg border border-white/10 bg-card/50 text-sm focus:outline-none focus:border-glow-cyan/40"
                      />

                      {/* 现有客户部分 */}
                      {customRecipientsLoading ? (
                        <p className="text-xs text-muted-foreground text-center py-4">加载客户列表中...</p>
                      ) : (
                        <>
                          {filteredActiveCustomers.length > 0 && (
                            <div className="rounded-lg border border-glow-cyan/30 bg-glow-cyan/5 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-sm font-semibold text-glow-cyan">
                                  👥 现有客户 ({filteredActiveCustomers.length})
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const allSelectedInGroup = filteredActiveCustomers.every((item) =>
                                      customSelectedEmails.includes(item.email)
                                    );
                                    if (allSelectedInGroup) {
                                      setCustomSelectedEmails((prev) =>
                                        prev.filter(
                                          (email) =>
                                            !filteredActiveCustomers.find((item) => item.email === email)
                                        )
                                      );
                                    } else {
                                      setCustomSelectedEmails((prev) => [
                                        ...new Set([
                                          ...prev,
                                          ...filteredActiveCustomers.map((item) => item.email),
                                        ]),
                                      ]);
                                    }
                                  }}
                                  className="text-xs px-2 py-1 rounded border border-glow-cyan/40 text-glow-cyan hover:bg-glow-cyan/10"
                                >
                                  {filteredActiveCustomers.every((item) =>
                                    customSelectedEmails.includes(item.email)
                                  )
                                    ? '取消全选'
                                    : '全选'}
                                </button>
                              </div>
                              <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                                {filteredActiveCustomers.map((item) => (
                                  <label
                                    key={item.email}
                                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-glow-cyan/10 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={customSelectedEmails.includes(item.email)}
                                      onChange={() => toggleCustomRecipient(item.email)}
                                      className="w-4 h-4"
                                    />
                                    <span className="text-xs text-foreground/90 truncate">
                                      {item.name} · {item.email}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 未来客户名单部分 */}
                          {filteredFutureCustomers.length > 0 && (
                            <div className="rounded-lg border border-amber-400/30 bg-amber-500/5 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-sm font-semibold text-amber-400">
                                  ✨ 未来客户名单 ({filteredFutureCustomers.length})
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const allSelectedInGroup = filteredFutureCustomers.every((item) =>
                                      customSelectedEmails.includes(item.email)
                                    );
                                    if (allSelectedInGroup) {
                                      setCustomSelectedEmails((prev) =>
                                        prev.filter(
                                          (email) =>
                                            !filteredFutureCustomers.find((item) => item.email === email)
                                        )
                                      );
                                    } else {
                                      setCustomSelectedEmails((prev) => [
                                        ...new Set([
                                          ...prev,
                                          ...filteredFutureCustomers.map((item) => item.email),
                                        ]),
                                      ]);
                                    }
                                  }}
                                  className="text-xs px-2 py-1 rounded border border-amber-400/40 text-amber-400 hover:bg-amber-500/10"
                                >
                                  {filteredFutureCustomers.every((item) =>
                                    customSelectedEmails.includes(item.email)
                                  )
                                    ? '取消全选'
                                    : '全选'}
                                </button>
                              </div>
                              <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                                {filteredFutureCustomers.map((item) => (
                                  <label
                                    key={item.email}
                                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-amber-500/10 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={customSelectedEmails.includes(item.email)}
                                      onChange={() => toggleCustomRecipient(item.email)}
                                      className="w-4 h-4"
                                    />
                                    <span className="text-xs text-amber-300/90 truncate">
                                      {item.name} · {item.email}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {filteredCustomRecipients.length === 0 && (
                            <p className="text-xs text-muted-foreground text-center py-4">没有匹配的客户</p>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={promptCustomSendSelected}
                        disabled={customSendingAll || customSendingTest || customSendingSelected || customSelectedEmails.length === 0}
                        className={`w-full mt-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all disabled:opacity-50 ${
                          customSelectedEmails.length > 0
                            ? 'bg-emerald-500 text-black hover:bg-emerald-400 shadow-[0_0_0_1px_rgba(16,185,129,0.35)]'
                            : 'bg-white/10 text-muted-foreground'
                        }`}
                      >
                        {customSendingSelected ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        {customSendingSelected
                          ? '发送中...'
                          : customSelectedEmails.length > 0
                          ? `发送给已选择客户（${customSelectedEmails.length}）`
                          : '请先选择客户'}
                      </button>
                    </div>

                      <input
                        ref={customFileInputRef}
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip"
                        className="hidden"
                        onChange={handleCustomAddFiles}
                      />

                      <button
                        type="button"
                        onClick={() => customFileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium
                          border border-white/15 text-foreground hover:border-glow-cyan/40 hover:bg-white/5 transition-all"
                      >
                        <Paperclip className="w-4 h-4" />
                        添加文件（PDF、Word 等）
                      </button>

                      {customForm.attachments.some((f) => !isEmailImage(f)) && (
                        <div className="rounded-xl border border-white/10 bg-black/15 p-3 space-y-2">
                          <p className="text-xs text-muted-foreground">
                            已添加 {customForm.attachments.filter((f) => !isEmailImage(f)).length} 个文件
                          </p>
                          <div className="space-y-1.5">
                            {customForm.attachments.map((file, index) => isEmailImage(file) ? null : (
                              <div
                                key={`${file.filename}-${index}`}
                                className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 bg-white/5"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm text-foreground truncate">{file.filename}</p>
                                  <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeCustomAttachment(index)}
                                  className="p-1.5 rounded-md text-muted-foreground hover:text-red-300 hover:bg-red-500/10"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                    {customConfirmSendType && (
                      <div className="p-4 rounded-xl border border-red-500/25 bg-red-950/15">
                        <p className="text-sm text-red-300 mb-3 flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 flex-shrink-0" />
                          {customConfirmSendType === 'selected'
                            ? `确认发送这封自定义邮件给已选择的 ${customSelectedEmails.length} 位客户吗？`
                            : '确认发送这封自定义邮件给所有客户吗？'}
                        </p>
                        <p className="text-xs text-muted-foreground mb-2">
                          二次确认：请输入 {SEND_CONFIRM_PHRASE}
                        </p>
                        <input
                          type="text"
                          value={customConfirmInput}
                          onChange={(e) => setCustomConfirmInput(e.target.value)}
                          placeholder={`请输入 ${SEND_CONFIRM_PHRASE}`}
                          className="mb-3 w-full max-w-xs px-3 py-2 rounded-lg border border-white/10 bg-card/50 text-sm focus:outline-none focus:border-red-400/40"
                        />
                        <div className="flex items-center gap-3">
                          <button
                            onClick={customConfirmSendType === 'selected' ? handleCustomSendSelected : handleCustomSendAll}
                            disabled={customSendingAll || customSendingSelected || customConfirmInput.trim() !== SEND_CONFIRM_PHRASE}
                            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                              bg-red-600 hover:bg-red-500 text-white disabled:opacity-50"
                          >
                            {customSendingAll || customSendingSelected ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                            {customSendingAll || customSendingSelected ? '发送中...' : '确认发送'}
                          </button>
                          <button
                            onClick={() => {
                              setCustomConfirmSendType(null);
                              setCustomConfirmInput('');
                            }}
                            className="px-4 py-2 rounded-xl text-sm text-muted-foreground
                              border border-white/10 hover:border-white/20"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="px-5 py-4 border-t border-white/10 flex flex-wrap items-center gap-3 justify-end bg-card/95 shrink-0">
                    <button
                      onClick={handleCustomSendTest}
                      disabled={customSendingTest || customSendingAll || customSendingSelected}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                        border border-violet-400/30 text-violet-400 hover:bg-violet-400/10
                        disabled:opacity-50"
                    >
                      {customSendingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />}
                      {customSendingTest ? '发送中...' : '发测试邮件给我'}
                    </button>

                    <button
                      onClick={promptCustomSendSelected}
                      disabled={customSendingAll || customSendingTest || customSendingSelected}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                        border border-emerald-400/30 text-emerald-400 hover:bg-emerald-400/10
                        disabled:opacity-50"
                    >
                      {customSendingSelected ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      {customSendingSelected ? '发送中...' : '发送给已选择客户'}
                    </button>

                    <button
                      onClick={promptCustomSendAll}
                      disabled={customSendingAll || customSendingTest || customSendingSelected}
                      className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                        bg-gradient-to-r from-sky-600 to-violet-600 hover:from-sky-500 hover:to-violet-500
                        text-white disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                      发送给所有客户
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── 12-Week Grid ── */}
            {!selectedWeek && (
              <>
                {/* Course info card */}
                <div className="mb-6 p-5 rounded-2xl border border-glow-cyan/20
                  bg-gradient-to-r from-sky-950/40 to-violet-950/40 backdrop-blur-sm">
                  <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
                    <div>
                      <span className="text-muted-foreground">课程开始：</span>
                      <span className="text-foreground font-medium ml-1">2026年4月1日（周三 9:15）</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">总周数：</span>
                      <span className="text-foreground font-medium ml-1">5 Weeks（4月）</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">主题：</span>
                      <span className="text-foreground font-medium ml-1">功能性疼痛缓解系列（周三上午 9:15）</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {weeks.map((week) => {
                    const campaignStatus = week.campaign?.status || null;
                    return (
                      <button
                        key={week.week}
                        onClick={() => handleSelectWeek(week)}
                        className={`relative p-4 rounded-2xl border text-left transition-all duration-300
                          hover:scale-[1.02] active:scale-[0.98] group
                          ${campaignStatus === 'sent'
                            ? 'border-emerald-500/25 bg-emerald-950/20 hover:border-emerald-500/40'
                            : campaignStatus === 'draft'
                            ? 'border-amber-500/25 bg-amber-950/15 hover:border-amber-500/40'
                            : 'border-white/8 bg-card/40 hover:border-glow-cyan/30 hover:bg-card/60'
                          } backdrop-blur-sm`}>

                        <div className="flex items-start justify-between gap-2 mb-3">
                          <span className="text-2xl">{week.emoji}</span>
                          <StatusBadge status={campaignStatus} />
                        </div>

                        <p className="text-xs text-muted-foreground mb-0.5">Week {week.week}</p>
                        <p className="text-sm font-medium text-foreground leading-tight mb-1">
                          {isZh ? week.titleZh : week.title}
                        </p>
                        <p className="text-xs text-muted-foreground/70">{isZh ? week.bodyFocusZh : week.bodyFocus}</p>
                        {Array.isArray(week.classSummaries) && week.classSummaries.length > 0 && (
                          <div className="mt-2 space-y-1">
                            {week.classSummaries.slice(0, 3).map((item, idx) => {
                              const dotColor =
                                item.slot === 'Wed 9:15'  ? 'bg-orange-400' :
                                item.slot === 'Thu 17:30' ? 'bg-glow-teal' :
                                item.slot === 'Fri 18:00' ? 'bg-glow-purple' : 'bg-white/30';
                              return (
                                <p key={`${week.week}-${item.slot}-${idx}`} className="flex items-center gap-1.5 text-[11px] text-muted-foreground/75 leading-snug">
                                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                                  {item.slot} · {isZh ? item.topicZh : item.topic}
                                </p>
                              );
                            })}
                          </div>
                        )}

                        {campaignStatus === 'sent' && week.campaign?.sentAt && (
                          <p className="mt-2 text-xs text-emerald-400/70">
                            {formatDate(week.campaign.sentAt)} · {week.campaign.recipientCount} 人
                          </p>
                        )}
                        {campaignStatus === 'draft' && (
                          <p className="mt-2 text-xs text-amber-400/70">
                            已保存草稿
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="mt-6 flex items-center gap-6 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500/50" />
                    已发送
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-amber-500/50" />
                    草稿已保存
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-white/20" />
                    未开始
                  </div>
                </div>
              </>
            )}

            {/* ── Edit Form ── */}
            {selectedWeek && (
              <div ref={formRef} className="space-y-6">

                {/* Week info header */}
                <div className="p-5 rounded-2xl border border-white/10 bg-gradient-to-r
                  from-sky-950/30 to-violet-950/30 backdrop-blur-sm flex items-center gap-4">
                  <span className="text-4xl">{selectedWeek.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-muted-foreground text-sm">Week {selectedWeek.week} of 12</span>
                      <StatusBadge status={selectedWeek.campaign?.status} />
                    </div>
                    <p className="text-xl font-light text-foreground mt-0.5">
                      {isZh ? selectedWeek.titleZh : selectedWeek.title}
                    </p>
                    <p className="text-sm text-muted-foreground mt-0.5">
                      Body Focus: <strong className="text-foreground/80">{isZh ? selectedWeek.bodyFocusZh : selectedWeek.bodyFocus}</strong>
                    </p>
                    {Array.isArray(selectedWeek.classSummaries) && selectedWeek.classSummaries.length > 0 && (
                      <div className="mt-3 space-y-1.5">
                        {selectedWeek.classSummaries.map((item, idx) => {
                          const accentColor =
                            item.slot === 'Wed 9:15'  ? 'text-orange-400 border-orange-400/40 bg-orange-400/10' :
                            item.slot === 'Thu 17:30' ? 'text-glow-teal border-glow-teal/40 bg-glow-teal/10' :
                            item.slot === 'Fri 18:00' ? 'text-glow-purple border-glow-purple/40 bg-glow-purple/10' : 'text-muted-foreground';
                          return (
                            <div key={`summary-${selectedWeek.week}-${item.slot}-${idx}`}
                              className={`flex items-start gap-2 px-3 py-2 rounded-lg border ${accentColor}`}>
                              <span className="text-[11px] font-bold shrink-0 mt-0.5">{item.slot}</span>
                              <span className="text-xs text-muted-foreground">
                                <span className="font-medium text-foreground/80">{isZh ? item.topicZh : item.topic}</span>
                                {' '}— {isZh ? item.summaryZh : item.summary}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  {selectedWeek.campaign?.sentAt && (
                    <div className="text-right text-xs text-emerald-400">
                      <p>已发送</p>
                      <p>{formatDate(selectedWeek.campaign.sentAt)}</p>
                      <p>{selectedWeek.campaign.recipientCount} 位学生</p>
                    </div>
                  )}
                </div>

                {isSent && (
                  <div className="flex items-center gap-3 p-4 rounded-xl border
                    border-amber-500/25 bg-amber-950/15 text-amber-300 text-sm">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    这封邮件已发送。你仍可修改内容保存草稿，但不会重新发送。
                  </div>
                )}

                {/* ── Email Subject ── */}
                <div>
                  <label className="block text-sm font-medium text-foreground/80 mb-2">
                    邮件主题 <span className="text-red-400">*</span>
                  </label>
                  <p className="text-xs text-muted-foreground mb-2">
                    可用变量：/name/（全名）、/firstName/（名字）、/remainingClasses/（剩余课程）或关键词“剩余课程”
                  </p>
                  <input
                    type="text"
                    value={form.subject}
                    onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))}
                    placeholder={`Week ${selectedWeek.week} · ${selectedWeek.title} — INNER LIGHT Yoga`}
                    className="w-full px-4 py-3 rounded-xl border border-white/10 bg-card/50
                      text-foreground placeholder:text-muted-foreground/50 text-sm
                      focus:outline-none focus:border-glow-cyan/40 focus:bg-card/70 transition-all"
                  />
                </div>

                {/* ── Main Content ── */}
                <div>
                  <label className="block text-sm font-medium text-foreground/80 mb-2">
                    邮件正文 <span className="text-red-400">*</span>
                  </label>
                  <p className="text-xs text-muted-foreground mb-2">
                    用来介绍这周的课程主题。每段文字之间用空行分隔（新段落）。支持 /name/、/firstName/ 个性化。
                  </p>
                  <textarea
                    value={form.mainContent}
                    onChange={(e) => setForm((p) => ({ ...p, mainContent: e.target.value }))}
                    rows={8}
                    placeholder={`Hi everyone,\n\nThis week we focus on ${selectedWeek.bodyFocus}...\n\n${selectedWeek.description}`}
                    className="w-full px-4 py-3 rounded-xl border border-white/10 bg-card/50
                      text-foreground placeholder:text-muted-foreground/40 text-sm leading-relaxed
                      focus:outline-none focus:border-glow-cyan/40 focus:bg-card/70
                      transition-all resize-none font-sans"
                  />
                </div>

                {/* ── Practice Highlights ── */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-medium text-foreground/80">
                      本周亮点 <span className="text-muted-foreground font-normal">(可选，最多6条)</span>
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground mb-3">
                    每行一个要点，显示在邮件中间的蓝色卡片里。
                  </p>
                  <div className="space-y-2">
                    {form.practiceHighlights.map((h, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-violet-400 text-sm w-3 flex-shrink-0">◆</span>
                        <input
                          type="text"
                          value={h}
                          onChange={(e) => updateHighlight(i, e.target.value)}
                          placeholder={`亮点 ${i + 1}，例如：Hip flexor stretches · 髋屈肌伸展`}
                          className="flex-1 px-3 py-2 rounded-lg border border-white/10 bg-card/50
                            text-foreground placeholder:text-muted-foreground/40 text-sm
                            focus:outline-none focus:border-glow-cyan/40 transition-all"
                        />
                        {form.practiceHighlights.length > 1 && (
                          <button
                            onClick={() => removeHighlight(i)}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-red-400
                              hover:bg-red-950/30 transition-all">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {form.practiceHighlights.length < 6 && (
                      <button
                        onClick={addHighlight}
                        className="flex items-center gap-1.5 text-xs text-muted-foreground
                          hover:text-glow-cyan transition-colors mt-1 pl-5">
                        <Plus className="w-3.5 h-3.5" />
                        添加亮点
                      </button>
                    )}
                  </div>
                </div>

                {/* ── Instructor Note ── */}
                <div>
                  <label className="block text-sm font-medium text-foreground/80 mb-2">
                    Yuki 的私人留言 <span className="text-muted-foreground font-normal">(可选)</span>
                  </label>
                  <p className="text-xs text-muted-foreground mb-2">
                    显示在邮件底部，以斜体引用的形式呈现，很适合分享一段感悟或鼓励的话。
                  </p>
                  <textarea
                    value={form.instructorNote}
                    onChange={(e) => setForm((p) => ({ ...p, instructorNote: e.target.value }))}
                    rows={3}
                    placeholder="例如：Remember, yoga is not about touching your toes — it's about what you learn on the way down..."
                    className="w-full px-4 py-3 rounded-xl border border-white/10 bg-card/50
                      text-foreground placeholder:text-muted-foreground/40 text-sm leading-relaxed
                      focus:outline-none focus:border-glow-cyan/40 focus:bg-card/70
                      transition-all resize-none font-sans italic"
                  />
                </div>

                {/* ── Action Buttons ── */}
                <div className="pt-2">

                  {showWeekRecipientPicker && (
                    <div className="mb-4 rounded-xl border border-emerald-500/25 bg-emerald-950/10 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-foreground/90">
                          单独发送对象（已选 {customSelectedEmails.length} 位）
                        </p>
                        <button
                          type="button"
                          onClick={() => selectLastFailedRecipients('weekly')}
                          className="px-3 py-1.5 rounded-lg border border-amber-400/40 text-amber-300 text-xs hover:bg-amber-400/10 transition-colors"
                        >
                          只选上次没收到的人
                        </button>
                      </div>

                      <input
                        type="text"
                        value={customRecipientSearch}
                        onChange={(e) => setCustomRecipientSearch(e.target.value)}
                        placeholder="搜索客户姓名或邮箱"
                        className="w-full px-3 py-2.5 rounded-lg border border-white/10 bg-card/50 text-sm focus:outline-none focus:border-glow-cyan/40"
                      />

                      {customRecipientsLoading ? (
                        <p className="text-xs text-muted-foreground text-center py-4">加载客户列表中...</p>
                      ) : (
                        <>
                          {/* 现有客户部分 */}
                          {filteredActiveCustomers.length > 0 && (
                            <div className="rounded-lg border border-glow-cyan/30 bg-glow-cyan/5 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-sm font-semibold text-glow-cyan">
                                  👥 现有客户 ({filteredActiveCustomers.length})
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const allSelectedInGroup = filteredActiveCustomers.every((item) =>
                                      customSelectedEmails.includes(item.email)
                                    );
                                    if (allSelectedInGroup) {
                                      setCustomSelectedEmails((prev) =>
                                        prev.filter(
                                          (email) =>
                                            !filteredActiveCustomers.find((item) => item.email === email)
                                        )
                                      );
                                    } else {
                                      setCustomSelectedEmails((prev) => [
                                        ...new Set([
                                          ...prev,
                                          ...filteredActiveCustomers.map((item) => item.email),
                                        ]),
                                      ]);
                                    }
                                  }}
                                  className="text-xs px-2 py-1 rounded border border-glow-cyan/40 text-glow-cyan hover:bg-glow-cyan/10"
                                >
                                  {filteredActiveCustomers.every((item) =>
                                    customSelectedEmails.includes(item.email)
                                  )
                                    ? '取消全选'
                                    : '全选'}
                                </button>
                              </div>
                              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                                {filteredActiveCustomers.map((item) => (
                                  <label
                                    key={`week-${item.email}`}
                                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-glow-cyan/10 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={customSelectedEmails.includes(item.email)}
                                      onChange={() => toggleCustomRecipient(item.email)}
                                      className="w-4 h-4"
                                    />
                                    <span className="text-xs text-foreground/90 truncate">
                                      {item.name} · {item.email}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 未来客户名单部分 */}
                          {filteredFutureCustomers.length > 0 && (
                            <div className="rounded-lg border border-amber-400/30 bg-amber-500/5 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-sm font-semibold text-amber-400">
                                  ✨ 未来客户名单 ({filteredFutureCustomers.length})
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const allSelectedInGroup = filteredFutureCustomers.every((item) =>
                                      customSelectedEmails.includes(item.email)
                                    );
                                    if (allSelectedInGroup) {
                                      setCustomSelectedEmails((prev) =>
                                        prev.filter(
                                          (email) =>
                                            !filteredFutureCustomers.find((item) => item.email === email)
                                        )
                                      );
                                    } else {
                                      setCustomSelectedEmails((prev) => [
                                        ...new Set([
                                          ...prev,
                                          ...filteredFutureCustomers.map((item) => item.email),
                                        ]),
                                      ]);
                                    }
                                  }}
                                  className="text-xs px-2 py-1 rounded border border-amber-400/40 text-amber-400 hover:bg-amber-500/10"
                                >
                                  {filteredFutureCustomers.every((item) =>
                                    customSelectedEmails.includes(item.email)
                                  )
                                    ? '取消全选'
                                    : '全选'}
                                </button>
                              </div>
                              <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                                {filteredFutureCustomers.map((item) => (
                                  <label
                                    key={`week-${item.email}`}
                                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-amber-500/10 cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={customSelectedEmails.includes(item.email)}
                                      onChange={() => toggleCustomRecipient(item.email)}
                                      className="w-4 h-4"
                                    />
                                    <span className="text-xs text-amber-300/90 truncate">
                                      {item.name} · {item.email}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {filteredCustomRecipients.length === 0 && (
                            <p className="text-xs text-muted-foreground text-center py-4">没有匹配的客户</p>
                          )}
                        </>
                      )}

                      <p className="text-xs text-muted-foreground">
                        仅发送给勾选客户，不会标记为“已发送给所有学生”。
                      </p>
                    </div>
                  )}

                  {/* Confirm send dialog */}
                  {confirmSend && (
                    <div className="mb-4 p-4 rounded-xl border border-red-500/25 bg-red-950/15">
                      <p className="text-sm text-red-300 mb-3 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                        确认要将 Week {selectedWeek.week} 的邮件发送给所有学生吗？此操作无法撤回。
                      </p>
                      <p className="text-xs text-muted-foreground mb-2">
                        二次确认：请输入 {SEND_CONFIRM_PHRASE}
                      </p>
                      <input
                        type="text"
                        value={confirmSendInput}
                        onChange={(e) => setConfirmSendInput(e.target.value)}
                        placeholder={`请输入 ${SEND_CONFIRM_PHRASE}`}
                        className="mb-3 w-full max-w-xs px-3 py-2 rounded-lg border border-white/10 bg-card/50 text-sm focus:outline-none focus:border-red-400/40"
                      />
                      <div className="flex items-center gap-3">
                        <button
                          onClick={handleSendAll}
                          disabled={sending || confirmSendInput.trim() !== SEND_CONFIRM_PHRASE}
                          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                            bg-red-600 hover:bg-red-500 text-white transition-colors
                            disabled:opacity-50 disabled:cursor-not-allowed">
                          {sending ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {sending ? '发送中...' : '确认发送'}
                        </button>
                        <button
                          onClick={() => {
                            setConfirmSend(false);
                            setConfirmSendInput('');
                          }}
                          className="px-4 py-2 rounded-xl text-sm text-muted-foreground
                            hover:text-foreground border border-white/10 hover:border-white/20
                            transition-all">
                          取消
                        </button>
                      </div>
                    </div>
                  )}

                  {confirmSendSelected && (
                    <div className="mb-4 p-4 rounded-xl border border-red-500/25 bg-red-950/15">
                      <p className="text-sm text-red-300 mb-3 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                        确认要将 Week {selectedWeek.week} 的邮件发送给已选择的 {customSelectedEmails.length} 位客户吗？
                      </p>
                      <p className="text-xs text-muted-foreground mb-2">
                        二次确认：请输入 {SEND_CONFIRM_PHRASE}
                      </p>
                      <input
                        type="text"
                        value={confirmSendSelectedInput}
                        onChange={(e) => setConfirmSendSelectedInput(e.target.value)}
                        placeholder={`请输入 ${SEND_CONFIRM_PHRASE}`}
                        className="mb-3 w-full max-w-xs px-3 py-2 rounded-lg border border-white/10 bg-card/50 text-sm focus:outline-none focus:border-red-400/40"
                      />
                      <div className="flex items-center gap-3">
                        <button
                          onClick={handleSendSelectedForWeek}
                          disabled={sendingSelectedWeek || confirmSendSelectedInput.trim() !== SEND_CONFIRM_PHRASE}
                          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium
                            bg-red-600 hover:bg-red-500 text-white transition-colors
                            disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {sendingSelectedWeek ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          {sendingSelectedWeek ? '发送中...' : '确认发送'}
                        </button>
                        <button
                          onClick={() => {
                            setConfirmSendSelected(false);
                            setConfirmSendSelectedInput('');
                          }}
                          className="px-4 py-2 rounded-xl text-sm text-muted-foreground
                            hover:text-foreground border border-white/10 hover:border-white/20
                            transition-all"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3">
                    {/* Save Draft */}
                    <button
                      onClick={handleSave}
                      disabled={saving}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium
                        border border-glow-cyan/30 text-glow-cyan hover:bg-glow-cyan/10
                        transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                      {saving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      {saving ? '保存中...' : '保存草稿'}
                    </button>

                    {/* Send Test */}
                    <button
                      onClick={handleSendTest}
                      disabled={sendingTest || saving}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium
                        border border-violet-400/30 text-violet-400 hover:bg-violet-400/10
                        disabled:opacity-50 disabled:cursor-not-allowed">
                      {sendingTest ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <FlaskConical className="w-4 h-4" />
                      )}
                      {sendingTest ? '发送中...' : '发测试邮件给我'}
                    </button>

                    {/* Send All */}
                    {!isSent && (
                      <button
                        onClick={toggleWeekRecipientPicker}
                        disabled={sending || sendingSelectedWeek}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium
                          border border-emerald-400/30 text-emerald-400 hover:bg-emerald-400/10
                          transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Send className="w-4 h-4" />
                        {showWeekRecipientPicker ? '收起选择客户' : '单独发送给已选择客户'}
                      </button>
                    )}

                    {!isSent && showWeekRecipientPicker && (
                      <button
                        onClick={promptSendSelectedForWeek}
                        disabled={sending || sendingSelectedWeek || customSelectedEmails.length === 0}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium
                          border border-emerald-400/30 text-emerald-300 hover:bg-emerald-400/10
                          transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {sendingSelectedWeek ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        {customSelectedEmails.length > 0
                          ? `确认发送给已选择客户（${customSelectedEmails.length}）`
                          : '请先选择客户'}
                      </button>
                    )}

                    {!isSent && (
                      <button
                        onClick={() => {
                          if (!form.subject.trim() || !form.mainContent.trim()) {
                            showToast('error', '请先填写邮件主题和正文内容');
                            return;
                          }
                          setConfirmSendSelected(false);
                          setConfirmSendSelectedInput('');
                          setConfirmSend(true);
                          setConfirmSendInput('');
                        }}
                        disabled={sending || sendingSelectedWeek}
                        className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium
                          bg-gradient-to-r from-sky-600 to-violet-600 hover:from-sky-500 hover:to-violet-500
                          text-white shadow-sm transition-all
                          disabled:opacity-50 disabled:cursor-not-allowed">
                        <Send className="w-4 h-4" />
                        发送给所有学生
                      </button>
                    )}

                    {isSent && (
                      <span className="flex items-center gap-1.5 text-sm text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        已发送给 {selectedWeek.campaign.recipientCount} 位学生
                      </span>
                    )}
                  </div>
                </div>

              </div>
            )}

          </div>
        </section>
      </div>
    </div>
  );
}

export default function NewsletterAdminPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <Loader2 className="w-8 h-8 text-glow-cyan animate-spin" />
        </div>
      }
    >
      <NewsletterAdminPageContent />
    </Suspense>
  );
}
