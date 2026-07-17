import { load } from 'cheerio';

export interface SelectedPage {
  label: string;
  url: string;
}

/**
 * Finds links from the homepage to each named category, by matching
 * link href/text against that category's keywords. Only same-origin
 * links are followed — stays on the company's own site, never wanders
 * off to a third-party page a homepage happens to link to. Shared by
 * Website Research (`selectImportantPages` below) and Decision Maker
 * Discovery's website source, which each pass their own category map.
 */
export function findLinksByCategory(homepageHtml: string, baseUrl: string, categories: Record<string, string[]>): SelectedPage[] {
  const $ = load(homepageHtml);
  const baseOrigin = new URL(baseUrl).origin;
  const found: SelectedPage[] = [];
  const seenUrls = new Set<string>();

  for (const [label, keywords] of Object.entries(categories)) {
    const anchors = $('a').toArray();
    const match = anchors.find((el) => {
      const href = $(el).attr('href');
      if (!href) return false;
      const text = $(el).text().toLowerCase();
      const hrefLower = href.toLowerCase();
      return keywords.some((keyword) => hrefLower.includes(keyword) || text.includes(keyword));
    });

    if (!match) continue;

    const href = $(match).attr('href');
    if (!href) continue;

    let resolved: URL;
    try {
      resolved = new URL(href, baseUrl);
    } catch {
      continue;
    }

    if (resolved.origin !== baseOrigin) continue;

    const url = resolved.toString();
    if (seenUrls.has(url)) continue;
    seenUrls.add(url);
    found.push({ label, url });
  }

  return found;
}

/**
 * The "important pages" from docs/04-website-research-engine.md /
 * docs/03-search-engine-company-discovery.md ("About, Products/Services,
 * Solutions, Contact pages"). Services/Solutions/Products are treated as
 * one category — the site only needs to have one of those, not all three.
 */
const WEBSITE_RESEARCH_PAGE_KEYWORDS: Record<string, string[]> = {
  About: ['about'],
  Services: ['services', 'solutions', 'products'],
  Contact: ['contact'],
};

export function selectImportantPages(homepageHtml: string, baseUrl: string): SelectedPage[] {
  return findLinksByCategory(homepageHtml, baseUrl, WEBSITE_RESEARCH_PAGE_KEYWORDS);
}
