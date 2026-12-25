import React from "react";
import type { GuideBlock } from "@/lib/guides";

const Table: React.FC<{ columns: string[]; rows: string[][] }> = ({ columns, rows }) => (
  <table className="mt-6 block w-full text-left text-base sm:table">
    <thead className="hidden text-sm text-slate-600 sm:table-header-group">
      <tr className="border-b border-slate-900">
        {columns.map((c) => (
          <th key={c} scope="col" className="py-2 pr-6 font-normal">{c}</th>
        ))}
      </tr>
    </thead>
    <tbody className="block border-t border-slate-900 sm:table-row-group sm:border-t-0">
      {rows.map(([first, ...rest]) => (
        <tr key={first} className="block break-inside-avoid border-b border-slate-300 py-4 sm:table-row sm:py-0">
          <th scope="row" className="block pr-6 text-lg font-semibold sm:table-cell sm:w-[26%] sm:py-4 sm:align-top sm:text-base">{first}</th>
          {rest.map((cell, i) => (
            <td key={columns[i + 1]} className="mt-1 block pr-6 text-slate-700 sm:table-cell sm:py-4 sm:align-top">
              {rest.length > 1 && <span className="text-slate-600 sm:hidden">{columns[i + 1]}: </span>}
              {cell}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

export const GuideBlocks: React.FC<{ blocks: GuideBlock[] }> = ({ blocks }) => (
  <>
    {blocks.map((block) => (
      <section key={block.heading} className="mb-14 sm:mb-20">
        <h2 className="text-2xl font-bold leading-tight sm:text-3xl">{block.heading}</h2>
        {block.kind === "text" ? (
          block.body.map((p) => (
            <p key={p} className="mt-4 max-w-[65ch] text-lg text-slate-700">{p}</p>
          ))
        ) : (
          <>
            {block.intro && <p className="mt-3 max-w-[65ch] text-lg text-slate-700">{block.intro}</p>}
            {block.kind === "list" ? (
              <ul className="mt-5 max-w-[65ch] list-disc space-y-2.5 pl-6 text-lg marker:text-slate-500">
                {block.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : (
              <Table columns={block.columns} rows={block.rows} />
            )}
          </>
        )}
      </section>
    ))}
  </>
);
