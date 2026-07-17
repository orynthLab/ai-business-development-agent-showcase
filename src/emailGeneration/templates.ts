// Template selection (Phase 6 scope item): docs/07-email-generation-engine.md
// mandates one fixed 6-part structure for every email (greeting → intro →
// observation → single service pitch → single CTA → signature) — there
// isn't a documented set of structurally different templates. What
// varies here is the subject-line style and CTA framing, picked
// deterministically by which service/angle is being pitched, so emails
// for a "Website Modernization" opportunity don't read identically to
// ones for an "AI Automation" opportunity. The AI still writes the
// actual subject/body text — this only selects which style to write in.

export interface EmailTemplate {
  id: string;
  /** Matched case-insensitively against Best Matching Service, then Primary Contact Angle. */
  keywords: string[];
  /** Shown to the model as style inspiration — never copied verbatim. */
  subjectExamples: string[];
  ctaGuidance: string;
}

export const EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: 'website-and-mobile',
    keywords: ['website', 'mobile'],
    subjectExamples: ['A small idea after visiting your website', 'Quick suggestion for {{company}}'],
    ctaGuidance: 'Offer a quick, no-pressure look at what an updated site or app experience could look like.',
  },
  {
    id: 'automation',
    keywords: ['automation', 'ai agent', 'workflow', 'ai automation'],
    subjectExamples: ['Possible automation opportunity', 'Idea for {{company}}'],
    ctaGuidance: 'Offer to share a couple of automation ideas specific to what was described.',
  },
  {
    id: 'custom-build',
    keywords: ['custom software', 'saas', 'dashboard', 'internal', 'api integration', 'ocr', 'document ai'],
    subjectExamples: ['Quick suggestion for {{company}}', 'Idea for {{company}}'],
    ctaGuidance: 'Offer a short call to explore whether a custom build makes sense for them.',
  },
  {
    id: 'partnership',
    keywords: ['white-label', 'partnership'],
    subjectExamples: ['Potential collaboration for {{company}}'],
    ctaGuidance: 'Propose exploring a potential partnership, framed as collaboration, not a sales pitch.',
  },
  {
    id: 'general',
    keywords: [],
    subjectExamples: ['Idea for {{company}}', 'Quick suggestion for {{company}}'],
    ctaGuidance: 'Offer a quick 15-minute call or to share a couple of ideas.',
  },
];

const FALLBACK_TEMPLATE = EMAIL_TEMPLATES[EMAIL_TEMPLATES.length - 1];

/** Deterministic — the same service/angle always picks the same template. */
export function selectTemplate(bestMatchingService: string, primaryContactAngle: string): EmailTemplate {
  const haystack = `${bestMatchingService} ${primaryContactAngle}`.toLowerCase();
  return EMAIL_TEMPLATES.find((template) => template.keywords.some((keyword) => haystack.includes(keyword))) ?? FALLBACK_TEMPLATE;
}
