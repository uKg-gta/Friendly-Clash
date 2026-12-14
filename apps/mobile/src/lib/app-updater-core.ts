export const GITHUB_REPO_OWNER = 'uKg-gta';
export const GITHUB_REPO_NAME = 'Friendly-Clash';
export const GITHUB_RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases?per_page=20`;

export type GitHubReleaseAsset = {
  readonly name: string;
  readonly size: number;
  readonly browser_download_url: string;
};

export type GitHubReleaseRecord = {
  readonly tag_name: string;
  readonly name: string | null;
  readonly body: string | null;
  readonly draft: boolean;
  readonly prerelease: boolean;
  readonly html_url: string;
  readonly published_at: string | null;
  readonly assets: readonly GitHubReleaseAsset[];
};

export type AppUpdateInfo = {
  readonly tagName: string;
  readonly title: string;
  readonly versionCode: number;
  readonly apkUrl: string;
  readonly apkName: string;
  readonly apkSizeBytes: number;
  readonly publishedAt: string;
  readonly releaseNotes: string;
  readonly releaseUrl: string;
  readonly commitSha: string | null;
};

export type AppUpdateCheckResult =
  | {
      readonly status: 'update_available';
      readonly currentVersionCode: number;
      readonly update: AppUpdateInfo;
    }
  | {
      readonly status: 'up_to_date';
      readonly currentVersionCode: number;
      readonly latestVersionCode: number | null;
    }
  | {
      readonly status: 'unavailable';
      readonly reason: string;
    };

export function buildRawAppConfigUrl(commitSha: string): string {
  return `https://raw.githubusercontent.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/${commitSha}/apps/mobile/app.json`;
}

export function parseCommitShaFromBody(body: string | null | undefined): string | null {
  if (!body) return null;
  const match = body.match(/Source commit:\s*([0-9a-f]{40})/i);
  return match?.[1]?.toLowerCase() ?? null;
}

export function parseExplicitVersionCode(body: string | null | undefined): number | null {
  if (!body) return null;
  const match = body.match(/versionCode\s*[:=]\s*(\d+)/i);
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function parsePublishedTimestamp(publishedAt: string | null | undefined): number {
  if (!publishedAt) return 0;
  const ms = Date.parse(publishedAt);
  return Number.isFinite(ms) ? ms : 0;
}

export function selectLatestApkRelease(
  releases: readonly GitHubReleaseRecord[],
): { readonly release: GitHubReleaseRecord; readonly apkAsset: GitHubReleaseAsset } | null {
  let latest: {
    readonly release: GitHubReleaseRecord;
    readonly apkAsset: GitHubReleaseAsset;
    readonly publishedMs: number;
  } | null = null;

  for (const release of releases) {
    if (release.draft) continue;
    const apkAsset = release.assets.find(
      (asset) =>
        typeof asset.name === 'string' &&
        asset.name.toLowerCase().endsWith('.apk') &&
        typeof asset.browser_download_url === 'string' &&
        asset.browser_download_url.startsWith('https://'),
    );
    if (!apkAsset) continue;

    const publishedMs = parsePublishedTimestamp(release.published_at);
    if (!latest || publishedMs > latest.publishedMs) {
      latest = { release, apkAsset, publishedMs };
    }
  }

  return latest ? { release: latest.release, apkAsset: latest.apkAsset } : null;
}

export async function checkForAppUpdate(options: {
  readonly currentVersionCode: number;
  readonly fetchImpl?: typeof fetch;
}): Promise<AppUpdateCheckResult> {
  const fetchFn = options.fetchImpl ?? fetch;
  const currentVersionCode = options.currentVersionCode;
  if (!Number.isInteger(currentVersionCode) || currentVersionCode <= 0) {
    return { status: 'unavailable', reason: 'Installed app build number is unavailable.' };
  }

  let response: Response;
  try {
    response = await fetchFn(GITHUB_RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
    });
  } catch (error) {
    return {
      status: 'unavailable',
      reason: error instanceof Error ? error.message : 'Could not reach GitHub Releases.',
    };
  }

  if (!response.ok) {
    return { status: 'unavailable', reason: `GitHub Releases returned HTTP ${response.status}.` };
  }

  let releases: unknown;
  try {
    releases = (await response.json()) as unknown;
  } catch {
    return { status: 'unavailable', reason: 'Received invalid JSON from GitHub Releases.' };
  }

  if (!Array.isArray(releases)) {
    return { status: 'unavailable', reason: 'Unexpected GitHub Releases response format.' };
  }

  const candidate = selectLatestApkRelease(releases as GitHubReleaseRecord[]);
  if (!candidate) {
    return { status: 'up_to_date', currentVersionCode, latestVersionCode: null };
  }

  const { release, apkAsset } = candidate;
  const commitSha = parseCommitShaFromBody(release.body);
  let remoteVersionCode = parseExplicitVersionCode(release.body);

  if (remoteVersionCode === null && commitSha) {
    try {
      const configResponse = await fetchFn(buildRawAppConfigUrl(commitSha));
      if (configResponse.ok) {
        const configJson = (await configResponse.json()) as {
          expo?: { android?: { versionCode?: unknown } };
        };
        const value = configJson?.expo?.android?.versionCode;
        if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
          remoteVersionCode = value;
        }
      }
    } catch {
      // Fall through to unavailable if we cannot determine versionCode safely.
    }
  }

  if (remoteVersionCode === null) {
    return { status: 'unavailable', reason: 'Could not verify the build number of the latest release.' };
  }

  if (remoteVersionCode <= currentVersionCode) {
    return { status: 'up_to_date', currentVersionCode, latestVersionCode: remoteVersionCode };
  }

  return {
    status: 'update_available',
    currentVersionCode,
    update: {
      tagName: release.tag_name,
      title: release.name?.trim() || release.tag_name,
      versionCode: remoteVersionCode,
      apkUrl: apkAsset.browser_download_url,
      apkName: apkAsset.name,
      apkSizeBytes: apkAsset.size,
      publishedAt: release.published_at ?? '',
      releaseNotes: release.body?.trim() || 'New Android preview build available.',
      releaseUrl: release.html_url,
      commitSha,
    },
  };
}
