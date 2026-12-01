import type { Block, DocumentPart, RenderedDocument, RenderedSection } from '@app/i18n/documents';
import { documentParts } from '@app/i18n/documents';
import Link from 'next/link';
import type { ReactNode } from 'react';

import type { PresentedDocument } from '../documents';
import { changeLogEntries, versionLines } from '../documents';
import { t } from '../wording';

/**
 * The reading layout both documents share (design decision 6 of
 * `add-terms-and-privacy-notice`): one column; the title, then the version
 * and its date, then a list of the sections with links; the sections, with
 * headings in order; what changed in each version; a link home.
 *
 * The privacy notice is one page in parts, and each is set apart: "In
 * short" in a box of its own, then the main part, then "The full list"
 * under a heading of its own, after a rule.
 *
 * EVERYTHING IS TEXT. Every word on the page, the name and city of the
 * person responsible included, is given to React as a string, which writes
 * it out as text: nothing here is HTML or Markdown, and nothing is ever
 * given to `dangerouslySetInnerHTML` (a lint rule refuses it in the site).
 * A name with an apostrophe or an angle bracket is shown as it is written.
 *
 * Words in square brackets, the placeholders and "[to be confirmed]" of a
 * draft, stay ordinary text, so that a person sees them whatever they read
 * the page with; they are also given a style that makes them stand out.
 */

/** The heading levels of a document: its sections are at `section`, and their sub-headings one lower. */
interface Levels {
  readonly section: 2 | 3;
}

/** Ids of the page's own parts, which no section of a document can have: those are single words. */
const ids = {
  contents: 'document-contents',
  changeLog: 'document-change-log',
  part: (part: DocumentPart) => `document-part-${part}`,
} as const;

/** Text with every piece in square brackets set apart, still as text. */
function marked(text: string): ReactNode[] {
  return text.split(/(\[[^\]]+\])/).map((piece, index) =>
    /^\[[^\]]+\]$/.test(piece) ? (
      <span className="pending" key={index}>
        {piece}
      </span>
    ) : (
      piece
    ),
  );
}

function Heading({ level, id, children }: { level: number; id?: string; children: ReactNode }) {
  if (level === 2) return <h2 id={id}>{children}</h2>;
  if (level === 3) return <h3 id={id}>{children}</h3>;
  return <h4 id={id}>{children}</h4>;
}

function BlockView({ block, levels }: { block: Block; levels: Levels }) {
  switch (block.kind) {
    case 'paragraph':
      return (
        <p className={block.toConfirm === undefined ? undefined : 'to-confirm'}>
          {marked(block.text)}
        </p>
      );
    case 'subheading':
      return <Heading level={levels.section + 1}>{marked(block.text)}</Heading>;
    case 'list':
      return (
        <ul>
          {block.items.map((item, index) => (
            <li className={item.toConfirm === undefined ? undefined : 'to-confirm'} key={index}>
              {item.term === undefined ? null : (
                <>
                  <strong>{marked(item.term)}</strong>
                  {': '}
                </>
              )}
              {marked(item.text)}
            </li>
          ))}
        </ul>
      );
    case 'quotation':
      return (
        <blockquote>
          {block.heading === undefined ? null : (
            <p>
              <strong>{marked(block.heading)}</strong>
            </p>
          )}
          {block.paragraphs.map((paragraph, index) => (
            <p key={index}>{marked(paragraph)}</p>
          ))}
        </blockquote>
      );
  }
}

function SectionView({ section, levels }: { section: RenderedSection; levels: Levels }) {
  return (
    <section aria-labelledby={section.id}>
      <Heading level={levels.section} id={section.id}>
        {marked(section.heading)}
      </Heading>
      {section.blocks.map((block, index) => (
        <BlockView block={block} levels={levels} key={index} />
      ))}
    </section>
  );
}

interface Part {
  readonly part: DocumentPart;
  readonly heading: string | undefined;
  readonly sections: readonly RenderedSection[];
}

function partsOf(document: RenderedDocument): Part[] {
  return documentParts
    .map((part) => ({
      part,
      heading: document.partHeadings[part],
      sections: document.sections.filter((section) => section.part === part),
    }))
    .filter(({ sections }) => sections.length > 0);
}

function PartView({ part }: { part: Part }) {
  // A part with a heading of its own ("The full list") puts its sections a
  // level below that heading.
  if (part.heading !== undefined) {
    return (
      <section className="part-with-heading" aria-labelledby={ids.part(part.part)}>
        <h2 id={ids.part(part.part)}>{marked(part.heading)}</h2>
        {part.sections.map((section) => (
          <SectionView section={section} levels={{ section: 3 }} key={section.id} />
        ))}
      </section>
    );
  }
  return (
    <div className={part.part === 'summary' ? 'summary' : undefined}>
      {part.sections.map((section) => (
        <SectionView section={section} levels={{ section: 2 }} key={section.id} />
      ))}
    </div>
  );
}

function Contents({ parts }: { parts: readonly Part[] }) {
  const sectionLinks = (sections: readonly RenderedSection[]) =>
    sections.map((section) => (
      <li key={section.id}>
        <a href={`#${section.id}`}>{marked(section.heading)}</a>
      </li>
    ));
  return (
    <nav className="contents" aria-labelledby={ids.contents}>
      <h2 id={ids.contents}>{t('site.document.contents')}</h2>
      <ol>
        {parts.map((part) =>
          part.heading === undefined ? (
            sectionLinks(part.sections)
          ) : (
            <li key={part.part}>
              <a href={`#${ids.part(part.part)}`}>{marked(part.heading)}</a>
              <ol>{sectionLinks(part.sections)}</ol>
            </li>
          ),
        )}
        <li>
          <a href={`#${ids.changeLog}`}>{t('site.document.changeLog.heading')}</a>
        </li>
      </ol>
    </nav>
  );
}

/** The lines under the title: none for a draft; otherwise the version and its dates. */
function VersionLines({ presented }: { presented: PresentedDocument }) {
  const lines = versionLines(presented);
  if (lines.length === 0) return null;
  return (
    <div className="version" data-testid="document-version">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

function ChangeLog({ presented }: { presented: PresentedDocument }) {
  return (
    <section className="change-log" aria-labelledby={ids.changeLog}>
      <h2 id={ids.changeLog}>{t('site.document.changeLog.heading')}</h2>
      <ul>
        {changeLogEntries(presented).map((entry, index) => (
          <li key={index}>
            <strong>{entry.version}</strong>
            {': '}
            {entry.text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function DraftStatement() {
  return (
    <div className="draft-statement" role="note" data-testid="draft-statement">
      <p>
        <strong>{t('site.document.draft.title')}</strong>
      </p>
      <p>{t('site.document.draft.body')}</p>
    </div>
  );
}

export function DocumentPage({ presented }: { presented: PresentedDocument }) {
  const { document } = presented;
  const draft = presented.standing === 'draft';
  const parts = partsOf(document);
  return (
    <main className="document">
      {draft ? <DraftStatement /> : null}
      <h1>{document.title}</h1>
      <VersionLines presented={presented} />
      <Contents parts={parts} />
      {parts.map((part) => (
        <PartView part={part} key={part.part} />
      ))}
      <ChangeLog presented={presented} />
      <p className="home">
        <Link href="/" prefetch={false}>
          {t('site.document.homeLink')}
        </Link>
      </p>
    </main>
  );
}
