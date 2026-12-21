'use client';

import { useLanguage } from '@/hooks/useLanguage';

// Real student testimonials only, each shared with the student's permission.
// While this list is empty the section is hidden and nothing shows on the site.
//
// To add one, copy this shape into the list:
// {
//   quoteEn: 'What the student said, in English.',
//   quoteZh: '学员的原话（中文）。',
//   name: 'First name and initial, as the student agreed',
// },
const testimonials = [];

const Testimonials = () => {
  const { language } = useLanguage();

  if (testimonials.length === 0) return null;

  return (
    <section className="px-6 py-16 bg-gradient-to-b from-transparent via-glow-purple/5 to-transparent">
      <div className="max-w-6xl mx-auto">
        <h2 className="font-display text-4xl md:text-5xl font-light text-glow-subtle mb-12 text-center">
          {language === 'zh' ? '学员分享' : 'From Our Students'}
        </h2>

        <div className="grid md:grid-cols-3 gap-6">
          {testimonials.map((item) => (
            <div
              key={item.name}
              className="p-6 rounded-3xl border border-glow-cyan/20 bg-card/60 backdrop-blur-sm"
            >
              <p className="text-muted-foreground text-sm leading-relaxed mb-4 italic">
                &ldquo;{language === 'zh' && item.quoteZh ? item.quoteZh : item.quoteEn}&rdquo;
              </p>
              <div className="font-medium text-foreground">{item.name}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default Testimonials;
