import { Fragment, type ReactNode } from "react";
import { SOURCE_LABEL, type Citation } from "@/lib/types";
import { formatChipDate } from "@/components/CitationChip";

// Tiny, safe markdown: paragraphs, nested bullet/numbered lists, **bold**, `code`, and [n] citation pills.

type Item = { text: string; children: List | null };
type List = { ordered: boolean; items: Item[] };

function citeTitle(c?: Citation) {
  if (!c) return undefined;
  return [SOURCE_LABEL[c.source], formatChipDate(c.date), c.project].filter(Boolean).join(" · ");
}

function inline(text: string, key: string, cites: Citation[]): ReactNode[] {
  const out: ReactNode[] = [];
  // Citation groups like [3][11] or [3, 11] are matched as one token.
  const re = /(\*\*[^*]+\*\*|`[^`]+`|(?:\s*\[\d+(?:\s*,\s*\d+)*\])+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${key}-${i++}`;
    if (tok.startsWith("**")) {
      out.push(
        <strong key={k} className="font-medium text-fg">
          {tok.slice(2, -2)}
        </strong>,
      );
    } else if (tok.startsWith("`")) {
      out.push(
        <code key={k} className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[0.85em] text-fg">
          {tok.slice(1, -1)}
        </code>,
      );
    } else {
      const nums = Array.from(new Set(Array.from(tok.matchAll(/\d+/g), (x) => Number(x[0]))));
      out.push(
        <span key={k} className="ml-1 inline-flex translate-y-[-1px] gap-1 align-middle">
          {nums.map((n) => (
            <span
              key={n}
              title={citeTitle(cites.find((c) => c.n === n))}
              className="inline-grid h-[18px] min-w-[18px] cursor-default place-items-center rounded-md border border-line bg-surface-2 px-1 font-mono text-[10px] leading-none text-fg-2 transition-colors hover:border-gold/50 hover:text-gold"
            >
              {n}
            </span>
          ))}
        </span>,
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderList(list: List, key: string, cites: Citation[], depth = 0): ReactNode {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag
      key={key}
      className={`${depth ? "mt-2 space-y-1.5" : "space-y-3"} pl-5 ${list.ordered ? "list-decimal" : "list-disc"} marker:text-fg-3`}
    >
      {list.items.map((it, i) => (
        <li key={i} className="pl-1">
          {inline(it.text, `${key}-${i}`, cites)}
          {it.children && renderList(it.children, `${key}-${i}-c`, cites, depth + 1)}
        </li>
      ))}
    </Tag>
  );
}

export function Markdown({ text, citations = [] }: { text: string; citations?: Citation[] }) {
  const blocks: ReactNode[] = [];
  let list: List | null = null;
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) {
      const k = `p${blocks.length}`;
      blocks.push(<p key={k}>{inline(para.join(" "), k, citations)}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push(renderList(list, `l${blocks.length}`, citations));
      list = null;
    }
  };

  for (const raw of text.split("\n")) {
    const line = raw.replace(/\t/g, "  ").trimEnd();
    const m = line.match(/^(\s*)(?:([-*•])|(\d+)[.)])\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);

    if (m) {
      flushPara();
      const indent = m[1].length;
      const ordered = !!m[3];
      const body = m[4];
      const cur = list as List | null;
      const lastItem = cur?.items.at(-1);
      // Indented items, or bullets directly under a numbered item, nest under the previous item.
      const nest = lastItem && (indent >= 2 || (cur!.ordered && !ordered));
      if (nest) {
        if (!lastItem.children) lastItem.children = { ordered, items: [] };
        lastItem.children.items.push({ text: body, children: null });
      } else {
        if (cur && cur.ordered !== ordered) flushList();
        if (!list) list = { ordered, items: [] };
        (list as List).items.push({ text: body, children: null });
      }
    } else if (heading) {
      flushPara();
      flushList();
      const k = `h${blocks.length}`;
      blocks.push(
        <p key={k} className="font-medium text-fg">
          {inline(heading[1], k, citations)}
        </p>,
      );
    } else if (!line.trim()) {
      flushPara();
      // Blank lines inside a list don't end it; the next non-list line does.
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <Fragment>{blocks}</Fragment>;
}
