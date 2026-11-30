import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function parseGitHubRepo(input: string): { owner: string; repo: string } | null {
  const cleaned = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const urlMatch = cleaned.match(/github\.com\/([^/]+)\/([^/]+)/i);
  if (urlMatch) {
    return { owner: urlMatch[1], repo: urlMatch[2] };
  }
  const shortMatch = cleaned.match(/^([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+)$/);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2] };
  }
  return null;
}

export async function GET(request: Request) {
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
    "User-Agent": "FESTRA-EventEngine/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/commits?per_page=10`,
      { headers, next: { revalidate: 60 } }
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
