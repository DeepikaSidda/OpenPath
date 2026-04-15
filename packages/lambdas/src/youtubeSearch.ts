/**
 * YouTube Data API v3 search for OpenPath.
 * Searches for real educational videos with real URLs and thumbnails.
 */

const YT_BASE = 'https://www.googleapis.com/youtube/v3';

export interface YouTubeVideo {
  videoId: string;
  title: string;
  url: string;
  thumbnailUrl: string;
  channelTitle: string;
  description: string;
  duration: string;
  durationMinutes: number;
  views: number;
  publishedAt: string;
}

function parseDuration(iso: string): { display: string; minutes: number } {
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return { display: iso, minutes: 0 };
  const h = parseInt(m[1] || '0');
  const mins = parseInt(m[2] || '0');
  const s = parseInt(m[3] || '0');
  const totalMin = h * 60 + mins + Math.round(s / 60);
  const display = h ? `${h}:${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${mins}:${String(s).padStart(2, '0')}`;
  return { display, minutes: totalMin || 1 };
}

export async function searchYouTube(topic: string, maxResults = 25): Promise<YouTubeVideo[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    console.warn('YOUTUBE_API_KEY not set, skipping YouTube search');
    return [];
  }

  try {
    // Step 1: Search for videos
    const searchUrl = `${YT_BASE}/search?part=snippet&q=${encodeURIComponent(topic + ' tutorial course')}&type=video&maxResults=${maxResults}&order=relevance&videoDuration=medium&key=${apiKey}`;
    const searchResp = await fetch(searchUrl);
    if (!searchResp.ok) {
      console.warn('YouTube search failed:', searchResp.status);
      return [];
    }
    const searchData = await searchResp.json() as any;
    const items = searchData.items ?? [];

    if (items.length === 0) return [];

    const videoIds = items.map((i: any) => i.id.videoId).filter(Boolean);
    if (videoIds.length === 0) return [];

    // Step 2: Get video details (duration, views)
    const detailsUrl = `${YT_BASE}/videos?part=snippet,statistics,contentDetails&id=${videoIds.join(',')}&key=${apiKey}`;
    const detailsResp = await fetch(detailsUrl);
    if (!detailsResp.ok) {
      console.warn('YouTube details failed:', detailsResp.status);
      return [];
    }
    const detailsData = await detailsResp.json() as any;

    const videos: YouTubeVideo[] = [];
    for (const item of detailsData.items ?? []) {
      const snippet = item.snippet ?? {};
      const stats = item.statistics ?? {};
      const content = item.contentDetails ?? {};
      const { display, minutes } = parseDuration(content.duration ?? '');

      videos.push({
        videoId: item.id,
        title: snippet.title ?? '',
        url: `https://www.youtube.com/watch?v=${item.id}`,
        thumbnailUrl: snippet.thumbnails?.medium?.url ?? snippet.thumbnails?.default?.url ?? '',
        channelTitle: snippet.channelTitle ?? '',
        description: (snippet.description ?? '').split('\n')[0].slice(0, 150),
        duration: display,
        durationMinutes: minutes,
        views: parseInt(stats.viewCount ?? '0'),
        publishedAt: (snippet.publishedAt ?? '').slice(0, 10),
      });
    }

    return videos;
  } catch (err) {
    console.warn('YouTube search error:', err);
    return [];
  }
}
