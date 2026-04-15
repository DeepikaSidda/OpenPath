/**
 * Web search helper for OpenPath.
 *
 * Calls the Tavily Search API with multiple queries to find
 * a large number of free educational resources.
 */

const TAVILY_ENDPOINT = 'https://api.tavily.com/search';

export interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score: number;
}

export interface TavilyResponse {
  results: TavilyResult[];
}

/**
 * Search the web for educational resources on a topic using the Tavily API.
 * Runs 5 parallel searches to maximize results.
 */
export async function searchWeb(topic: string): Promise<TavilyResult[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error('TAVILY_API_KEY environment variable is not set');
  }

  // Run 3 searches in parallel for good coverage without timeout
  const searches = [
    fetchTavily(apiKey, `${topic} tutorial site:youtube.com`, 20),
    fetchTavily(apiKey, `best free ${topic} courses tutorials online`, 20),
    fetchTavily(apiKey, `learn ${topic} free github blog documentation`, 15),
  ];

  const results = await Promise.all(searches);

  // Merge and deduplicate by URL — YouTube first for priority
  const seen = new Set<string>();
  const merged: TavilyResult[] = [];
  for (const batch of results) {
    for (const r of batch) {
      if (!seen.has(r.url)) {
        seen.add(r.url);
        merged.push(r);
      }
    }
  }

  return merged;
}

async function fetchTavily(apiKey: string, query: string, maxResults = 15): Promise<TavilyResult[]> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000); // 8s timeout per search

    const response = await fetch(TAVILY_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: maxResults,
        include_answer: false,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!response.ok) {
      console.warn(`Tavily search failed for query "${query}": ${response.status}`);
      return [];
    }

    const data = (await response.json()) as TavilyResponse;
    return data.results ?? [];
  } catch (err) {
    console.warn(`Tavily search error for query "${query}":`, err);
    return [];
  }
}
