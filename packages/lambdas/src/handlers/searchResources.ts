/**
 * searchResources Lambda — POST /search
 *
 * Hybrid: YouTube Data API for real videos + Tavily for articles/docs/repos.
 * Bedrock enriches Tavily results into structured metadata.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { searchYouTube } from '../youtubeSearch.js';
import { searchWeb } from '../webSearch.js';
import { converseAndParseJSON } from '../bedrock.js';
import { putItem, searchPK, sessionPK, calculateTTL } from '../db.js';
import { ErrorCode, KEY_PREFIX } from '@openpath/shared';
import type { SearchRequest, SearchResponse, SearchResponseResource, ApiErrorResponse } from '@openpath/shared';

const ENRICHMENT_PROMPT = `Given raw web search results about a learning topic, extract structured metadata for each FREE educational resource (skip paid ones).
Return a JSON array with objects: title, url, contentType (article/textbook/repository/documentation/tutorial), estimatedMinutes (integer), description (1-2 sentences), source (platform name), isFree (boolean).
Return ONLY valid JSON array, no markdown.`;

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResult {
  return { statusCode, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) };
}
function errorResponse(statusCode: number, error: string, message: string, suggestions?: string[]): APIGatewayProxyResult {
  return jsonResponse(statusCode, { error, message, ...(suggestions && { suggestions }) } as ApiErrorResponse);
}

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    const sessionId = event.headers['x-session-id'] ?? event.headers['X-Session-Id'] ?? crypto.randomUUID();

    let parsed: SearchRequest;
    try { parsed = JSON.parse(event.body ?? '{}') as SearchRequest; }
    catch { return errorResponse(400, ErrorCode.INVALID_TOPIC, 'Invalid request body.'); }

    const topic = parsed.topic?.trim();
    if (!topic || topic.length === 0 || topic.length > 200) {
      return errorResponse(400, ErrorCode.INVALID_TOPIC, 'Topic must be between 1 and 200 characters.');
    }

    // Run YouTube API + Tavily in parallel
    const [ytVideos, tavilyResults] = await Promise.all([
      searchYouTube(topic, 25),
      searchWeb(topic).catch(() => []),
    ]);

    // Enrich Tavily results via Bedrock (non-YouTube resources)
    let enrichedArticles: Record<string, unknown>[] = [];
    if (tavilyResults.length > 0) {
      try {
        // Filter out YouTube results from Tavily (we have real ones from YouTube API)
        const nonYt = tavilyResults.filter(r => !r.url.includes('youtube.com') && !r.url.includes('youtu.be'));
        if (nonYt.length > 0) {
          enrichedArticles = await converseAndParseJSON<Record<string, unknown>[]>(
            ENRICHMENT_PROMPT,
            [{ role: 'user', content: [{ text: JSON.stringify(nonYt.map(r => ({ title: r.title, url: r.url, content: r.content }))) }] }],
            4096,
          );
        }
      } catch { /* Bedrock enrichment failed, continue with YouTube only */ }
    }

    // Build resources list
    const searchId = crypto.randomUUID();
    const ttl = calculateTTL();
    const now = new Date().toISOString();
    const resources: SearchResponseResource[] = [];
    const seen = new Set<string>();

    // Add YouTube videos (real URLs, real thumbnails)
    for (const yt of ytVideos) {
      if (seen.has(yt.url)) continue;
      seen.add(yt.url);
      const resourceId = crypto.randomUUID();
      const resource = {
        resourceId, title: yt.title, url: yt.url, contentType: 'video' as const,
        estimatedMinutes: yt.durationMinutes, description: yt.description, source: 'YouTube',
      };
      await putItem({
        PK: searchPK(searchId), SK: `${KEY_PREFIX.RESOURCE}${resourceId}`,
        GSI1PK: sessionPK(sessionId), GSI1SK: `${KEY_PREFIX.SEARCH}${searchId}`,
        ...resource, topic, createdAt: now, ttl,
        thumbnailUrl: yt.thumbnailUrl, channelTitle: yt.channelTitle, views: yt.views,
      });
      resources.push(resource);
    }

    // Add enriched articles/docs/repos
    for (const raw of (Array.isArray(enrichedArticles) ? enrichedArticles : [])) {
      try {
        const url = raw['url'] as string;
        if (!url || seen.has(url) || url.includes('youtube.com')) continue;
        seen.add(url);
        const title = raw['title'] as string;
        const contentType = raw['contentType'] as string;
        const estimatedMinutes = Number(raw['estimatedMinutes']) || 30;
        const description = raw['description'] as string;
        const source = raw['source'] as string;
        if (!title || !contentType || !description || !source) continue;

        const resourceId = crypto.randomUUID();
        const resource = { resourceId, title, url, contentType: contentType as any, estimatedMinutes, description, source };
        await putItem({
          PK: searchPK(searchId), SK: `${KEY_PREFIX.RESOURCE}${resourceId}`,
          GSI1PK: sessionPK(sessionId), GSI1SK: `${KEY_PREFIX.SEARCH}${searchId}`,
          ...resource, topic, createdAt: now, ttl,
        });
        resources.push(resource);
      } catch { /* skip invalid */ }
    }

    if (resources.length === 0) {
      return errorResponse(404, ErrorCode.NO_RESOURCES_FOUND, 'No free resources found.', [`Try "${topic} tutorial"`]);
    }

    await putItem({ PK: sessionPK(sessionId), SK: KEY_PREFIX.META, createdAt: now, lastActiveAt: now, ttl });
    return jsonResponse(200, { searchId, topic, resources } as SearchResponse);
  } catch (err) {
    console.error('searchResources error:', err);
    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
