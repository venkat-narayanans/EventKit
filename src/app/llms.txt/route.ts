import { FAQ_ITEMS } from "@/lib/faq";
import { GUIDES } from "@/lib/guides";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/seo";

export const dynamic = "force-static";

/** A plain summary for AI assistants that look for one (llmstxt.org). Google does not use it. */
export function GET() {
  const text = [
    `# ${SITE_NAME}`,
    `> ${SITE_DESCRIPTION}`,
    `## Guides\n\n${GUIDES.map((g) => `- [${g.name}](${SITE_URL}/guides/${g.slug}): ${g.description}`).join("\n")}`,
    `## Questions\n\n${FAQ_ITEMS.map(({ q, a }) => `### ${q}\n\n${a}`).join("\n\n")}`,
    `## Other pages\n\n- [Home](${SITE_URL}/)\n- [Check a certificate](${SITE_URL}/verify/LOOKUP)\n- [Contact](${SITE_URL}/contact)\n- [Privacy](${SITE_URL}/privacy)`,
  ].join("\n\n");
  return new Response(`${text}\n`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
