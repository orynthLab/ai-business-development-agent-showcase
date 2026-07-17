import { describe, expect, it } from 'vitest';
import { selectImportantPages } from './pageSelection';

const homepage = `
  <html>
    <body>
      <nav>
        <a href="/about-us">About Us</a>
        <a href="/solutions">Solutions</a>
        <a href="/contact">Get in touch</a>
        <a href="https://external-blog.example/post">Read our press coverage</a>
      </nav>
    </body>
  </html>
`;

describe('selectImportantPages', () => {
  it('finds About, Services (via "Solutions"), and Contact pages, resolved to absolute URLs', () => {
    const pages = selectImportantPages(homepage, 'https://acme.com');

    expect(pages).toEqual([
      { label: 'About', url: 'https://acme.com/about-us' },
      { label: 'Services', url: 'https://acme.com/solutions' },
      { label: 'Contact', url: 'https://acme.com/contact' },
    ]);
  });

  it('matches by link text even when the href itself has no matching keyword', () => {
    const html = '<a href="/reach-us">Contact Us</a>';
    const pages = selectImportantPages(html, 'https://acme.com');
    expect(pages.find((p) => p.label === 'Contact')?.url).toBe('https://acme.com/reach-us');
  });

  it('never follows a link to a different origin', () => {
    const html = '<a href="https://external-blog.example/about">About</a>';
    const pages = selectImportantPages(html, 'https://acme.com');
    expect(pages).toEqual([]);
  });

  it('returns an empty list when no important pages are linked', () => {
    const html = '<a href="/careers">Careers</a><a href="/blog">Blog</a>';
    expect(selectImportantPages(html, 'https://acme.com')).toEqual([]);
  });
});
