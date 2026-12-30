import fs from 'fs';
import path from 'path';

const USERNAME = process.env.GITHUB_USERNAME || 'Jameelaaaa';
const TOKEN = process.env.GITHUB_TOKEN;

if (!TOKEN) {
  throw new Error('GITHUB_TOKEN is required');
}

const escapeXml = (str: string) =>
  str.replace(/[<>&'"]/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c] || c)
  );

interface LanguageStat {
  name: string;
  color: string;
  size: number;
  percent: number;
}

async function fetchGitHubData() {
  const query = `
    query($username: String!) {
      user(login: $username) {
        name
        login
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalIssueContributions
          contributionCalendar {
            totalContributions
            weeks {
              firstDay
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
        repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: STARGAZERS, direction: DESC }) {
          nodes {
            stargazerCount
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables: { username: USERNAME } }),
  });

  const json = await res.json();
  if (json.errors || !json.data?.user) {
    throw new Error(json.errors?.[0]?.message || 'Failed to fetch GitHub user');
  }

  const user = json.data.user;
  const totalStars = user.repositories.nodes.reduce(
    (sum: number, repo: { stargazerCount: number }) => sum + repo.stargazerCount,
    0
  );

  // Aggregate language bytes across all non-fork repos
  const langMap = new Map<string, { color: string; size: number }>();
  for (const repo of user.repositories.nodes) {
    for (const edge of repo.languages.edges) {
      const name = edge.node.name;
      const color = edge.node.color || '#8b949e';
      const existing = langMap.get(name);
      if (existing) {
        existing.size += edge.size;
      } else {
        langMap.set(name, { color, size: edge.size });
      }
    }
  }

  const totalBytes = Array.from(langMap.values()).reduce((sum, l) => sum + l.size, 0) || 1;
  const topLanguages: LanguageStat[] = Array.from(langMap.entries())
    .map(([name, info]) => ({
      name,
      color: info.color,
      size: info.size,
      percent: (info.size / totalBytes) * 100,
    }))
    .filter((l) => l.percent >= 0.1) // Hide 0.0% entries like Dockerfile
    .sort((a, b) => b.size - a.size)
    .slice(0, 6);

  // Flatten all contribution days and take the last 30 days
  const allDays = user.contributionsCollection.contributionCalendar.weeks.flatMap(
    (week: any) =>
      week.contributionDays.map((d: any) => ({
        date: d.date as string,
        count: d.contributionCount as number,
      }))
  );
  const dailyPoints = allDays.slice(-30);

  return {
    name: user.name || user.login,
    login: user.login,
    totalStars,
    totalCommits: user.contributionsCollection.totalCommitContributions,
    totalPRs: user.contributionsCollection.totalPullRequestContributions,
    totalIssues: user.contributionsCollection.totalIssueContributions,
    totalContributions: user.contributionsCollection.contributionCalendar.totalContributions,
    dailyPoints,
    topLanguages,
  };
}

function calculateRank(stats: {
  totalCommits: number;
  totalPRs: number;
  totalIssues: number;
  totalStars: number;
}) {
  const score =
    Math.min(stats.totalCommits / 1000, 1) * 45 +
    Math.min(stats.totalPRs / 50, 1) * 20 +
    Math.min(stats.totalIssues / 25, 1) * 15 +
    Math.min(stats.totalStars / 100, 1) * 20;

  let grade = 'C';
  if (score >= 90) grade = 'S+';
  else if (score >= 80) grade = 'S';
  else if (score >= 70) grade = 'A+';
  else if (score >= 55) grade = 'A';
  else if (score >= 40) grade = 'B+';
  else if (score >= 25) grade = 'B';

  return { grade, score: Math.min(Math.max(score, 8), 100) };
}

function buildStatsSvg(data: Awaited<ReturnType<typeof fetchGitHubData>>) {
  const { grade, score } = calculateRank(data);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (score / 100) * circumference;

  const stats = [
    {
      label: 'Total Stars Earned',
      value: data.totalStars,
      icon: `<path fill-rule="evenodd" d="M8 .25a.75.75 0 01.673.418l1.882 3.815 4.21.612a.75.75 0 01.416 1.279l-3.046 2.97.719 4.192a.75.75 0 01-1.088.791L8 12.347l-3.766 1.98a.75.75 0 01-1.088-.79l.72-4.194L.818 6.374a.75.75 0 01.416-1.28l4.21-.611L7.327.668A.75.75 0 018 .25z"/>`,
    },
    {
      label: 'Total Commits',
      value: data.totalCommits,
      icon: `<path fill-rule="evenodd" d="M1.643 3.143L.427 1.927A.25.25 0 000 2.104V5.75c0 .138.112.25.25.25h3.646a.25.25 0 00.177-.427L2.715 4.215a6.5 6.5 0 11-1.18 4.458.75.75 0 10-1.493.154 8.001 8.001 0 101.6-5.684zM7.75 4a.75.75 0 01.75.75v2.992l2.028.812a.75.75 0 01-.557 1.392l-2.5-1A.75.75 0 017 8.25v-3.5A.75.75 0 017.75 4z"/>`,
    },
    {
      label: 'Total PRs',
      value: data.totalPRs,
      icon: `<path fill-rule="evenodd" d="M7.177 3.073L9.573.677A.25.25 0 0110 .854v4.792a.25.25 0 01-.427.177L7.177 3.427a.25.25 0 010-.354zM3.75 2.5a.75.75 0 100 1.5.75.75 0 000-1.5zm-2.25.75a2.25 2.25 0 113 2.122v5.256a2.251 2.251 0 11-1.5 0V5.372A2.25 2.25 0 011.5 3.25zM11 2.5h-1V4h1a1 1 0 011 1v5.628a2.251 2.251 0 101.5 0V5A2.5 2.5 0 0011 2.5zm1 10.25a.75.75 0 111.5 0 .75.75 0 01-1.5 0zM3.75 12a.75.75 0 100 1.5.75.75 0 000-1.5z"/>`,
    },
    {
      label: 'Total Issues',
      value: data.totalIssues,
      icon: `<path fill-rule="evenodd" d="M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM0 8a8 8 0 1116 0A8 8 0 010 8zm9 3a1 1 0 11-2 0 1 1 0 012 0zm-.25-6.25a.75.75 0 00-1.5 0v3.5a.75.75 0 001.5 0v-3.5z"/>`,
    },
    {
      label: 'Yearly Contributions',
      value: data.totalContributions,
      icon: `<path fill-rule="evenodd" d="M2 2.5A2.5 2.5 0 014.5 0h8.75a.75.75 0 01.75.75v12.5a.75.75 0 01-.75.75h-2.5a.75.75 0 110-1.5h1.75v-2h-8a1 1 0 00-.714 1.7.75.75 0 01-1.072 1.05A2.495 2.495 0 012 11.5v-9zm10.5-1V9h-8c-.356 0-.694.074-1 .208V2.5a1 1 0 011-1h8z"/>`,
    },
  ];

  const rows = stats
    .map(
      (s, i) => `
    <g transform="translate(25, ${72 + i * 26})">
      <svg x="0" y="-12" width="16" height="16" viewBox="0 0 16 16" fill="#58a6ff">${s.icon}</svg>
      <text x="26" y="0" class="label">${s.label}:</text>
      <text x="245" y="0" class="value" text-anchor="end">${s.value.toLocaleString()}</text>
    </g>`
    )
    .join('\n');

  return `
<svg width="450" height="215" viewBox="0 0 450 215" fill="none" xmlns="http://www.w3.org/2000/svg">
  <style>
    .title { font: 600 18px 'Segoe UI', Ubuntu, Sans-Serif; fill: #58a6ff; }
    .label { font: 500 13.5px 'Segoe UI', Ubuntu, Sans-Serif; fill: #c9d1d9; }
    .value { font: 700 13.5px 'Segoe UI', Ubuntu, Sans-Serif; fill: #e6edf3; }
    .rank-text { font: 800 24px 'Segoe UI', Ubuntu, Sans-Serif; fill: #e6edf3; }
    .rank-sub { font: 600 10px 'Segoe UI', Ubuntu, Sans-Serif; fill: #8b949e; letter-spacing: 0.8px; }
  </style>
  <rect x="0.5" y="0.5" width="449" height="214" rx="8" fill="#0d1117" stroke="#30363d" />
  <text x="25" y="36" class="title">${escapeXml(data.name)}'s GitHub Stats</text>

  ${rows}

  <!-- Static Rank Ring (renders reliably in GitHub camo) -->
  <g transform="translate(360, 118)">
    <circle cx="0" cy="0" r="${radius}" fill="none" stroke="#21262d" stroke-width="6" />
    <circle
      cx="0" cy="0" r="${radius}" fill="none" stroke="#58a6ff" stroke-width="6"
      stroke-linecap="round"
      stroke-dasharray="${circumference.toFixed(1)}"
      stroke-dashoffset="${dashOffset.toFixed(1)}"
      transform="rotate(-90)"
    />
    <text x="0" y="6" text-anchor="middle" class="rank-text">${grade}</text>
    <text x="0" y="23" text-anchor="middle" class="rank-sub">RANK</text>
  </g>
</svg>`.trim();
}

function buildLanguagesSvg(data: Awaited<ReturnType<typeof fetchGitHubData>>) {
  const width = 450;
  const paddingX = 25;
  const barWidth = width - paddingX * 2;
  const barY = 58;
  const barHeight = 10;

  let currentX = paddingX;
  const barSegments: string[] = [];
  data.topLanguages.forEach((lang) => {
    const segWidth = Math.max((lang.percent / 100) * barWidth, 2);
    barSegments.push(
      `<rect x="${currentX.toFixed(1)}" y="${barY}" width="${segWidth.toFixed(1)}" height="${barHeight}" fill="${lang.color}" />`
    );
    currentX += segWidth;
  });

  const legendItems = data.topLanguages.map((lang, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = paddingX + col * 205;
    const y = 96 + row * 28;
    return `
      <circle cx="${x + 5}" cy="${y - 4}" r="5" fill="${lang.color}" />
      <text x="${x + 18}" y="${y}" class="lang">${escapeXml(lang.name)} <tspan class="pct">${lang.percent.toFixed(1)}%</tspan></text>
    `;
  });

  const rows = Math.ceil(data.topLanguages.length / 2);
  const height = 96 + rows * 28 + 16;

  return `
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="bar-clip">
      <rect x="${paddingX}" y="${barY}" width="${barWidth}" height="${barHeight}" rx="5" />
    </clipPath>
  </defs>
  <style>
    .title { font: 600 18px 'Segoe UI', Ubuntu, Sans-Serif; fill: #58a6ff; }
    .lang { font: 500 13px 'Segoe UI', Ubuntu, Sans-Serif; fill: #c9d1d9; }
    .pct { font: 400 12px 'Segoe UI', Ubuntu, Sans-Serif; fill: #8b949e; }
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8" fill="#0d1117" stroke="#30363d" />
  <text x="${paddingX}" y="38" class="title">Top Languages</text>
  <g clip-path="url(#bar-clip)">
    ${barSegments.join('\n    ')}
  </g>
  ${legendItems.join('\n  ')}
</svg>`.trim();
}

function buildGraphSvg(data: Awaited<ReturnType<typeof fetchGitHubData>>) {
  const width = 820;
  const height = 290;
  const padLeft = 55;
  const padRight = 30;
  const padTop = 62;
  const padBottom = 50;

  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const points = data.dailyPoints;
  const totalInRange = points.reduce((s: number, p: { count: number }) => s + p.count, 0);
  const rawMax = Math.max(...points.map((p: { count: number }) => p.count), 2);
  const yMax = Math.ceil((rawMax + 1) / 2) * 2;
  const yStep = yMax <= 16 ? 2 : Math.ceil(yMax / 8 / 2) * 2;

  const toX = (i: number) => padLeft + (i / Math.max(points.length - 1, 1)) * plotW;
  const toY = (val: number) => padTop + plotH - (val / yMax) * plotH;

  // Horizontal dotted gridlines & Y-axis labels (0, 2, 4, ...)
  const hGridLines: string[] = [];
  for (let val = 0; val <= yMax; val += yStep) {
    const y = toY(val);
    hGridLines.push(
      `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#21262d" stroke-width="1" stroke-dasharray="1.5,2.5" />`,
      `<text x="${padLeft - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="axis">${val}</text>`
    );
  }

  // Vertical dotted gridlines & X-axis day numbers (every single day)
  const vGridLines: string[] = [];
  const xLabels: string[] = [];
  points.forEach((p: { date: string }, i: number) => {
    const d = new Date(p.date + 'T00:00:00Z');
    const dayNum = d.getUTCDate();
    const x = toX(i);

    vGridLines.push(
      `<line x1="${x.toFixed(1)}" y1="${padTop}" x2="${x.toFixed(1)}" y2="${padTop + plotH}" stroke="#21262d" stroke-width="1" stroke-dasharray="1.5,2.5" />`
    );
    xLabels.push(
      `<text x="${x.toFixed(1)}" y="${padTop + plotH + 18}" text-anchor="middle" class="axis">${dayNum}</text>`
    );
  });

  const coords = points.map((p: { count: number }, i: number) => ({
    x: toX(i),
    y: toY(p.count),
  }));

  const linePath = coords
    .map((c: { x: number; y: number }, i: number) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} ` +
    `L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const dots = coords
    .map((c: { x: number; y: number }) => `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="3" fill="#58a6ff" stroke="#0d1117" stroke-width="1" />`)
    .join('\n  ');

  return `
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="area-grad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#58a6ff" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#58a6ff" stop-opacity="0.0" />
    </linearGradient>
  </defs>
  <style>
    .title { font: 600 18px 'Segoe UI', Ubuntu, Sans-Serif; fill: #58a6ff; }
    .sub { font: 400 13px 'Segoe UI', Ubuntu, Sans-Serif; fill: #8b949e; }
    .axis { font: 400 11px 'Segoe UI', Ubuntu, Sans-Serif; fill: #8b949e; }
    .axis-title { font: 500 10px 'Segoe UI', Ubuntu, Sans-Serif; fill: #6e7681; }
  </style>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8" fill="#0d1117" stroke="#30363d" />
  <text x="25" y="32" class="title">${escapeXml(data.name)}'s Contribution Activity</text>
  <text x="${width - 25}" y="32" text-anchor="end" class="sub">${totalInRange} contributions (last ${points.length} days)</text>

  <!-- Full XY Grid -->
  ${vGridLines.join('\n  ')}
  ${hGridLines.join('\n  ')}

  <!-- Axes -->
  <line x1="${padLeft}" y1="${padTop}" x2="${padLeft}" y2="${padTop + plotH}" stroke="#30363d" stroke-width="1.2" />
  <line x1="${padLeft}" y1="${padTop + plotH}" x2="${width - padRight}" y2="${padTop + plotH}" stroke="#30363d" stroke-width="1.2" />
  ${xLabels.join('\n  ')}

  <!-- Y-Axis Label -->
  <text x="16" y="${padTop + plotH / 2}" text-anchor="middle" class="axis-title" transform="rotate(-90 16 ${padTop + plotH / 2})">Contributions / Day</text>

  <!-- Area, Line & Points -->
  <path d="${areaPath}" fill="url(#area-grad)" />
  <path d="${linePath}" fill="none" stroke="#58a6ff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
  ${dots}
</svg>`.trim();
}

async function main() {
  const data = await fetchGitHubData();
  const outDir = path.join(process.cwd(), 'assets');
  fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(path.join(outDir, 'stats.svg'), buildStatsSvg(data));
  fs.writeFileSync(path.join(outDir, 'languages.svg'), buildLanguagesSvg(data));
  fs.writeFileSync(path.join(outDir, 'graph.svg'), buildGraphSvg(data));
  console.log('SVGs generated successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
