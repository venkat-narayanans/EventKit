import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

const SAFE_SEGMENT = /^[a-zA-Z0-9._-]{1,100}$/;

function parseGitHubRepo(input: string): { owner: string; repo: string } | null {
  const cleaned = input.trim().slice(0, 260).replace(/\.git$/, "").replace(/\/+$/, "");
  const urlMatch = cleaned.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/?#]+)/i);
  if (urlMatch) {
    const [, owner, repo] = urlMatch;
    if (SAFE_SEGMENT.test(owner) && SAFE_SEGMENT.test(repo) && owner !== "." && owner !== "..") {
      return { owner, repo };
    }
    return null;
  }
  const shortMatch = cleaned.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (shortMatch) {
    const [, owner, repo] = shortMatch;
    if (SAFE_SEGMENT.test(owner) && SAFE_SEGMENT.test(repo) && owner !== "." && owner !== "..") {
      return { owner, repo };
    }
  }
  return null;
}

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const rate = checkRateLimit(`github:${ip}`, 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: "Too many GitHub verification requests. Please retry shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const { searchParams } = new URL(request.url);
  const repoParam = searchParams.get("repo") || "";
  const parsed = parseGitHubRepo(repoParam);

  if (!parsed) {
    return NextResponse.json(
      { ok: false, error: "Invalid GitHub repository URL or owner/repo slug." },
      { status: 400 }
    );
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Feriapass-Verification/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits?per_page=10`,
      { headers, next: { revalidate: 60 }, signal: AbortSignal.timeout(8000) }
    );

    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        status: res.status,
        owner: parsed.owner,
        repo: parsed.repo,
        error:
          res.status === 404
            ? "Repository not found or private on GitHub."
            : res.status === 403
            ? "GitHub API rate limit reached. Configure GITHUB_TOKEN for higher limits."
            : `GitHub API returned status ${res.status}.`,
      });
    }

    const rawCommits = (await res.json()) as Array<{
      sha: string;
      commit: {
        message: string;
        author?: { name?: string; date?: string };
      };
    }>;

    const commits = rawCommits.map((c) => ({
      sha: c.sha.slice(0, 7),
      message: (c.commit.message || "").split("\n")[0].slice(0, 90),
      author: c.commit.author?.name || "Unknown",
      date: c.commit.author?.date || "",
    }));

    return NextResponse.json({
      ok: true,
      owner: parsed.owner,
      repo: parsed.repo,
      recentCommitsCount: commits.length,
      commits,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unable to reach GitHub API from server." },
      { status: 502 }
    );
  }
}
